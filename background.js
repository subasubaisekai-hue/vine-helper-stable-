
async function ensureInjected(tabId, url){
  try{
    if(!tabId) return {ok:false, reason:"no tabId"};
    await chrome.scripting.executeScript({target:{tabId}, files:["content.js"]});
    const [res] = await chrome.scripting.executeScript({
      target:{tabId},
      func: ()=>({hasVh: !!window.__vh_genre_loaded, loadedAt: window.__vhLoadedAt||null})
    });
    VHLOG("INFO","post-inject check", {tabId, url, res: res?.result});
    return {ok:true, res: res?.result};
  }catch(e){
    VHLOG("ERROR","ensureInjected failed", {tabId, url, err: String(e)});
    return {ok:false, err:String(e)};
  }
}

function VHLOG(level, msg, meta){ try{ console.log(level, msg, meta||{}); }catch(e){} }


// ---- IndexedDB log store (unlimited) ----
const VHLOG_DB_NAME = "vh_log_db";
const VHLOG_DB_VER  = 1;
const VHLOG_STORE   = "logs";
let __vhLogDbPromise = null;

function openLogDb(){
  if(__vhLogDbPromise) return __vhLogDbPromise;
  __vhLogDbPromise = new Promise((resolve, reject)=>{
    try{
      const req = indexedDB.open(VHLOG_DB_NAME, VHLOG_DB_VER);
      req.onupgradeneeded = ()=>{
        const db = req.result;
        if(!db.objectStoreNames.contains(VHLOG_STORE)){
          const st = db.createObjectStore(VHLOG_STORE, {keyPath:"id", autoIncrement:true});
          st.createIndex("ts","ts",{unique:false});
        }
      };
      req.onsuccess = ()=>resolve(req.result);
      req.onerror   = ()=>reject(req.error);
    }catch(e){ reject(e); }
  });
  return __vhLogDbPromise;
}

async function idbAddLog(item){
  try{
    const db = await openLogDb();
    await new Promise((resolve,reject)=>{
      const tx = db.transaction(VHLOG_STORE,"readwrite");
      tx.oncomplete = ()=>resolve();
      tx.onerror = ()=>reject(tx.error);
      tx.objectStore(VHLOG_STORE).add(item);
    });
  }catch(e){
    // ignore
  }
}
// -----------------------------------------
async function appendLog(type, msg, meta){
  try{
    const item = {ts: Date.now(), type: type||"LOG", msg: String(msg||""), meta: meta||null};
    // store all logs (no count limit) in IndexedDB
    idbAddLog(item);

    // keep display logs capped at 200, and suppress consecutive duplicates in UI
    const sig = `${item.type}|${item.msg}|${item.meta?JSON.stringify(item.meta):""}`;
    chrome.storage.local.get(["vhLogs","vhLastSig"], d=>{
      const lastSig = d.vhLastSig || "";
      if(sig === lastSig){
        return;
      }
      const arr = Array.isArray(d.vhLogs) ? d.vhLogs : [];
      arr.push(item);
      const next = arr.length > 200 ? arr.slice(arr.length-200) : arr;
      chrome.storage.local.set({vhLogs: next, vhLastSig: sig}, ()=>{ void chrome.runtime.lastError; });
    });
  }catch(e){}
}


chrome.runtime.onMessage.addListener((msg, sender, sendResponse)=>{
  if(msg && msg.type === "LOG_PUSH"){
    appendLog(msg.logType||"LOG", msg.msg||"", msg.meta||null);
    sendResponse({ok:true});
    return true;
  }
});

const SLOT_PLAN = [
  { slot: 0, label: "おすすめ", url: "https://www.amazon.co.jp/vine/vine-items?queue=potluck" },
  { slot: 1, label: "すべて",   url: "https://www.amazon.co.jp/vine/vine-items?queue=last_chance" },
  { slot: 2, label: "追加1",    url: "https://www.amazon.co.jp/vine/vine-items?queue=encore&page=1" },
  { slot: 3, label: "追加2",    url: "https://www.amazon.co.jp/vine/vine-items?queue=encore&page=2" },
  { slot: 4, label: "追加3",    url: "https://www.amazon.co.jp/vine/vine-items?queue=encore&page=3" }
];

let listWinId=null, statusWinId=null;
let tabs={}; // tabId -> {slot,label,state,detail,url,updatedAt}
let run=false;
let speedBaseMs = 20000; // default

let loopRunning=false;
let enabledSlots=[true,true,true,true,true];
let priorityQueues={potluck:false, encore:false, last_chance:false};

// Block / throttling
let blockedUntil = 0;
let backoffExtraMs = 0;
let lastBlockLogAt = 0;
function isBlockTitle(t){
  const s = String(t||"");
  return s.includes("ご迷惑をおかけしています") || s.includes("Something went wrong") || s.includes("Robot Check") || s.includes("アクセス") && s.includes("制限");
}
function onBlockDetected(meta){
  const now = Date.now();
  blockedUntil = Math.max(blockedUntil, now + 10*60*1000); // 10 min
  backoffExtraMs = Math.max(backoffExtraMs, 60000); // +60s
  if(now - lastBlockLogAt > 30000){
    lastBlockLogAt = now;
    appendLog("WARN","ブロック検知: 待機", {until:new Date(blockedUntil).toISOString(), ...meta});
  }
}


// Global action lock to avoid overlapping auto-click/order across multiple tabs.
let actionLock = {tabId:null, at:0, until:0, queue:null, stage:null};
const LOCK_TTL_MS = 15000;

function safeSend(msg){ chrome.runtime.sendMessage(msg, ()=>{ void chrome.runtime.lastError; }); }
function broadcast(){ safeSend({type:"tabsUpdate", tabs}); chrome.storage.local.set({_tabsState:tabs}); }

function isSlotEnabled(slot){ return (slot>=0 && slot<=4) ? (enabledSlots[slot]!==false) : true; }

function planBySlot(slot){ return SLOT_PLAN.find(p=>p.slot===slot)||null; }
function planByUrl(url){
  try{
    const u=new URL(url);
    const q=u.searchParams.get("queue")||"";
    const page=u.searchParams.get("page")||"1";
    if(q==="potluck") return SLOT_PLAN[0];
    if(q==="last_chance") return SLOT_PLAN[1];
    if(q==="encore"){
      if(page==="1") return SLOT_PLAN[2];
      if(page==="2") return SLOT_PLAN[3];
      if(page==="3") return SLOT_PLAN[4];
      return SLOT_PLAN[2];
    }
  }catch(e){}
  return null;
}

function queueKeyFromUrl(url){
  try{
    const u=new URL(url);
    return (u.searchParams.get("queue")||"") || null;
  }catch(e){
    return null;
  }
}

function queueRank(q){
  // Checked queues are higher priority. If multiple are checked, keep deterministic order.
  // Order: potluck > encore > last_chance (matches UI).
  const checked = (priorityQueues && typeof priorityQueues === 'object') ? priorityQueues : {};
  const isChecked = (k)=>checked[k]===true;
  if(isChecked('potluck')) return q==='potluck'?300: (q==='encore'?200:(q==='last_chance'?100:0));
  if(isChecked('encore')) return q==='encore'?300: (q==='potluck'?200:(q==='last_chance'?100:0));
  if(isChecked('last_chance')) return q==='last_chance'?300: (q==='potluck'?200:(q==='encore'?100:0));
  return 0; // no special priority
}

function lockExpired(){
  return !actionLock.until || Date.now() > actionLock.until;
}

function tryAcquireLock(tabId, url, stage){
  const q = queueKeyFromUrl(url);
  const now = Date.now();
  if(lockExpired() || actionLock.tabId==null){
    actionLock = {tabId, at: now, until: now + LOCK_TTL_MS, queue: q, stage: stage||null};
    return {granted:true, reason:"fresh"};
  }
  if(actionLock.tabId === tabId){
    actionLock.until = now + LOCK_TTL_MS;
    actionLock.queue = q;
    actionLock.stage = stage||actionLock.stage;
    return {granted:true, reason:"same"};
  }
  // If priority is enabled and requester is higher than current holder, preempt.
  const rq = queueRank(q);
  const hq = queueRank(actionLock.queue);
  if(rq>0 && rq>hq){
    actionLock = {tabId, at: now, until: now + LOCK_TTL_MS, queue: q, stage: stage||null};
    return {granted:true, reason:"preempt"};
  }
  return {granted:false, reason:"locked"};
}

function releaseLock(tabId){
  if(actionLock.tabId===tabId){
    actionLock = {tabId:null, at:0, until:0, queue:null, stage:null};
    return {released:true};
  }
  return {released:false};
}

function focusOrCreate(kind){
  const currentId = (kind==="list")?listWinId:statusWinId;
  if(!currentId){ create(kind); return; }
  chrome.windows.get(currentId, w=>{
    if(chrome.runtime.lastError || !w){
      if(kind==="list") listWinId=null; else statusWinId=null;
      create(kind); return;
    }
    chrome.windows.update(currentId, {focused:true}, ()=>{ void chrome.runtime.lastError; });
  });
}
function create(kind){
  if(kind==="list"){
    chrome.windows.create({url:chrome.runtime.getURL("list.html"),type:"popup",width:520,height:720,focused:true}, w=>{ listWinId=w?.id??null; });
  }else{
    chrome.windows.create({url:chrome.runtime.getURL("status.html"),type:"popup",width:520,height:360,focused:true}, w=>{ statusWinId=w?.id??null; });
  }
}

async function ensurePlanTabs(){
  // attach existing vine tabs first
  const openTabs = await chrome.tabs.query({ url: ["https://www.amazon.co.jp/vine/vine-items*"] }).catch(()=>[]);
  for(const t of openTabs){
    const plan = planByUrl(t.url||"");
    if(!plan) continue;
    if(!isSlotEnabled(plan.slot)) continue;
    const exists = Object.values(tabs).some(x=>x.slot===plan.slot);
    if(exists) continue;
    if(!run) break; // stop opening tabs if user pressed Stop
    tabs[t.id]={slot:plan.slot,label:plan.label,state:"監",detail:"",url:t.url||plan.url,updatedAt:Date.now(),createdByExt:false};
  }
  // create missing
  for(const plan of SLOT_PLAN){
    if(!isSlotEnabled(plan.slot)) continue;
    const exists = Object.values(tabs).some(x=>x.slot===plan.slot);
    if(exists) continue;
    if(!run) break; // stop opening tabs if user pressed Stop
    const created = await new Promise(r=>{
      chrome.tabs.create({url:plan.url,active:false}, tab=>r(tab));
    });
    if(created?.id){
      tabs[created.id]={slot:plan.slot,label:plan.label,state:"監",detail:"",url:created.url||plan.url,updatedAt:Date.now(),createdByExt:true};
    }
    // stagger tab creation to look less bursty
    await sleep(3000);
  }
  broadcast();
}

function sleep(ms){ return new Promise(r=>setTimeout(r,ms)); }
async function reloadLoop(){
  if(loopRunning) return;
  loopRunning=true;
  while(run){
    // If Amazon is blocking ("ご迷惑" etc.), pause scanning to avoid worsening.
    if(Date.now() < blockedUntil){
      const ms = Math.min(60000, blockedUntil - Date.now());
      await sleep(ms);
      continue;
    }

    const ordered = Object.entries(tabs).map(([id,info])=>({id:Number(id),...info}))
      .sort((a,b)=>{
        const ar = queueRank(queueKeyFromUrl(a.url||""));
        const br = queueRank(queueKeyFromUrl(b.url||""));
        if(ar!==br) return br-ar; // higher rank first
        return a.slot-b.slot;
      })
      .filter(x=>isSlotEnabled(x.slot))
      .slice(0,5);
    for(const t of ordered){
      if(!run) break;
      chrome.tabs.reload(t.id, {}, ()=>{ void chrome.runtime.lastError; });
      // tab may have been closed/replaced while looping
      if(tabs[t.id]) tabs[t.id].updatedAt=Date.now();
      broadcast();
      await sleep(2000);
    }
    // wait remaining time so each slot is roughly refreshed every speedBaseMs
    const roundWork = ordered.length * 2000;
    let waitMs = Math.max(0, (Number(speedBaseMs)||20000) - roundWork);
    if(backoffExtraMs>0){ waitMs += backoffExtraMs; backoffExtraMs = Math.max(0, Math.floor(backoffExtraMs*0.8)); }
    await sleep(waitMs);
  }
  loopRunning=false;
}


async function closeCreatedTabs(){
  const ids = Object.entries(tabs)
    .filter(([id,info])=>info && info.createdByExt)
    .map(([id])=>Number(id));
  if(ids.length===0) return;
  // close silently; tabs.onRemoved will clean tabs{} entries
  try{ await chrome.tabs.remove(ids); }catch(e){}
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse)=>{
  if(msg.type==="openList") focusOrCreate("list");
  if(msg.type==="openStatus") focusOrCreate("status");
  if(msg.type==="closeList"){ if(listWinId) chrome.windows.remove(listWinId, ()=>{void chrome.runtime.lastError;}); listWinId=null; }
  if(msg.type==="closeStatus"){ if(statusWinId) chrome.windows.remove(statusWinId, ()=>{void chrome.runtime.lastError;}); statusWinId=null; }

  
  if(msg.type==="setEnabledSlots"){
    const arr = Array.isArray(msg.enabledSlots) ? msg.enabledSlots.slice(0,5).map(v=>v!==false) : null;
    if(arr){
      enabledSlots = arr;
      chrome.storage.local.set({enabledSlots}, ()=>{ void chrome.runtime.lastError; });

      // If running, close extension-created tabs that are now disabled
      if(run){
        const toClose = Object.entries(tabs)
          .filter(([id,info])=>info && info.createdByExt && !isSlotEnabled(info.slot))
          .map(([id])=>Number(id));
        if(toClose.length){
          try{ chrome.tabs.remove(toClose, ()=>{ void chrome.runtime.lastError; }); }catch(e){}
        }
      }
      broadcast();
    }
    return;
  }

  if(msg.type==="setPriorityQueues"){
    const q = msg.priorityQueues;
    if(q && typeof q === 'object'){
      priorityQueues = {
        potluck: q.potluck===true,
        encore: q.encore===true,
        last_chance: q.last_chance===true
      };
      chrome.storage.local.set({priorityQueues}, ()=>{ void chrome.runtime.lastError; });
    }
    return;
  }

  if(msg.type==="ACTION_ACQUIRE" && sender.tab){
    const id = sender.tab.id;
    const url = msg.url || sender.tab.url || "";
    const stage = msg.stage || null;
    const res = tryAcquireLock(id, url, stage);
    try{ sendResponse && sendResponse(res); }catch(e){}
    return true;
  }
  if(msg.type==="ACTION_RELEASE" && sender.tab){
    const id = sender.tab.id;
    const res = releaseLock(id);
    try{ sendResponse && sendResponse(res); }catch(e){}
    return true;
  }

if(msg.type==="setRun"){
    run=!!msg.run;
    chrome.storage.local.set({run}, ()=>{ void chrome.runtime.lastError; });
    if(run){
      ensurePlanTabs();
      reloadLoop();
    }else{
      // stop: close tabs opened by this extension (do not touch user-opened Vine tabs)
      closeCreatedTabs();
    }
    return;
  }

  if(msg.type==="register" && sender.tab){
    const id=sender.tab.id;
    if(tabs[id]) return;
    const plan=planByUrl(sender.tab.url||"");
    if(plan){
      tabs[id]={slot:plan.slot,label:plan.label,state:"監",detail:"",url:sender.tab.url||plan.url,updatedAt:Date.now()};
      broadcast();
    }
    return;
  }

  if(msg.type==="getMySlot" && sender.tab){
    const id=sender.tab.id;
    const info=tabs[id]||null;
    chrome.tabs.sendMessage(id, {type:"mySlot", slot: info?info.slot:null, label: info?info.label:""}, ()=>{ void chrome.runtime.lastError; });
    return;
  }

  if(msg.type==="state" && sender.tab){
    const id=sender.tab.id;
    if(!tabs[id]) return;
    tabs[id].state=msg.state||"監";
    tabs[id].detail=msg.detail||"";
    tabs[id].url=sender.tab.url||tabs[id].url;
    tabs[id].updatedAt=Date.now();
    broadcast();
  }
});

chrome.tabs.onRemoved.addListener(id=>{ if(tabs[id]){ delete tabs[id]; broadcast(); } });
chrome.windows.onRemoved.addListener(id=>{ if(id===listWinId) listWinId=null; if(id===statusWinId) statusWinId=null; });

chrome.storage.local.get(["run","enabledSlots","priorityQueues"], d=>{
  run=!!d.run;
  if(Array.isArray(d.enabledSlots) && d.enabledSlots.length>=5) enabledSlots = d.enabledSlots.slice(0,5).map(v=>v!==false);
  if(d.priorityQueues && typeof d.priorityQueues === 'object'){
    priorityQueues = {
      potluck: d.priorityQueues.potluck===true,
      encore: d.priorityQueues.encore===true,
      last_chance: d.priorityQueues.last_chance===true
    };
  }
  if(run){ ensurePlanTabs(); reloadLoop(); }
});

const AUTO_INJECT_VH = true;
function isTargetUrl(url){
  try{
    if(!url) return false;
    if(!url.startsWith("https://www.amazon.co.jp/")) return false;
    return url.includes("/vine/") || url.includes("/checkout/");
  }catch(e){ return false; }
}



async function shouldInject(tabId){
  try{
    const res = await chrome.scripting.executeScript({
      target:{tabId},
      world:"ISOLATED",
      func: ()=>({loaded: !!window.__vine_helper_0101_loaded, controller: !!window.__vh_standalone_started})
    });
    const r = res && res[0] && res[0].result;
    return !(r && (r.loaded || r.controller));
  }catch(e){
    // if we cannot probe, try inject (may fail and log)
    return true;
  }
}

async function injectContent(tabId, url){
  try{
    // Probe: verify we can execute and send message from content world
    const probeRes = await chrome.scripting.executeScript({
      target: {tabId},
      world: "ISOLATED",
      func: () => {
        try{
          chrome.runtime.sendMessage({type:"LOG_PUSH", logType:"INFO", msg:"probe executed", meta:{href: location.href}}, ()=>{});
          return {ok:true, href: location.href, title: document.title};
        }catch(e){
          return {ok:false, err: String(e&&e.message||e)};
        }
      }
    });

    appendLog("INFO","probe result", {tabId, url, res: probeRes && probeRes[0] && probeRes[0].result});

    // Inject the real content script file
    await chrome.scripting.executeScript({
      target:{tabId},
      world: "ISOLATED",
      files:["content.js"]
    });

    try{
      const pr = probeRes && probeRes[0] && probeRes[0].result;
      if(pr && pr.ok && isBlockTitle(pr.title)){
        onBlockDetected({tabId, url, title: pr.title, href: pr.href});
      }
    }catch(e){}


    // post-inject check
    try{
      const post = await chrome.scripting.executeScript({
        target:{tabId},
        world:"ISOLATED",
        func: ()=>({loaded: !!window.__vine_helper_0101_loaded, hasVh: !!window.__vine_helper_0200_loaded})
      });
      appendLog("INFO","post-inject check", {tabId, url, res: post && post[0] && post[0].result});
    }catch(e){
      appendLog("ERROR","post-inject check failed", {tabId, url, err: String(e&&e.message||e)});
    }

    appendLog("INFO","content injected by bg", {tabId, url});
  }catch(e){
    appendLog("ERROR","inject failed", {tabId, url, err: String(e&&e.message||e)});
  }
}

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab)=>{
  try{
    if(changeInfo.status !== "complete") return;
    const url = tab && tab.url;
    if(!isTargetUrl(url)) return;
        shouldInject(tabId).then(ok=>{ if(ok) injectContent(tabId, url); else appendLog("DEBUG","skip inject (already loaded)", {tabId, url}); });
  }catch(e){}
});


chrome.runtime.onMessage.addListener((msg, sender, sendResponse)=>{
  try{
    if(!msg || !msg.type) return;
    if(msg.type==="VH_HELLO"){
      VHLOG("INFO","content hello", {tabId: sender?.tab?.id, url: sender?.tab?.url, ver: msg.ver, loadedAt: msg.loadedAt});
      sendResponse({ok:true});
      return true;
    }
  }catch(e){}
});


// --- Sound via offscreen document (MV3) ---

async function vhEnsureOffscreen(){
  try{
    if(chrome.offscreen && chrome.offscreen.hasDocument){
      const has = await chrome.offscreen.hasDocument();
      if(has) return true;
    }
    if(chrome.offscreen && chrome.offscreen.createDocument){
      await chrome.offscreen.createDocument({
        url: chrome.runtime.getURL("offscreen.html"),
        reasons: ["AUDIO_PLAYBACK"],
        justification: "Play short notification sounds for request/order events"
      });
      return true;
    }
  }catch(e){}
  return false;
}

async function vhPlaySound(kind){
  try{
    const d = await chrome.storage.local.get(["soundOn","soundDetailSrc","soundOrderSrc"]);
    if(d.soundOn === false) return;
    const ok = await vhEnsureOffscreen();
    if(!ok) return;

    // kind: "detail" | "order" | "request" | "default"
    let src = null;
    if(kind === "detail" && d.soundDetailSrc) src = d.soundDetailSrc;
    if(kind === "order"  && d.soundOrderSrc)  src = d.soundOrderSrc;

    chrome.runtime.sendMessage({type:"VH_PLAY_SOUND", kind, src});
  }catch(e){}
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse)=>{
  if(msg && msg.type==="VH_BG_PLAY_SOUND"){
    vhPlaySound(msg.kind || "default");
    sendResponse && sendResponse({ok:true});
    return true;
  }
});

chrome.storage.onChanged.addListener((ch)=>{
  if(ch.speedBaseMs && typeof ch.speedBaseMs.newValue==="number") speedBaseMs = ch.speedBaseMs.newValue;
});
