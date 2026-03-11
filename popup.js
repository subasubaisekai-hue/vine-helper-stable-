const $ = (id)=>document.getElementById(id);
const splitWords = (v)=>String(v||"").split(/\s+/).map(s=>s.trim()).filter(Boolean);

/* main */
const startBtn = $("start");
const stopBtn  = $("stop");
const state    = $("state");
const slots    = $("slots");
const openList = $("openList");
const openStatus = $("openStatus");
const highBtn  = $("highBtn");
const highBtn2 = $("highBtn2");
const testModeToggle = $("testModeToggle");
const testPickBtn = $("testPickBtn");

/* priority (queue) */
const prioPotluck = $("prioPotluck");
const prioEncore = $("prioEncore");
const prioLastChance = $("prioLastChance");

/* high */
const highList = $("highList");

/* genre */
const genreSelect = $("genreSelect");
const newGenreName = $("newGenreName");
const addGenreBtn = $("addGenre");
const deleteGenreBtn = $("deleteGenre");
const genreMinPrice = $("genreMinPrice");
const saveGenrePrice = $("saveGenrePrice");
const genreWords = $("genreWords");
const addGenreWordsBtn = $("addGenreWords");
const genreWordsList = $("genreWordsList");


const ngCollapseToggle = $("ngCollapseToggle");
if(ngCollapseToggle){
 chrome.storage.local.get(["ngCollapseEnabled"],d=>{
   ngCollapseToggle.checked=!!d.ngCollapseEnabled;
 });
 ngCollapseToggle.addEventListener("change",()=>{
   chrome.storage.local.set({ngCollapseEnabled:ngCollapseToggle.checked});
 });
}

/* ng */
const ngInput = $("ngInput");
const addNgBtn = $("addNg");
const ngList = $("ngList");

/* logs */
const logListItems = $("logListItems");
const logListTech  = $("logListTech");
const clearLogsBtn = $("clearLogs");
const exportLogsZipBtn = $("exportLogsZip");
const resetRequestedBtn = $("resetRequested");
const resetExcludedBtn = $("resetExcluded");
const soundToggle = $("soundToggle");
const soundDetailFile = $("soundDetailFile");
const soundOrderFile  = $("soundOrderFile");
const clearSoundDetailBtn = $("clearSoundDetail");
const clearSoundOrderBtn  = $("clearSoundOrder");

/* settings import/export */
const exportSettingsBtn = $("exportSettings");
const importSettingsBtn = $("importSettings");
const importFile = $("importFile");

// Keys we consider "settings" (do NOT include runtime state like run/_tabsState)
const SETTINGS_KEYS = [
  "genres",          // ジャンル（金額/指定ワード含む）
  "ngWords",         // NGワード
  "autoPlaceOrder",        // 注文確定許可
  "highMode",              // (互換)旧 高額ON/OFF
  "enabledSlots",    // 開くタブ ON/OFF
  "soundOn",         // 注文確定通知音 ON/OFF
  "soundDetailSrc",  // 詳細クリック音（カスタム）
  "soundOrderSrc",   // 注文確定音（カスタム）
  "speedBaseMs",     // 更新速度
  "priorityQueues"   // 監視/自動クリック 優先
];

function readPriorityQueues(cb){
  
// init: test mode persistence
try{
  chrome.storage.local.get(["testMode"], d=>{
    if(testModeToggle) testModeToggle.checked = !!d.testMode;
  });
}catch(e){}
if(testModeToggle){
  testModeToggle.addEventListener("change", ()=>{
    chrome.storage.local.set({testMode: !!testModeToggle.checked}, ()=>{ void chrome.runtime.lastError; });
  });
}
// one-shot test pick (does not require run)
if(testPickBtn){
  testPickBtn.addEventListener("click", async ()=>{
    try{
      // ensure testMode ON for safety
      const tm = !!(await chrome.storage.local.get(["testMode"])).testMode;
      if(!tm){
        chrome.storage.local.set({testMode:true}, ()=>{ void chrome.runtime.lastError; });
        if(testModeToggle) testModeToggle.checked = true;
      }
      chrome.storage.local.set({testPickOnce:true}, ()=>{ void chrome.runtime.lastError; });
      // kick active tab immediately
      const [tab] = await chrome.tabs.query({active:true, currentWindow:true});
      if(tab && tab.id){
        chrome.tabs.sendMessage(tab.id, {type:"VH_RUN_TEST_PICK"}, ()=>{ void chrome.runtime.lastError; });
      }
    }catch(e){}
  });
}

chrome.storage.local.get(["priorityQueues"], d=>{
    const q = d.priorityQueues && typeof d.priorityQueues === "object" ? d.priorityQueues : {};
    if(prioPotluck) prioPotluck.checked = q.potluck === true;
    if(prioEncore) prioEncore.checked = q.encore === true;
    if(prioLastChance) prioLastChance.checked = q.last_chance === true;
    if(cb) cb({
      potluck: prioPotluck ? !!prioPotluck.checked : false,
      encore: prioEncore ? !!prioEncore.checked : false,
      last_chance: prioLastChance ? !!prioLastChance.checked : false
    });
  });
}
function pushPriorityQueues(){
  const q = {
    potluck: prioPotluck ? !!prioPotluck.checked : false,
    encore: prioEncore ? !!prioEncore.checked : false,
    last_chance: prioLastChance ? !!prioLastChance.checked : false
  };
  chrome.storage.local.set({priorityQueues: q}, ()=>{ void chrome.runtime.lastError; });
  chrome.runtime.sendMessage({type:"setPriorityQueues", priorityQueues: q});
}

/* open-tab toggles (slot enable) */
const tabEn = [0,1,2,3,4].map(i=>document.getElementById("tabEnable"+i)).filter(Boolean);

function readEnabledSlots(cb){
  chrome.storage.local.get(["enabledSlots"], d=>{
    const arr = Array.isArray(d.enabledSlots) ? d.enabledSlots : [true,true,true,true,true];
    // update UI
    tabEn.forEach((el,idx)=>{ if(el) el.checked = arr[idx]!==false; });
    if(cb) cb(arr);
  });
}
function pushEnabledSlots(){
  if(!tabEn.length) return;
  const arr = tabEn.map(el=>!!el.checked);
  chrome.storage.local.set({enabledSlots: arr}, ()=>{ void chrome.runtime.lastError; });
  chrome.runtime.sendMessage({type:"setEnabledSlots", enabledSlots: arr});
}

/* Tabs */
document.querySelectorAll(".tabbtn").forEach(btn=>{
  btn.addEventListener("click", ()=>{
    const tab = btn.dataset.tab;
    document.querySelectorAll(".tabbtn").forEach(b=>b.classList.toggle("active", b===btn));
    document.querySelectorAll(".tab").forEach(t=>t.classList.toggle("active", t.id===`tab-${tab}`));
  });
});


// ---- Log DB / ZIP export helpers ----
const VHLOG_DB_NAME = "vh_log_db";
const VHLOG_DB_VER  = 1;
const VHLOG_STORE   = "logs";

function openLogDb(){
  return new Promise((resolve,reject)=>{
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
      req.onerror = ()=>reject(req.error);
    }catch(e){ reject(e); }
  });
}

async function readAllLogsFromDb(){
  const db = await openLogDb();
  return await new Promise((resolve,reject)=>{
    const tx = db.transaction(VHLOG_STORE,"readonly");
    const st = tx.objectStore(VHLOG_STORE);
    const req = st.getAll();
    req.onsuccess = ()=>resolve(req.result||[]);
    req.onerror = ()=>reject(req.error);
  });
}

// CRC32 for ZIP
const __crcTable = (()=>{ 
  const t = new Uint32Array(256);
  for(let i=0;i<256;i++){
    let c=i;
    for(let k=0;k<8;k++) c = (c & 1) ? (0xEDB88320 ^ (c>>>1)) : (c>>>1);
    t[i]=c>>>0;
  }
  return t;
})();
function crc32(u8){
  let c=0xFFFFFFFF;
  for(let i=0;i<u8.length;i++){
    c = __crcTable[(c ^ u8[i]) & 0xFF] ^ (c>>>8);
  }
  return (c ^ 0xFFFFFFFF)>>>0;
}
function u16(v){ return [v & 0xFF, (v>>>8)&0xFF]; }
function u32(v){ return [v & 0xFF, (v>>>8)&0xFF, (v>>>16)&0xFF, (v>>>24)&0xFF]; }
function strToU8(s){ return new TextEncoder().encode(String(s)); }

// Minimal ZIP (STORE) builder: entries = [{name, data(Uint8Array)}]
function buildZip(entries){
  const files = [];
  let offset = 0;
  const cd = [];
  for(const e of entries){
    const nameU8 = strToU8(e.name);
    const dataU8 = e.data;
    const crc = crc32(dataU8);
    // local file header
    const lf = [];
    lf.push(...[0x50,0x4b,0x03,0x04]); // signature
    lf.push(...u16(20)); // version needed
    lf.push(...u16(0));  // flag
    lf.push(...u16(0));  // method 0 store
    lf.push(...u16(0),...u16(0)); // time/date
    lf.push(...u32(crc));
    lf.push(...u32(dataU8.length));
    lf.push(...u32(dataU8.length));
    lf.push(...u16(nameU8.length));
    lf.push(...u16(0)); // extra len
    const lfBytes = new Uint8Array(lf);
    files.push(lfBytes, nameU8, dataU8);

    // central directory header
    const cdh=[];
    cdh.push(...[0x50,0x4b,0x01,0x02]);
    cdh.push(...u16(20)); // version made by
    cdh.push(...u16(20)); // version needed
    cdh.push(...u16(0));  // flag
    cdh.push(...u16(0));  // method
    cdh.push(...u16(0),...u16(0));
    cdh.push(...u32(crc));
    cdh.push(...u32(dataU8.length));
    cdh.push(...u32(dataU8.length));
    cdh.push(...u16(nameU8.length));
    cdh.push(...u16(0)); // extra
    cdh.push(...u16(0)); // comment
    cdh.push(...u16(0)); // disk start
    cdh.push(...u16(0)); // int attrs
    cdh.push(...u32(0)); // ext attrs
    cdh.push(...u32(offset)); // local header offset
    const cdhBytes = new Uint8Array(cdh);
    cd.push(cdhBytes, nameU8);

    offset += lfBytes.length + nameU8.length + dataU8.length;
  }

  // End of central directory
  const cdSize = cd.reduce((s,a)=>s+a.length,0);
  const cdOffset = offset;
  const eocd=[];
  eocd.push(...[0x50,0x4b,0x05,0x06]);
  eocd.push(...u16(0)); // disk
  eocd.push(...u16(0)); // disk cd
  eocd.push(...u16(entries.length));
  eocd.push(...u16(entries.length));
  eocd.push(...u32(cdSize));
  eocd.push(...u32(cdOffset));
  eocd.push(...u16(0)); // comment len
  const outParts=[...files, ...cd, new Uint8Array(eocd)];
  const total = outParts.reduce((s,a)=>s+a.length,0);
  const out = new Uint8Array(total);
  let p=0;
  for(const part of outParts){ out.set(part,p); p+=part.length; }
  return out;
}

function downloadBlob(blob, filename){
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(()=>{ try{ URL.revokeObjectURL(url); }catch(e){} try{ a.remove(); }catch(e){} }, 1000);
}
// --------------------------------------

function escapeHtml(s){
  return String(s).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;")
    .replaceAll('"',"&quot;").replaceAll("'","&#39;");
}
function cls(s){
  if(s==="監") return "g";
  if(s==="成") return "r";
  if(s==="警") return "y";
  return "b";
}
function refreshRun(run){
  if(run){
    startBtn.className="running";
    stopBtn.className="";
    state.innerHTML="<small>状態: 稼働中</small>";
  }else{
    stopBtn.className="stopped";
    startBtn.className="";
    state.innerHTML="<small>状態: 停止中</small>";
  }
}
// 注文確定（安全スイッチ）表示
function refreshHigh(on){
  const txt = on ? "注文確定ON" : "注文確定OFF";
  const c = on ? "on" : "off";
  highBtn.textContent = txt;  highBtn.className = c;
  highBtn2.textContent = txt; highBtn2.className = c;
}
function drawSlots(tabsObj){
  slots.innerHTML="";
  const arr=Object.values(tabsObj||{}).sort((a,b)=>a.slot-b.slot);
  for(let i=0;i<5;i++){
    const t=arr.find(x=>x.slot===i);
    const div=document.createElement("div");
    div.className="t "+(t?cls(t.state):"");
    const line1 = (i+1)+(t?t.state:"-");
    const line2 = (t && t.detail) ? t.detail : "";
    div.innerHTML = `<div>${line1}</div><div style="font-size:10px">${escapeHtml(line2)}</div>`;
    slots.appendChild(div);
  }
}

function ensureGenres(d){
  let genres = d.genres;
  if(!Array.isArray(genres) || genres.length===0){
    const baseWords = d.keywords || [];
    const basePrice = (typeof d.highPrice==="number") ? d.highPrice : 0;
    genres = [{
      id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
      name: "デフォルト",
      minPrice: basePrice || 0,
      words: baseWords
    }];
    chrome.storage.local.set({genres});
  }
  return genres;
}

function renderHigh(genres){
  highList.innerHTML="";
  genres.forEach(g=>{
    const card=document.createElement("div");
    card.className="card";
    card.innerHTML = `
      <h4>${escapeHtml(g.name)}</h4>
      <div><small>対象ワード: ${g.words && g.words.length ? g.words.map(w=>`<span class="pill">${escapeHtml(w)}</span>`).join("") : "（なし）"}</small></div>
      <div class="row">
        <input type="number" class="price" data-id="${g.id}" placeholder="円" value="${(typeof g.minPrice==="number")?g.minPrice:""}">
        <button class="savePrice" data-id="${g.id}" style="flex:0 0 110px">保存</button>
      </div>
    `;
    highList.appendChild(card);
  });

  highList.querySelectorAll(".savePrice").forEach(btn=>{
    btn.addEventListener("click", ()=>{
      const id = btn.dataset.id;
      const inp = highList.querySelector(`input.price[data-id="${id}"]`);
      const v = Number(inp.value)||0;
      chrome.storage.local.get(["genres"], d=>{
        const gs = (d.genres||[]).map(x=>x.id===id ? {...x, minPrice:v} : x);
        chrome.storage.local.set({genres: gs});
      });
    });
  });
}

function fillGenreSelect(genres, selectedId){
  genreSelect.innerHTML="";
  genres.forEach(g=>{
    const opt=document.createElement("option");
    opt.value=g.id;
    opt.textContent=g.name;
    if(selectedId && selectedId===g.id) opt.selected=true;
    genreSelect.appendChild(opt);
  });
}
function getSelectedGenre(genres){
  const id = genreSelect.value;
  return genres.find(g=>g.id===id) || genres[0];
}
function renderGenreEditor(genres){
  if(!genres.length){
    genreWordsList.innerHTML = "<small>ジャンルがありません</small>";
    return;
  }
  const g = getSelectedGenre(genres);
  genreMinPrice.value = (typeof g.minPrice==="number") ? g.minPrice : 0;

  genreWordsList.innerHTML = "";
  if(!g.words || !g.words.length){
    genreWordsList.innerHTML = "<small>指定ワードがありません</small>";
  }else{
    g.words.forEach((w,i)=>{
      const pill=document.createElement("span");
      pill.className="pill";
      pill.innerHTML = `${escapeHtml(w)} <button data-i="${i}" title="削除">×</button>`;
      pill.querySelector("button").addEventListener("click", ()=>{
        chrome.storage.local.get(["genres"], d=>{
          const gs=d.genres||[];
          const g2=gs.find(x=>x.id===g.id);
          if(!g2) return;
          const words=[...(g2.words||[])];
          words.splice(i,1);
          const next=gs.map(x=>x.id===g.id ? {...x, words} : x);
          chrome.storage.local.set({genres: next});
        });
      });
      genreWordsList.appendChild(pill);
    });
  }

  deleteGenreBtn.disabled = (genres.length<=1);
  deleteGenreBtn.textContent = (genres.length<=1) ? "削除不可（最低1ジャンル必要）" : "このジャンルを削除";
  deleteGenreBtn.className = (genres.length<=1) ? "" : "stopped";
}

function renderNgList(words){
  ngList.innerHTML="";
  if(!words.length){
    ngList.innerHTML="<small>NGワードなし</small>";
    return;
  }
  words.forEach((w,i)=>{
    const pill=document.createElement("span");
    pill.className="pill";
    pill.innerHTML = `${escapeHtml(w)} <button title="削除">×</button>`;
    pill.querySelector("button").addEventListener("click", ()=>{
      chrome.storage.local.get(["ngWords"], d=>{
        const a=[...(d.ngWords||[])];
        a.splice(i,1);
        chrome.storage.local.set({ngWords:a});
      });
    });
    ngList.appendChild(pill);
  });
}

function isProductLog(l){
  const type = String(l?.type||"").toUpperCase();
  const msg  = String(l?.msg||"");
  // エラー/警告は基本「技術」に寄せる
  if(type==="ERROR" || type==="WARN") return false;

  const kw = [
    "スキャン", "一致", "matched", "商品", "リク", "リクエスト",
    "注文", "確定", "キャンセル", "スキップ", "高額", "価格", "minPrice"
  ];
  for(const k of kw){
    if(msg.includes(k)) return true;
  }
  const meta = l?.meta || {};
  // 金額・商品系のメタがある場合も商品ログへ
  if(meta && (meta.total!=null || meta.subtotal!=null || meta.price!=null || meta.asin || meta.title)) return true;
  return false;
}

function renderLogs(logs){
  const arr = Array.isArray(logs) ? logs.slice().reverse() : [];
  if(!logListItems || !logListTech) return;

  const items = [];
  const tech  = [];
  for(const l of arr){
    (isProductLog(l) ? items : tech).push(l);
  }
  const render = (target, list)=>{
    // suppress consecutive duplicates in display
    const filtered = [];
    let prevSig = "";
    for(const l of list){
      const sig = `${l.type||""}|${l.msg||""}|${l.meta?JSON.stringify(l.meta):""}`;
      if(sig===prevSig) continue;
      prevSig = sig;
      filtered.push(l);
    }

    if(!filtered.length){
      target.innerHTML = "<small>ログなし</small>";
      return;
    }
    target.innerHTML = filtered.map(l=>{
      const t = new Date(l.ts||Date.now()).toLocaleString();
      return `<div class="logitem">
        <div class="logline"><span class="logtype">${escapeHtml(l.type||"LOG")}</span><span class="logmsg">${escapeHtml(l.msg||"")}</span></div>
        <div class="logtime">${escapeHtml(t)} ${l.meta?escapeHtml(JSON.stringify(l.meta)):""}</div>
      </div>`;
    }).join("");
  };

  render(logListItems, items);
  render(logListTech, tech);
}


/* initial */
chrome.storage.local.get(["run","testMode","autoPlaceOrder","highMode","_tabsState","genres","keywords","highPrice","ngWords","vhLogs","soundOn","soundDetailSrc","soundOrderSrc","priorityQueues"], d=>{
  refreshRun(!!d.run);
  // 注文確定（安全スイッチ）は autoPlaceOrder を参照
  refreshHigh(!!d.autoPlaceOrder);
  if(soundToggle) soundToggle.checked = (d.soundOn !== false);
  readEnabledSlots();
  readPriorityQueues();
  drawSlots(d._tabsState||{});

  const genres = ensureGenres(d);
  renderHigh(genres);
  fillGenreSelect(genres, genres[0]?.id);
  renderGenreEditor(genres);
  renderNgList(d.ngWords||[]);
  renderLogs(d.vhLogs||[]);
});

chrome.storage.onChanged.addListener(ch=>{
  if(ch.run) refreshRun(!!ch.run.newValue);
  if(ch.autoPlaceOrder) refreshHigh(!!ch.autoPlaceOrder.newValue);
  if(ch._tabsState) drawSlots(ch._tabsState.newValue||{});
  if(ch.genres){
    const genres = ch.genres.newValue || [];
    renderHigh(genres);
    const current = genreSelect.value || genres[0]?.id;
    fillGenreSelect(genres, current);
    renderGenreEditor(genres);
  }
  if(ch.ngWords) renderNgList(ch.ngWords.newValue||[]);
  if(ch.vhLogs) renderLogs(ch.vhLogs.newValue||[]);
  if(ch.soundOn && soundToggle) soundToggle.checked = (ch.soundOn.newValue !== false);
  if(ch.priorityQueues) readPriorityQueues();
});

// priority queue checkbox handlers
[prioPotluck, prioEncore, prioLastChance].filter(Boolean).forEach(el=>{
  el.addEventListener("change", pushPriorityQueues);
});

/* main actions */
startBtn.onclick = ()=>chrome.runtime.sendMessage({type:"setRun", run:true});
stopBtn.onclick  = ()=>chrome.runtime.sendMessage({type:"setRun", run:false});

function toggleHigh(){
  // 注文確定（安全スイッチ）: autoPlaceOrder を切り替える
  chrome.storage.local.get(["autoPlaceOrder"], d=>chrome.storage.local.set({autoPlaceOrder: !d.autoPlaceOrder}));
}
highBtn.onclick  = toggleHigh;
highBtn2.onclick = toggleHigh;

openList.onclick = ()=>chrome.runtime.sendMessage({type:"openList"});
openStatus.onclick = ()=>chrome.runtime.sendMessage({type:"openStatus"});

/* genre actions */
addGenreBtn.onclick = ()=>{
  const name = newGenreName.value.trim();
  if(!name) return;
  chrome.storage.local.get(["genres"], d=>{
    const genres = d.genres||[];
    genres.push({ id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()), name, minPrice: 0, words: [] });
    chrome.storage.local.set({genres});
    newGenreName.value="";
  });
};

genreSelect.onchange = ()=>chrome.storage.local.get(["genres"], d=>renderGenreEditor(d.genres||[]));

saveGenrePrice.onclick = ()=>{
  const v = Number(genreMinPrice.value)||0;
  const id = genreSelect.value;
  chrome.storage.local.get(["genres"], d=>{
    const genres=(d.genres||[]).map(g=>g.id===id ? {...g, minPrice:v} : g);
    chrome.storage.local.set({genres});
  });
};

addGenreWordsBtn.onclick = ()=>{
  const words = splitWords(genreWords.value);
  if(!words.length) return;
  const id = genreSelect.value;
  chrome.storage.local.get(["genres"], d=>{
    const genres=(d.genres||[]).map(g=>{
      if(g.id!==id) return g;
      const nextWords=[...(g.words||[])];
      words.forEach(w=>{ if(!nextWords.includes(w)) nextWords.push(w); });
      return {...g, words: nextWords};
    });
    chrome.storage.local.set({genres});
    genreWords.value="";
  });
};

deleteGenreBtn.onclick = ()=>{
  const id = genreSelect.value;
  chrome.storage.local.get(["genres"], d=>{
    const genres=d.genres||[];
    if(genres.length<=1) return;
    const next=genres.filter(g=>g.id!==id);
    chrome.storage.local.set({genres: next});
  });
};

/* NG */
addNgBtn.onclick = ()=>{
  const words = splitWords(ngInput.value);
  if(!words.length) return;
  chrome.storage.local.get(["ngWords"], d=>{
    const a=[...(d.ngWords||[])];
    words.forEach(w=>{ if(!a.includes(w)) a.push(w); });
    chrome.storage.local.set({ngWords:a});
    ngInput.value="";
  });
};

/* Logs */
clearLogsBtn.onclick = async ()=>{
  chrome.storage.local.set({vhLogs: [], vhLastSig: ""});
  try{
    const db = await openLogDb();
    await new Promise((resolve,reject)=>{
      const tx = db.transaction(VHLOG_STORE,"readwrite");
      tx.oncomplete = ()=>resolve();
      tx.onerror = ()=>reject(tx.error);
      tx.objectStore(VHLOG_STORE).clear();
    });
  }catch(e){}
};

if(exportLogsZipBtn){
  exportLogsZipBtn.onclick = async ()=>{
    try{
      const logs = await readAllLogsFromDb();
      const ndjson = logs.map(l=>JSON.stringify({ts:l.ts,type:l.type,msg:l.msg,meta:l.meta})).join("\n");
      const meta = {exportedAt: new Date().toISOString(), count: logs.length};
      const zipU8 = buildZip([
        {name:"vh-logs.ndjson", data: strToU8(ndjson + "\n")},
        {name:"meta.json", data: strToU8(JSON.stringify(meta,null,2))}
      ]);
      const fname = `vh-logs-${new Date().toISOString().replace(/[:.]/g,"-")}.zip`;
      downloadBlob(new Blob([zipU8], {type:"application/zip"}), fname);
      toast("ログをZIP保存しました");
    }catch(e){
      toast("ZIP保存に失敗: " + String(e&&e.message||e));
    }
  };
}
if(soundToggle){
  soundToggle.onchange = ()=>{
    chrome.storage.local.set({soundOn: !!soundToggle.checked}, ()=>{ void chrome.runtime.lastError; });
  };
}

  // カスタム通知音（ファイル）設定
  const MAX_SOUND_BYTES = 1024 * 1024 * 2; // 2MB（storage.local節約）
  const readAsDataUrl = (file)=>new Promise((res, rej)=>{
    const r = new FileReader();
    r.onerror = ()=>rej(r.error);
    r.onload = ()=>res(String(r.result||""));
    r.readAsDataURL(file);
  });
  const setAudioFromFile = async (key, file)=>{
    if(!file) return;
    if(typeof file.size==="number" && file.size > MAX_SOUND_BYTES){
      alert("音声ファイルが大きすぎます（最大2MB目安）。短い音にしてください。");
      return;
    }
    try{
      const dataUrl = await readAsDataUrl(file);
      if(!dataUrl.startsWith("data:audio")){
        alert("音声ファイルを選択してください。");
        return;
      }
      chrome.storage.local.set({[key]: dataUrl}, ()=>{ void chrome.runtime.lastError; });
    }catch(e){
      alert("音声ファイルの読み込みに失敗しました。");
    }
  };

  if(soundDetailFile){
    soundDetailFile.onchange = ()=>{ const f = soundDetailFile.files && soundDetailFile.files[0]; void setAudioFromFile("soundDetailSrc", f); };
  }
  if(soundOrderFile){
    soundOrderFile.onchange = ()=>{ const f = soundOrderFile.files && soundOrderFile.files[0]; void setAudioFromFile("soundOrderSrc", f); };
  }
  if(clearSoundDetailBtn){
    clearSoundDetailBtn.onclick = ()=>{ chrome.storage.local.remove(["soundDetailSrc"], ()=>{ void chrome.runtime.lastError; }); };
  }
  if(clearSoundOrderBtn){
    clearSoundOrderBtn.onclick = ()=>{ chrome.storage.local.remove(["soundOrderSrc"], ()=>{ void chrome.runtime.lastError; }); };
  }

if(tabEn.length){
  tabEn.forEach(el=>el.addEventListener("change", pushEnabledSlots));
}
resetRequestedBtn.onclick = ()=>{
  // Clear popup-side history (if any)
  chrome.storage.local.set({requestedItems: []}, ()=>{ void chrome.runtime.lastError; });

  // Notify all Vine/checkout tabs to clear in-memory/session caches immediately
  chrome.tabs.query({}, (tabs)=>{
    for(const t of (tabs||[])){
      if(!t || !t.id || !t.url) continue;
      const u = String(t.url);
      if(!u.startsWith("https://www.amazon.co.jp/vine/") && !u.startsWith("https://www.amazon.co.jp/checkout/")) continue;
      try{ chrome.tabs.sendMessage(t.id, {type:"VH_RESET_SESSION"}); }catch(e){}
    }
  });

  showToast("リク/処理済みをリセットしました");
  pushUILog("INFO","リク/処理済みをリセット",{});
};

// ASIN除外リストをリセット（グローバル）
if(resetExcludedBtn){
  resetExcludedBtn.onclick = ()=>{
    chrome.storage.local.set({ excludedAsins: [] }, ()=>{ void chrome.runtime.lastError; });

    // Notify all Vine/checkout tabs to clear in-memory caches immediately
    chrome.tabs.query({}, (tabs)=>{
      for(const t of (tabs||[])){
        if(!t || !t.id || !t.url) continue;
        const u = String(t.url);
        if(!u.startsWith("https://www.amazon.co.jp/vine/") && !u.startsWith("https://www.amazon.co.jp/checkout/")) continue;
        try{ chrome.tabs.sendMessage(t.id, {type:"VH_RESET_EXCLUDED"}); }catch(e){}
      }
    });

    showToast("ASIN除外リストをリセットしました");
    pushUILog("INFO","ASIN除外リストをリセット",{});
  };
}

  
function enterToAdd(el, fn){
  el.addEventListener("keydown", (e)=>{
    if(e.key==="Enter" && !e.shiftKey){
      e.preventDefault();
      fn();
    }
  });
}
enterToAdd(newGenreName, ()=>addGenreBtn.onclick());
enterToAdd(genreWords, ()=>addGenreWordsBtn.onclick());
enterToAdd(ngInput, ()=>addNgBtn.onclick());


/* ---- Speed slider (0.10.2) ----
  - fastest: base 3s (range 3-5s)
  - slowest: base 20s (range 20-22s)
  - step: 0.5s
  storage: speedBaseMs (milliseconds)
*/
(function(){
  const speedRange = document.getElementById("speedRange");
  const speedVal = document.getElementById("speedVal");
  if(!speedRange || !speedVal) return;

  function render(sec){
    const s = Number(sec)||3;
    if(s <= 3.01) speedVal.textContent = "最速（3.0s〜5.0s）";
    else speedVal.textContent = `${s.toFixed(1)}s（${s.toFixed(1)}〜${(s+2).toFixed(1)}）`;
  }

  chrome.storage.local.get(["speedBaseMs"], d=>{
    const ms = (typeof d.speedBaseMs==="number") ? d.speedBaseMs : 20000;
    const sec = Math.max(3, Math.min(20, ms/1000));
    speedRange.value = String(sec);
    render(sec);
  });

  speedRange.addEventListener("input", ()=>{
    const sec = Number(speedRange.value)||3;
    render(sec);
  });

  speedRange.addEventListener("change", ()=>{
    const sec = Number(speedRange.value)||3;
    const ms = Math.max(3000, Math.min(20000, Math.round(sec*1000)));
    chrome.storage.local.set({ speedBaseMs: ms });
  });
})();


// reflect speed changes immediately in UI label (0.10.3)
chrome.storage.onChanged.addListener(ch=>{
  if(!ch.speedBaseMs) return;
  const speedRange = document.getElementById("speedRange");
  const speedVal = document.getElementById("speedVal");
  if(!speedRange || !speedVal) return;
  const sec = Math.max(3, Math.min(20, (Number(ch.speedBaseMs.newValue)||3000)/1000));
  speedRange.value = String(sec);
  if(sec <= 3.01) speedVal.textContent = "最速（3.0s〜5.0s）";
  else speedVal.textContent = `${sec.toFixed(1)}s（${sec.toFixed(1)}〜${(sec+2).toFixed(1)}）`;
});


function renderReqCount(n){
  const el=document.getElementById('reqCount');
  if(!el) return;
  el.textContent = `リク到達: ${n} 件`;
}
chrome.storage.local.get(['requestedItems'], d=>{ renderReqCount((d.requestedItems||[]).length); });
chrome.storage.onChanged.addListener(ch=>{ if(ch.requestedItems) renderReqCount((ch.requestedItems.newValue||[]).length); });

function renderExcludedCount(n){
  const el=document.getElementById('exCount');
  if(!el) return;
  el.textContent = `ASIN除外: ${n} 件`;
}
chrome.storage.local.get(['excludedAsins'], d=>{ renderExcludedCount((d.excludedAsins||[]).length); });
chrome.storage.onChanged.addListener(ch=>{ if(ch.excludedAsins) renderExcludedCount((ch.excludedAsins.newValue||[]).length); });


/* ---- 0.10.12 Reset UI 강화 (safe) ---- */
function showToast(msg){
  const el = document.getElementById("toast");
  if(!el) return;
  el.textContent = msg;
  el.style.display = "block";
  clearTimeout(showToast._t);
  showToast._t = setTimeout(()=>{ el.style.display="none"; }, 2500);
}

function pushUILog(type, msg, meta){
  const entry = { ts: Date.now(), type, msg, meta: meta || null };
  chrome.storage.local.get(["vhLogs"], d=>{
    const a = Array.isArray(d.vhLogs) ? d.vhLogs : [];
    a.push(entry);
    const trimmed = a.length > 200 ? a.slice(a.length-200) : a;
    chrome.storage.local.set({ vhLogs: trimmed }, ()=>{ void chrome.runtime.lastError; });
  });
}

/* ---- Settings Export/Import (merge) ---- */
function downloadJson(obj, filename){
  try{
    const blob = new Blob([JSON.stringify(obj, null, 2)], {type: "application/json"});
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(()=>URL.revokeObjectURL(url), 2000);
  }catch(e){
    showToast("エクスポートに失敗しました");
    pushUILog("ERROR","設定エクスポート失敗",{err:String(e)});
  }
}

function normalizeImported(raw){
  if(!raw || typeof raw !== "object") return null;
  // Accept wrapper forms
  if(raw.cfg && typeof raw.cfg === "object") return raw.cfg;
  if(raw.data && typeof raw.data === "object") return raw.data;
  if(raw.cfg && raw.cfg.data && typeof raw.cfg.data==="object") return raw.cfg.data;
  return raw;
}

function mergeArrayUnion(a, b){
  const set = new Set([...(Array.isArray(a)?a:[]), ...(Array.isArray(b)?b:[])]);
  return [...set];
}

function mergeGenres(currentGenres, incomingGenres){
  const cur = Array.isArray(currentGenres) ? currentGenres : [];
  const inc = Array.isArray(incomingGenres) ? incomingGenres : [];
  const byId = new Map(cur.map(g=>[g.id, g]));
  inc.forEach(g=>{
    if(g && g.id){
      byId.set(g.id, g); // replace by id (most faithful restore)
    }
  });
  // Preserve original order as much as possible: keep existing order, then append new ones
  const used = new Set();
  const out = [];
  cur.forEach(g=>{
    if(g && g.id && byId.has(g.id)){
      out.push(byId.get(g.id));
      used.add(g.id);
    }
  });
  inc.forEach(g=>{
    if(g && g.id && !used.has(g.id)){
      out.push(g);
      used.add(g.id);
    }
  });
  return out;
}

function buildMergedSettings(current, incoming){
  const next = {};
  SETTINGS_KEYS.forEach(k=>{
    if(!(k in incoming)) return;
    if(k === "genres") next.genres = mergeGenres(current.genres, incoming.genres);
    else if(k === "ngWords") next.ngWords = mergeArrayUnion(current.ngWords, incoming.ngWords);
    else next[k] = incoming[k];
  });
  return next;
}

if(exportSettingsBtn){
  exportSettingsBtn.addEventListener("click", ()=>{
    chrome.storage.local.get(SETTINGS_KEYS, d=>{
      const payload = {
        vhSettingsVersion: 1,
        exportedAt: new Date().toISOString(),
        data: d
      };
      downloadJson(payload, "vine-helper-settings.json");
      showToast("設定をエクスポートしました");
      pushUILog("INFO","設定エクスポート",{keys: SETTINGS_KEYS});
    });
  });
}

if(importSettingsBtn && importFile){
  importSettingsBtn.addEventListener("click", ()=>{
    importFile.value = "";
    importFile.click();
  });

  importFile.addEventListener("change", ()=>{
    const file = importFile.files && importFile.files[0];
    if(!file) return;
    const reader = new FileReader();
    reader.onload = ()=>{
      try{
        const raw = JSON.parse(String(reader.result || "{}"));
        const incoming = normalizeImported(raw);
        if(!incoming || typeof incoming !== "object"){
          showToast("インポート失敗（形式が不正）");
          pushUILog("WARN","設定インポート失敗（形式不正）",{});
          return;
        }
        chrome.storage.local.get(SETTINGS_KEYS, cur=>{
          const merged = buildMergedSettings(cur, incoming);
          if(!Object.keys(merged).length){
            showToast("インポート対象がありません");
            pushUILog("WARN","設定インポート：対象キーなし",{});
            return;
          }
          chrome.storage.local.set(merged, ()=>{
            void chrome.runtime.lastError;
            showToast("インポート完了（マージ）");
            pushUILog("INFO","設定インポート（マージ）",{keys:Object.keys(merged)});
          });
        });
      }catch(e){
        showToast("インポート失敗（JSONエラー）");
        pushUILog("ERROR","設定インポート失敗（JSON）",{err:String(e)});
      }
    };
    reader.onerror = ()=>{
      showToast("インポート失敗（読込エラー）");
      pushUILog("ERROR","設定インポート失敗（読込）",{});
    };
    reader.readAsText(file);
  });
}

// Ensure resetRequested button actually clears requestedItems and provides feedback
(function(){
  const btn = document.getElementById("resetRequested");
  if(!btn) return;

  btn.addEventListener("click", ()=>{
    btn.disabled = true;
    const old = btn.textContent;
    btn.textContent = "リセット中...";

    chrome.storage.local.set({ requestedItems: [] }, ()=>{
      void chrome.runtime.lastError;
      chrome.storage.local.get(["requestedItems"], d=>{
        const n = (d.requestedItems||[]).length;
        if(n === 0){
          btn.textContent = "リセット完了";
          showToast("リク到達リストをリセットしました");
          pushUILog("INFO","リク到達リストをリセット",{});
        }else{
          btn.textContent = `失敗（残り${n}件）`;
          showToast(`リセットが反映されません（残り ${n}件）`);
          pushUILog("WARN","リセット反映失敗",{remain:n});
        }
        setTimeout(()=>{
          btn.textContent = old;
          btn.disabled = false;
        }, 1800);
      });
    });
  });
})();







const soundPotluckFile = $("soundPotluckFile");
const clearSoundPotluck = $("clearSoundPotluck");

if(soundPotluckFile){
 soundPotluckFile.addEventListener("change",async()=>{
   const f=soundPotluckFile.files[0];
   if(!f) return;
   const r=new FileReader();
   r.onload=()=>{
     chrome.storage.local.set({potluckSound:r.result});
   };
   r.readAsDataURL(f);
 });
}

if(clearSoundPotluck){
 clearSoundPotluck.addEventListener("click",()=>{
   chrome.storage.local.remove(["potluckSound"]);
 });
}
