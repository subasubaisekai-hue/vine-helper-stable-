// VH: injection guards (ISOLATED world)
// NOTE: Do NOT set controller-start flags here. Only guard against duplicate file injection.
if(window.__vine_helper_0101_loaded){
  try{ chrome.runtime.sendMessage({type:"LOG_PUSH", logType:"DEBUG", msg:"skip inject (already loaded)", meta:{href: location.href}}, ()=>{ void chrome.runtime.lastError; }); }catch(e){}
} else {
  window.__vine_helper_0101_loaded = true;

// One-shot test pick trigger (popup button) - run a single scan even when run=false
let __vh_forceTestPick = false;
try{
  chrome.runtime.onMessage.addListener((msg)=>{
    if(msg && msg.type==="VH_RUN_TEST_PICK"){
      __vh_forceTestPick = true;
      try{ chrome.storage.local.set({testPickOnce:true}, ()=>{ void chrome.runtime.lastError; }); }catch(e){}
      // attempt immediate tick (if defined later)
      try{ if(typeof tick==="function") tick(); }catch(e){}
    }
  });
}catch(e){}

// VH: top-level marker (runs if file parses & executes)
(()=>{ try{ chrome.runtime.sendMessage({type:"LOG_PUSH", logType:"INFO", msg:"content file start", meta:{href: location.href}}, ()=>{ void chrome.runtime.lastError; }); }catch(e){} })();

/* ==== VH standalone controller v2.2.0 (stable) ==== */
(function(){

  // Early logger for very early calls before vhLog is defined.
  function __vhEarlyPush(type, msg, meta){
    try{
      chrome.runtime.sendMessage({type:"LOG_PUSH", logType: String(type||"LOG"), msg: String(msg||""), meta: meta||null}, ()=>{ void chrome.runtime.lastError; });
    }catch(e){}
  }

  // safety alias in case of scope issues
  const __vh_alias_map = ()=>{ try{ void getMap; }catch(e){ /* no-op */ } };
  const push = (type,msg,meta)=>{
    try{ chrome.runtime.sendMessage({type:"LOG_PUSH", logType:type||"LOG", msg:String(msg||""), meta: meta||null}, ()=>{ void chrome.runtime.lastError; }); }catch(e){}
    // NOTE: UI logs are stored by background (kept at 200), full logs go to IndexedDB.
  };

  if(window.__vh_controller_started){
    push("DEBUG","standalone already started", {href: location.href});
    return;
  }
  window.__vh_controller_started = true;

  const sleep = (ms)=>new Promise(r=>setTimeout(r, ms));
  const norm = (s)=>String(s||"").toLowerCase().replace(/[\s\u3000]+/g,"").replace(/[\-‐‑‒–—―]/g,"-");

  const extractWords = (store)=>{
    const words=[];
    const pushAll=(arr)=>{ if(Array.isArray(arr)) for(const w of arr){ if(typeof w==="string" && w.trim()) words.push(w.trim()); } };
    const pushObj=(obj)=>{ if(obj && typeof obj==="object"){ for(const k of Object.keys(obj)){ const v=obj[k]; if(Array.isArray(v)) pushAll(v); else if(typeof v==="string") pushAll([v]); } } };

    const genres = Array.isArray(store.genres)? store.genres: [];
    const hasGenres = genres.length>0;

    // ★ジャンル運用時は「ジャンル内の指定ワードのみ」を対象にする（過去互換のwords/keywordsでの誤ヒットを防ぐ）
    if(hasGenres){
      for(const g of genres){
        if(!g) continue;
        pushAll(g.words); pushAll(g.list); pushAll(g.items);
      }
    }else{
      // 互換: 古い設定形式
      pushAll(store.keywords); pushAll(store.words);
      pushObj(store.wordMap); pushObj(store.wordGroups); pushObj(store.genreWords);
    }
    return Array.from(new Set(words));
  };
  const findMatchedGenre = (title, store)=>{
    const t = norm(title);
    const genres = Array.isArray(store.genres)? store.genres: [];
    for(const g of genres){
      if(!g) continue;
      const words = Array.isArray(g.words)? g.words: [];
      for(const w of words){
        const nw = norm(w);
        if(nw && t.includes(nw)){
          return {name: String(g.name||""), minPrice: Number(g.minPrice||0)||0};
        }
      }
    }
    return {name:"", minPrice:0};
  };
const isBadToken = (nw)=>{
    if(!nw) return true;
    // too short (after normalization)
    if(nw.length < 2) return true;
    // digits-only tokens: require at least 3 digits to avoid accidental "10本" etc unless user really wants it
    if(/^\d+$/.test(nw) && nw.length < 3) return true;
return false;
  };

  const findMatchedGenreAndWord = (title, store)=>{
    const t = norm(title);
    const genres = Array.isArray(store.genres)? store.genres: [];
    // genres first
    for(const g of genres){
      if(!g) continue;
      const list = []
        .concat(Array.isArray(g.words)? g.words: [])
        .concat(Array.isArray(g.list)? g.list: [])
        .concat(Array.isArray(g.items)? g.items: []);
      for(const w of list){
        const nw = norm(w);
        if(isBadToken(nw)) continue;
        if(nw && t.includes(nw)){
          return {genre:g, word:String(w), nword:nw, ntitle:t};
        }
      }
    }
    return null;
  };




// --- per-tab session state (avoid re-clicking same item) ---
const processedKey = "__vh_processed_asins_v1";
// map helpers (clicked detail timestamps)
const getMap = (k)=>{
  try{ return new Map(JSON.parse(sessionStorage.getItem(k)||"[]")); }catch(e){ return new Map(); }
};
const saveMap = (k,mapObj)=>{
  try{ sessionStorage.setItem(k, JSON.stringify(Array.from(mapObj.entries()).slice(-500))); }catch(e){}
};

const clickedDetailKey = "__vh_clicked_detail_v2";
const requestedKey = "__vh_requested_v2";
const getSet = (k)=>{
  try{ return new Set(JSON.parse(sessionStorage.getItem(k)||"[]")); }catch(e){ return new Set(); }
};
const saveSet = (k,setObj)=>{
  try{ sessionStorage.setItem(k, JSON.stringify(Array.from(setObj).slice(-500))); }catch(e){}
};

// --- Global ASIN exclusion (persisted) ---
// Purpose: Once an ASIN has been processed (detail clicked) on any queue, skip re-processing it.
// Stored in chrome.storage.local as excludedAsins: string[]
let __vh_excludedAsins = new Set();
let __vh_excludedLoadedAt = 0;
async function __vh_loadExcluded(force=false){
  const now = Date.now();
  if(!force && __vh_excludedLoadedAt && (now-__vh_excludedLoadedAt) < 5000) return __vh_excludedAsins;
  __vh_excludedLoadedAt = now;
  try{
    const d = await new Promise(res=>chrome.storage.local.get(["excludedAsins"], res));
    const arr = Array.isArray(d.excludedAsins) ? d.excludedAsins : [];
    __vh_excludedAsins = new Set(arr.map(String).filter(Boolean));
  }catch(e){}
  return __vh_excludedAsins;
}
async function __vh_addExcluded(asin){
  try{
    const a = String(asin||"").trim();
    if(!a) return;
    await __vh_loadExcluded(false);
    if(__vh_excludedAsins.has(a)) return;
    __vh_excludedAsins.add(a);
    chrome.storage.local.set({ excludedAsins: Array.from(__vh_excludedAsins).slice(-5000) }, ()=>{ void chrome.runtime.lastError; });
  }catch(e){}
}

// Listen for reset commands from popup
try{
  chrome.runtime.onMessage.addListener((msg)=>{
    const t = msg && msg.type;
    if(t === "VH_RESET_EXCLUDED"){
      __vh_excludedAsins = new Set();
      __vh_excludedLoadedAt = 0;
      return;
    }
    if(t === "VH_RESET_SESSION"){
      try{ sessionStorage.removeItem(processedKey); }catch(e){}
      try{ sessionStorage.removeItem(requestedKey); }catch(e){}
      try{ sessionStorage.removeItem(clickedDetailKey); }catch(e){}
      try{ __vh_excludedAsins = new Set(); __vh_excludedLoadedAt = 0; }catch(e){}
      return;
    }
  });
}catch(e){}

function parseYen(s){
  try{
    if(!s) return null;
    let t = String(s);

    // normalize fullwidth digits
    t = t.replace(/[０-９]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFF10 + 0x30));
    // normalize yen marks
    t = t.replace(/[￥¥]/g, "¥");
    // remove commas
    t = t.replace(/[,，]/g, "");
    t = t.replace(/\s+/g, " ");

    let m = t.match(/¥\s*([0-9]{1,9})/);
    if(m) return parseInt(m[1],10);

    m = t.match(/([0-9]{1,9})\s*円/);
    if(m) return parseInt(m[1],10);

    m = t.match(/([0-9]{3,9})/);
    if(m) return parseInt(m[1],10);

    return null;
  }catch(e){ return null; }
}



// --- Checkout helpers (B branch) ---
function extractDiscountAbs(bodyText){
  try{
    const t = String(bodyText||"");
    // 1) "-￥1,668" / "-¥1668" style (most reliable if present)
    let m = t.match(/[-−]\s*[￥¥]\s*([0-9０-９,，]{1,12})/);
    if(m){
      const v = parseYen("¥"+m[1]);
      if(Number.isFinite(v)) return Math.abs(v);
    }
    // 2) "￥1,668割引が適用されました" style
    m = t.match(/[￥¥]\s*([0-9０-９,，]{1,12})\s*割引が適用されました/);
    if(m){
      const v = parseYen("¥"+m[1]);
      if(Number.isFinite(v)) return Math.abs(v);
    }
    return null;
  }catch(e){ return null; }
}

async function tryHoverDiscountPopoverPrice(){
  try{
    const findTargets = ()=>{
      const nodes = Array.from(document.querySelectorAll("span,a,div"));
      return nodes.filter(n=>{
        const s = (n.innerText||n.textContent||"").trim();
        return s.includes("割引が適用されました");
      }).slice(0,5);
    };

    const fireHover = (el)=>{
      const opts={bubbles:true,cancelable:true,view:window};
      try{ el.scrollIntoView?.({block:"center"}); }catch(e){}
      try{ el.dispatchEvent?.(new MouseEvent("mousemove",opts)); }catch(e){}
      try{ el.dispatchEvent?.(new MouseEvent("mouseover",opts)); }catch(e){}
      try{ el.dispatchEvent?.(new MouseEvent("mouseenter",opts)); }catch(e){}
    };

    const extractFromPopover = ()=>{
      const roots = Array.from(document.querySelectorAll("[role='tooltip'], .a-popover-content, .a-popover-inner, .a-popover, .a-popover-wrapper"))
        .filter(r=>{
          const s=(r.innerText||r.textContent||"");
          return s && (s.includes("価格") || s.includes("割引"));
        })
        .slice(0,10);

      for(const r of roots){
        const s=(r.innerText||r.textContent||"");
        // prefer "価格: ￥X"
        let m = s.match(/価格\s*[:：]\s*[￥¥]\s*([0-9０-９,，]{1,12})/);
        if(m){
          const v=parseYen("¥"+m[1]);
          if(Number.isFinite(v)) return v;
        }
        // fallback "-￥X"
        m = s.match(/[-−]\s*[￥¥]\s*([0-9０-９,，]{1,12})/);
        if(m){
          const v=parseYen("¥"+m[1]);
          if(Number.isFinite(v)) return Math.abs(v);
        }
      }
      return null;
    };

    const targets=findTargets();
    if(!targets.length) return null;

    for(const el of targets){
      fireHover(el);
      const t0=Date.now();
      while(Date.now()-t0 < 1200){
        const v = extractFromPopover();
        if(v!=null) return v;
        await new Promise(r=>setTimeout(r,80));
      }
    }
    return null;
  }catch(e){
    return null;
  }
}


function isCheckoutUrl(u){
  try{
    const url = String(u||"");
    // Amazon JP checkout / order flow
    if(/\/gp\/buy\/spc\/handlers\/display\.html/i.test(url)) return true;
    if(/\/gp\/buy\/spc\//i.test(url)) return true;
    if(/\/checkout\//i.test(url)) return true;
    if(/\/gp\/buy\//i.test(url)) return true;
    if(/\/buy\//i.test(url) && /amazon\./i.test(url)) return true;
    return false;
  }catch(e){ return false; }
}

function isThankYouPage(){
  try{
    const t = (document.body && (document.body.innerText||document.body.textContent)||"");
    if(!t) return false;
    return /ご注文ありがとうございました|ご注文ありがとう|注文番号|Thank you for your order|Thanks for your order|Order placed/i.test(t);
  }catch(e){ return false; }
}


function findCheckoutTotal(){
  try{
    // 方針（checkout /spc）:
    // - 「合計」「注文合計」「商品の小計（小計）」を候補にする
    // - 「割引」「ご請求額（請求額）」は除外
    // - マイナス金額（割引）は除外
    // - ラベル行と金額行が分離していても拾う（次行/近傍探索）
    const denyHints = ["割引","ご請求額","請求額","Discount","discount","Billed","billed"];
    const allowHints = ["合計","注文合計","注文の合計","お支払い合計","Total","total","Order total","商品の小計","小計","Subtotal","subtotal"];

    const candidates = [];
    const addVal = (v)=>{ if(Number.isFinite(v)) candidates.push(v); };

    const extractFromLine = (line)=>{
      if(!line) return null;
      const s = String(line);
      // マイナス表記は除外
      if(/[-−]\s*[￥¥]/.test(s) || /[-−]\s*\d/.test(s)) return null;
      return parseYen(s);
    };

    const bodyText = document.body ? (document.body.innerText || document.body.textContent || "") : "";
    const lines = bodyText.split(/\n/).map(x=>x.trim()).filter(x=>x.length);

    // 1) ラベル行→金額行（次の1〜3行）を拾う
    for(let i=0;i<lines.length;i++){
      const line = lines[i];
      if(!allowHints.some(h=>line.includes(h))) continue;
      if(denyHints.some(h=>line.includes(h))) continue;

      const v0 = extractFromLine(line);
      if(v0!=null){ addVal(v0); continue; }

      for(let j=1;j<=3 && (i+j)<lines.length;j++){
        const nxt = lines[i+j];
        if(denyHints.some(h=>nxt.includes(h))) break;
        const v = extractFromLine(nxt);
        if(v!=null){ addVal(v); break; }
      }
    }

    // 2) DOM上のサマリー要素も拾う（テキスト分離対策）
    const summarySels = [
      "#subtotals-marketplace-table", "#spc-summary", "#order-summary", "#hlb-order-total",
      "#checkout-summary", "#spc-ordersummary", "#spcOrderSummary", ".spc-ordersummary", ".order-summary"
    ];
    for(const sel of summarySels){
      const root = document.querySelector(sel);
      if(!root) continue;
      const t = (root.innerText || root.textContent || "");
      const ls = t.split(/\n/).map(x=>x.trim()).filter(Boolean);
      for(let i=0;i<ls.length;i++){
        const line = ls[i];
        if(!allowHints.some(h=>line.includes(h))) continue;
        if(denyHints.some(h=>line.includes(h))) continue;

        const v0 = extractFromLine(line);
        if(v0!=null){ addVal(v0); continue; }

        for(let j=1;j<=3 && (i+j)<ls.length;j++){
          const nxt = ls[i+j];
          if(denyHints.some(h=>nxt.includes(h))) break;
          const v = extractFromLine(nxt);
          if(v!=null){ addVal(v); break; }
        }
      }
    }

    if(candidates.length){
      const pos = candidates.filter(v=>Number.isFinite(v) && v>0);
      if(pos.length) return Math.max(...pos);
      return Math.max(...candidates);
    }
    return null;
  }catch(e){
    return null;
  }
}
const normalizeListUrl = (u)=>{
  try{
    const x = new URL(u, location.origin);
    // keep only queue + page (if present) so &pn=&cn= noise doesn't split keys
    const q = x.searchParams.get("queue") || "";
    const page = x.searchParams.get("page") || x.searchParams.get("pn") || "";
    return x.origin + x.pathname + "?queue=" + q + (page ? "&page=" + page : "");
  }catch(e){ return u; }
};

  function findDetailInput(tile){
    try{
      const announce = Array.from(tile.querySelectorAll("span.a-button-text")).find(s => (s.textContent||"").trim() === "詳細はこちら");
      if(announce){
        const inner = announce.closest(".a-button-inner");
        const input = inner ? inner.querySelector("input.a-button-input[type='submit']") : null;
        if(input) return input;
      }
      return tile.querySelector("input.a-button-input[type='submit']") || null;
    }catch(e){ return null; }
  }

  function findModalPrice(){
  try{
    const modal =
      document.querySelector("[id*='product-details-modal']") ||
      document.querySelector("[class*='product-details-modal']") ||
      document.querySelector("[id^='vvp-product-details-modal']") ||
      document.querySelector(".a-popover-wrapper, .a-popover-inner") ||
      document.querySelector("[role='dialog']");
    const scope = modal || document.body;

    // 1) structured price
    const whole = scope.querySelector(".a-price .a-price-whole");
    if(whole){
      const frac = scope.querySelector(".a-price .a-price-fraction");
      const raw = (whole.textContent||"") + (frac ? ("." + (frac.textContent||"")) : "");
      const v = parseYen("¥" + raw);
      if(v!=null) return v;
    }

    // 2) collect candidates in modal text (¥/￥/円)
    const txt = String(scope.innerText || scope.textContent || "");
    const norm = txt.replace(/[０-９]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFF10 + 0x30))
                    .replace(/[,，]/g,"")
                    .replace(/\s+/g," ");
    const cands = [];
    for(const m of norm.matchAll(/[¥￥]\s*([0-9]{1,9})/g)){
      cands.push(parseInt(m[1],10));
    }
    for(const m of norm.matchAll(/([0-9]{1,9})\s*円/g)){
      cands.push(parseInt(m[1],10));
    }
    if(cands.length){
      return Math.max(...cands);
    }

    // 3) attribute price
    const priced = scope.querySelector("[data-price],[data-ourprice],[data-offer-price]");
    if(priced){
      const a = priced.getAttribute("data-price") || priced.getAttribute("data-ourprice") || priced.getAttribute("data-offer-price");
      const v3 = parseYen("¥"+a);
      if(v3!=null) return v3;
    }
    return null;
  }catch(e){ return null; }
}

function isVisible(el){
  try{
    if(!el) return false;
    if(el.getClientRects && el.getClientRects().length===0) return false;
    const st = window.getComputedStyle ? getComputedStyle(el) : null;
    if(st && (st.display==="none" || st.visibility==="hidden" || st.opacity==="0")) return false;
    if(el.getAttribute && el.getAttribute("aria-hidden")==="true") return false;
    return true;
  }catch(e){ return false; }
}

function getActiveModalRoot(){
  try{
    const sels = [
      "#vvp-product-details-modal",
      "[id^='vvp-product-details-modal']",
      "[id*='product-details-modal']",
      "[class*='product-details-modal']",
      ".a-popover[aria-hidden='false']",
      ".a-popover.a-popover-modal[aria-hidden='false']",
      ".a-popover-wrapper",
      ".a-popover-inner",
      ".a-modal-scroller",
      ".a-dialog",
      "[role='dialog']"
    ];
    for(const sel of sels){
      const nodes = Array.from(document.querySelectorAll(sel));
      for(const n of nodes){
        if(isVisible(n)) return n;
      }
    }
  }catch(e){}
  return null;
}

function detectModalError(){
  try{
    const modal = getActiveModalRoot();
    const scope = modal || document;
    if(scope.querySelector && scope.querySelector('.a-alert.a-alert-error, .a-alert-error, [data-testid="error"]')) return true;
    const t = String((scope.innerText || scope.textContent || ''));
    return /エラー|在庫|利用できません|申し訳|現在|入手できません|できません|対象外|Error|error|unavailable|not available/i.test(t);
  }catch(e){ return false; }
}

function findRequestBtn(){
  try{
    const modal = getActiveModalRoot();
    const scopes = [];
    if(modal) scopes.push(modal);
    // Fallback: some Vine layouts render request button outside modal
    scopes.push(document);

    const wantTexts = ['商品のリクエスト','リクエスト','Request'];
    const selectors = [
      "[data-action='vvp-request-product']",
      "[data-action*='request']",
      "[data-testid*='request']",
      "input.a-button-input[aria-labelledby='vvp-product-details-modal--request-btn-announce']",
      "input.a-button-input[aria-labelledby*='request']",
      "button[aria-label*='リクエスト']",
      "input[aria-label*='リクエスト']",
      "button[aria-label*='Request']",
      "input[aria-label*='Request']",
      "input[name*='request']",
      "button[name*='request']",
      "#vvp-product-details-modal--request-btn input",
      "#vvp-product-details-modal--request-btn button",
      "[id*='request'] input",
      "[id*='request'] button"
    ];

    for(const scope of scopes){
      if(!scope || !scope.querySelector) continue;
      for(const sel of selectors){
        const el = scope.querySelector(sel);
        if(el && isVisible(el)) return el;
      }

      const all = Array.from(scope.querySelectorAll('button,input,a,span,div'));
      for(const wt of wantTexts){
        const hit = all.find(e=>{
          if(!isVisible(e)) return false;
          const tx = ((e.innerText||e.textContent||'') + ' ' + (e.value||'')).trim();
          if(!tx) return false;
          if(/詳細はこちら/.test(tx)) return false;
          return tx.includes(wt);
        });
        if(hit){
          const btn = hit.closest("[data-action='vvp-request-product']") || hit.closest('button') || hit.closest('a') || hit.closest('span.a-button') || hit.closest('input') || hit;
          return btn;
        }
      }
    }
  }catch(e){}
  return null;
}

function closeDetailModal(){
  try{
    // common close buttons in Vine modal/popover
    const cand = Array.from(document.querySelectorAll("button,a,[role='button'],span.a-button,span.a-button-inner"));
    const byAria = cand.find(e => ((e.getAttribute?.("aria-label")||"").includes("閉じる") || (e.getAttribute?.("aria-label")||"").toLowerCase().includes("close")));
    if(byAria){ clickElem(byAria); return true; }
    const byTitle = cand.find(e => ((e.getAttribute?.("title")||"").includes("閉じる") || (e.getAttribute?.("title")||"").toLowerCase().includes("close")));
    if(byTitle){ clickElem(byTitle); return true; }
    const byText = cand.find(e => ((e.innerText||e.textContent||"").trim()==="閉じる" || (e.innerText||e.textContent||"").trim().toLowerCase()==="close"));
    if(byText){ clickElem(byText); return true; }
    const pop = document.querySelector(".a-popover") || document.querySelector("[role='dialog']") || document.querySelector(".a-modal");
    const closeIn = pop ? (pop.querySelector(".a-popover-header-close, .a-modal-close, button[aria-label*='閉じる'], button[aria-label*='Close']")) : null;
    if(closeIn){ clickElem(closeIn); return true; }
    // fallback: ESC
    document.dispatchEvent(new KeyboardEvent("keydown", {key:"Escape", code:"Escape", keyCode:27, which:27, bubbles:true}));
    return true;
  }catch(e){ return false; }
}


function findConfirmBtn(){
  try{
    const selectors = [
      "#placeYourOrder1",
      "input#placeYourOrder1",
      "button#placeYourOrder1",
      "input[name='placeYourOrder1']",
      "button[name='placeYourOrder1']",
      "#place-order-button input",
      "#place-order-button button",
      "input[name='placeYourOrder']",
      "button[name='placeYourOrder']"
    ];

    for(const sel of selectors){
      const el = document.querySelector(sel);
      if(el) return el;
    }

    const cand = Array.from(document.querySelectorAll("button,input"));

    const byText = cand.find(e=>{
      const t = (e.innerText||e.textContent||e.value||"");
      return t.includes("注文を確定") || t.includes("Place your order") || t.includes("注文する");
    });

    if(byText) return byText;

    return null;

  }catch(e){
    return null;
  }
}

  function clickElem(el){
    if(!el) return false;
    const opts={bubbles:true,cancelable:true,view:window};
    try{ el.scrollIntoView?.({block:"center"}); }catch(e){}
    try{ el.dispatchEvent?.(new MouseEvent("mousedown",opts)); }catch(e){}
    try{ el.dispatchEvent?.(new MouseEvent("mouseup",opts)); }catch(e){}
    try{ el.dispatchEvent?.(new MouseEvent("click",opts)); }catch(e){}
    try{ el.click?.(); }catch(e){}
    return true;
  }

  // state
  let inFlight = false;
  let lastActionAt = 0;
  let lastKey = null;
  let lastCheckout = null;
  let lastTickAt = 0;
  let lastRun = null;
  let lastHigh = null;
  // run flag cache for synchronous checks during awaits
  let __vh_runFlag = true;
  try{
    chrome.storage.local.get(["run"], d=>{ __vh_runFlag = !!d.run; });
    chrome.storage.onChanged.addListener((changes, area)=>{
      if(area==="local" && changes.run){ __vh_runFlag = !!changes.run.newValue; }
    });
  }catch(e){}
  function vhIsRunning(){ return !!__vh_runFlag; }

  // Cross-tab action lock (background-controlled). If unavailable, allow by default.
  function acquireActionLock(stage){
    return new Promise(resolve=>{
      try{
        chrome.runtime.sendMessage({type:"ACTION_ACQUIRE", stage: stage||null, url: location.href}, r=>{
          resolve(!!(r && r.granted));
        });
      }catch(e){
        resolve(true);
      }
      // fallback if background doesn't respond
      setTimeout(()=>resolve(true), 800);
    });
  }
  function releaseActionLock(){
    try{ chrome.runtime.sendMessage({type:"ACTION_RELEASE"}, ()=>{ void chrome.runtime.lastError; }); }catch(e){}
  }

  const ACTION_COOLDOWN_MS = 3000;
  const TICK_LOG_MS = 10000;
  const STOP_LOG_MS = 60000;
  const pendingCheckoutKey = "vh_pending_request";

  // VH: avoid repeating skip logs per session
  const skipLogged = new Set();


  async function tick(){
    const now = Date.now();
    const url = location.href;
    const isVine = url.includes("/vine/vine-items");
    const isCheckout = isCheckoutUrl(url);
    try{
      
// VH_TESTMODE_GUARD: prevent real ordering when testMode=true
async function vhGetTestMode(){
  try{
    const d = await chrome.storage.local.get(["testMode"]);
    return !!d.testMode;
  }catch(e){ return false; }
}
function vhInstallOrderGuards(){
  if(window.__vh_order_guard_installed) return;
  window.__vh_order_guard_installed = true;
  const isCheckoutPath = /\/checkout\//.test(location.pathname);
  if(!isCheckoutPath) return;
  const isOrderTarget = (el)=>{
    if(!el) return false;
    const t = (el.innerText||el.textContent||"").trim();
    const title = (el.getAttribute?.("title")||"");
    const aria = (el.getAttribute?.("aria-label")||"");
    const val = (el.value||"");
    const all = (t+" "+title+" "+aria+" "+val);
    return all.includes("注文を確定") || all.includes("Place your order") || all.includes("注文する") || all.includes("購入を確定");
  };
  const block = (e)=>{
    try{
      const trg = e.target;
      const btn = trg?.closest?.("button,input[type='submit'],input[type='button'],a,span") || trg;
      if(isOrderTarget(btn)){
        e.preventDefault();
        e.stopPropagation();
        if(e.stopImmediatePropagation) e.stopImmediatePropagation();
        try{ chrome.runtime.sendMessage({type:"LOG_PUSH", level:"WARN", msg:"テストモード: 注文確定をブロック", data:{url:location.href}}); }catch(_){}
        return false;
      }
    }catch(_){}
  };
  document.addEventListener("click", block, true);
  document.addEventListener("submit", (e)=>{
    try{
      e.preventDefault();
      e.stopPropagation();
      if(e.stopImmediatePropagation) e.stopImmediatePropagation();
      try{ chrome.runtime.sendMessage({type:"LOG_PUSH", level:"WARN", msg:"テストモード: submitをブロック", data:{url:location.href}}); }catch(_){}
      return false;
    }catch(_){}
  }, true);
}
(async()=>{
  const tm = await vhGetTestMode();
  if(tm) vhInstallOrderGuards();
})();
      // If we already clicked "商品のリクエスト", wait for navigation to checkout instead of clicking again.
      try{
  if(isVine){
    const pendRaw = sessionStorage.getItem(pendingCheckoutKey);
    if(pendRaw){
      const pend = JSON.parse(pendRaw);
      const age = Date.now() - (pend.at||0);
      if(age < 15000){
        // If modal shows error, reload and restart scanning
        if(detectModalError()){
          push("WARN","リクエスト後エラー検出: 更新して再スキャン", {ageMs: age, url});
          sessionStorage.removeItem(pendingCheckoutKey);
          setTimeout(()=>{ try{ location.reload(); }catch(e){} }, 400);
          return;
        }
        // Still on list page: wait (do not click details again)
        if(!isCheckout){
          const last = parseInt(sessionStorage.getItem("vh_pend_last")||"0",10);
          if(Date.now() - last > 1200){
            sessionStorage.setItem("vh_pend_last", String(Date.now()));
            push("DEBUG","注文画面待ち", {ageMs: age, asin: pend.asin, url});
          }
          return;
        }
      }else{
        push("WARN","注文画面待ちタイムアウト: 更新して再スキャン", {ageMs: age, asin: pend.asin, url});
        sessionStorage.removeItem(pendingCheckoutKey);
        setTimeout(()=>{ try{ location.reload(); }catch(e){} }, 400);
        return;
      }
    }
  }
}catch(e){}

      const cfg = await new Promise(res=>chrome.storage.local.get([
        "run","autoPlaceOrder","highMode","highPrice","priceInput","highPriceYen","testPickOnce",
        "keywords","words","genres","wordMap","wordGroups","genreWords","ngWords"
      ], res));
      const run = !!cfg.run;
      const forceRun = !!__vh_forceTestPick || !!cfg.testPickOnce;
      if(__vh_forceTestPick) __vh_forceTestPick = false;
      __vh_runFlag = run;
      const autoPlace = !!cfg.autoPlaceOrder; // safety
      const high = true; // legacy flag (ignored)
      const prevRun = lastRun;

      const interval = run ? TICK_LOG_MS : STOP_LOG_MS;
      if(lastRun===null || lastRun!==run || lastHigh===null || lastHigh!==high || (now-lastTickAt)>interval){
        push("TRACE","tick",{url, run, autoPlaceOrder: autoPlace});
        lastTickAt = now;
        lastRun = run;
        lastHigh = high;
      }

      if(!run && !forceRun) return;

      // start transition: clear per-tab session state to avoid "詳細クリック済み" stuck
      if(prevRun === false && run === true){
        try{ sessionStorage.removeItem(processedKey); sessionStorage.removeItem(clickedDetailKey); }catch(e){}
        push("INFO","開始: セッション状態クリア",{url});
      }

      if(inFlight){
        // keep quiet
        return;
      }

      
      // Success page detection: stop run when order completed
      if(isThankYouPage()){
        try{ sessionStorage.removeItem("vh_pending_request"); sessionStorage.removeItem("vh_pending_checkout"); }catch(e){}
        try{ chrome.storage.local.set({run:false}); }catch(e){}
        push("OK","注文成功: サンクスページ検出", {url});
        playSound("order");
        return;
      }

// Checkout auto confirm (genre): only if autoPlaceOrder ON and (total/subtotal >= lastPick.minPrice)
if(isCheckout){
  push("DEBUG","checkout page detected",{url:location.href});
  const normUrl = location.href.split("#")[0];
  if(lastCheckout === normUrl) return;
  lastCheckout = normUrl;

  let subtotal=null, total=null, discountAbs=null, hoverPrice=null;
  let bodyText="";
  try{
    bodyText = (document.body?.innerText||"");
    subtotal = extractMoneyNear(bodyText, "商品の小計");
    total    = extractMoneyNear(bodyText, "注文合計");
    discountAbs = extractDiscountAbs(bodyText);
  }catch(e){}
  try{
    if(discountAbs!=null){
      hoverPrice = await tryHoverDiscountPopoverPrice();
    }
  }catch(e){}
  // read last pick genre minPrice
  let minPrice=0;
  try{ const d = await new Promise(res=>chrome.storage.local.get(["vhLastPick"], res)); minPrice = Number(d.vhLastPick?.minPrice||0)||0; }catch(e){}

  const chosen = (discountAbs!=null?discountAbs:(hoverPrice!=null?hoverPrice:(total!=null?total:subtotal)));
  push("INFO","価格候補",{discountAbs, hoverPrice, total, subtotal, minPrice, chosen, url});
  if(!autoPlace){
    push("INFO","注文確定OFF: スキップ",{total, subtotal, minPrice, url});
    return;
  }
  if(chosen==null){
    push("WARN","金額未検出: スキップ",{url});
    return;
  }
  if(minPrice>0 && chosen < minPrice){
    push("WARN","高額未満: 注文確定スキップ",{threshold:minPrice, total:chosen, url});
    // go back to list if possible
    try{ history.back(); }catch(e){}
    return;
  }

  // click place order
  const btn = findConfirmBtn();
  if(!btn){
    push("WARN","注文確定ボタン未検出",{url});
    return;
  }
  // action lock (avoid overlap across multiple monitored tabs)
  const granted = await acquireActionLock("order");
  if(!granted){
    push("DEBUG","優先ロック中: 注文確定は待機",{url});
    return;
  }
  try{
    push("OK","注文確定クリック",{total:chosen, minPrice, url});
    try{ chrome.runtime.sendMessage({type:"VH_BG_PLAY_SOUND", kind:"order"}); }catch(e){}
    let tm=false; try{ tm = (await chrome.storage.local.get(["testMode"])).testMode===true; }catch(e){}
    if(tm){
      push("WARN","テストモード: 注文確定クリック直前で停止",{total:chosen, minPrice, url});
    }else{
      safeClick(btn);
    }
  }finally{
    setTimeout(releaseActionLock, 2000);
  }
  return;
}

if(!isVine) return;

      const tiles = Array.from(document.querySelectorAll(".vvp-item-tile"));
      push("DEBUG","一覧検出",{tiles: tiles.length, url});

      const bodyText = (document.body?.innerText||"");
      if(bodyText.includes("現在表示できる商品はありません")){
        push("WARN","商品なし",{url});
        return;
      }
      // One-shot test pick mode: pick a random visible tile and run flow even if no keyword match.
      // This mode is for checkout-flow testing only. It must NOT add ASIN to excluded list.
      const words = extractWords(cfg);
      push("DEBUG","指定ワード読込",{count: words.length, sample: words.slice(0,6), url});
      if(words.length===0){
        push("WARN","指定ワード0件",{url});
        return;
      }
      const nNgWords = (Array.isArray(cfg.ngWords)? cfg.ngWords: []).map(norm).filter(Boolean);

      let matched=0, first=null, firstKey=null;

      // One-shot test pick: choose a random tile (with detail button) that isn't processed/requested on this list page.
      const testPickOnce = !!cfg.testPickOnce;
      if(testPickOnce){
        try{ chrome.storage.local.set({testPickOnce:false}, ()=>{ void chrome.runtime.lastError; }); }catch(e){}
        const listKey = normalizeListUrl(url);
        const processed = getSet(processedKey);
        const reqSet0 = getSet(requestedKey);
        const candidates = [];
        for(const t of tiles){
          const asin = t.getAttribute("data-asin") || t.querySelector("[data-asin]")?.getAttribute("data-asin") || "";
          if(asin && (processed.has(asin + "@" + listKey) || reqSet0.has(asin + "@" + listKey))) continue;
          const detailBtn = findDetailInput(t);
          if(detailBtn) candidates.push(t);
        }
        if(candidates.length){
          const pick = candidates[Math.floor(Math.random()*candidates.length)];
          const asin = pick.getAttribute("data-asin") || pick.querySelector("[data-asin]")?.getAttribute("data-asin") || "";
          const title = (pick.querySelector(".a-truncate-full")?.textContent || pick.querySelector(".a-truncate-cut")?.textContent || pick.textContent || "").trim();
          push("WARN","テストピック: 一覧からランダム選択",{asin, title: title.slice(0,120), url});
          try{ chrome.storage.local.set({vhLastPick:{asin, title, genre:"TEST", minPrice:0, word:null, at:Date.now(), listUrl:url, testPick:true}}); }catch(e){}
          window.__vh_testPick_payload = {asin, title, url, at:Date.now()};
        }else{
          push("WARN","テストピック: 候補なし",{url});
          return;
        }
      }

      // Apply test pick override if present
      let __vh_testPickActive2 = false;
      try{
        const p = window.__vh_testPick_payload;
        if(p && (testPickOnce===true || forceRun)){
          __vh_testPickActive2 = true;
          const asinP = String(p.asin||"");
          first = tiles.find(t=>{
            const a = t.getAttribute("data-asin") || t.querySelector("[data-asin]")?.getAttribute("data-asin") || "";
            return asinP && a===asinP;
          }) || tiles.find(t=>!!findDetailInput(t)) || null;
          if(first){
            const a = asinP || (first.getAttribute("data-asin")||"");
            firstKey = (a || "test") + "@" + normalizeListUrl(url);
            matched = 1;
            push("INFO","テストピック: 選択反映",{asin:a, url});
          }
          window.__vh_testPick_payload = null;
        }
      }catch(e){}

      const skipped = {cooldown:0, ng:0, processed:0, requested:0, excluded:0};

      // global exclusion set (persisted)
      const excludedSet = await __vh_loadExcluded(false);
      for(const t of tiles){
        const asin = t.getAttribute("data-asin") || t.querySelector("[data-asin]")?.getAttribute("data-asin") || "";

        if(asin && excludedSet && excludedSet.has(asin)){
          skipped.excluded++;
          if(!skipLogged.has(asin+':excluded')){
            skipLogged.add(asin+':excluded');
            push("INFO","スキップ理由",{asin, reason:"ASIN除外", url});
          }
          continue;
        }
        const listKey = normalizeListUrl(url);
        const processed = getSet(processedKey);
        const reqSet0 = getSet(requestedKey);
        if(asin && (processed.has(asin + "@" + listKey) || reqSet0.has(asin + "@" + listKey))){
          // already requested/processed
          if(processed.has(asin + "@" + listKey)) skipped.processed++; else skipped.requested++;
          if(!skipLogged.has(asin)){
            skipLogged.add(asin);
            push("INFO","スキップ理由",{asin, reason: processed.has(asin + "@" + listKey)?"処理済み":"リクエスト済み", url});
          }
          continue;
        }
        const title = (t.querySelector(".a-truncate-full")?.textContent || t.querySelector(".a-truncate-cut")?.textContent || t.textContent || "").trim();
        const nt = norm(title);
        if(!nt) continue;
        if(nNgWords.length){
          const hitNg = nNgWords.find(w=>w && nt.includes(w));
          if(hitNg){
            skipped.ng++;
            if(!skipLogged.has(asin+':ng')){
              skipLogged.add(asin+':ng');
              const g = findMatchedGenre(title, cfg);
              push("INFO","スキップ理由",{asin, genre:g?.name||"?", hitTitle:title.slice(0,120), reason:"NGワード", word:hitNg, url});
            }
            continue;
          }
        }
        let gmw = findMatchedGenreAndWord(title, cfg);
        let hit = !!gmw;
        if(hit){
          matched++;
          if(!first){
            first=t;
            firstKey = (asin || nt.slice(0,24) || "match") + "@" + normalizeListUrl(url);
            const g = gmw?.genre || findMatchedGenre(title, cfg);
            const w = gmw?.word || null;
            push("INFO","一致検出",{asin, genre: g?.name||"?", word:w, title: title.slice(0,120), url});
            try{ chrome.storage.local.set({vhLastPick:{asin, title, genre:g?.name||"?", minPrice:g?.minPrice||0, word:w, at:Date.now(), listUrl: url}}); }catch(e){}
          }
        }
      }
      push("INFO","スキャン結果",{checked: tiles.length, matched, skipped, url});
      if(matched===0 || !first) return;

      // cooldown
      if(lastKey===firstKey && (now-lastActionAt)<ACTION_COOLDOWN_MS){
        push("DEBUG","クリッククールダウン中",{key:firstKey, remainMs: (ACTION_COOLDOWN_MS-(now-lastActionAt))});
        return;
      }

      const detail = findDetailInput(first);
      if(!detail){
        push("ERROR","詳細ボタンなし",{url});
        return;
      }

      // If this item is already requested, never click detail again.
      try{
        const reqSet1 = getSet(requestedKey);
        if(reqSet1.has(firstKey)){
          push("DEBUG","リクエスト済みスキップ",{key:firstKey, url: location.href});
          try{
            const asin2 = firstKey.split("@")[0];
            const listKey2 = normalizeListUrl(url);
            const processed2 = getSet(processedKey);
            processed2.add(asin2 + "@" + listKey2);
            saveSet(processedKey, processed2);
          }catch(e){}
          return;
        }
      }catch(e){}

      const clickedMap = getMap(clickedDetailKey);
const startedAt = clickedMap.get(firstKey) || null;

// If we already clicked detail for this key, keep waiting for request button instead of re-clicking detail
if(startedAt){
  const age = Date.now() - startedAt;
  const reqNow = findRequestBtn();
  if(reqNow){
    push("OK","待機中: リクエスト検出",{key:firstKey, ageMs: age, url});
    inFlight = true;
    try{
      // 既にこのkeyでリクエストを押しているなら二重押ししない
      try{
        const reqSet = getSet(requestedKey);
        if(reqSet.has(firstKey)){
          push("DEBUG","リクエスト済みスキップ",{key:firstKey, url: location.href});
          // clear waiting state so we don't keep clicking/locking on this key
          try{ const mp = getMap(clickedDetailKey); mp.delete(firstKey); saveMap(clickedDetailKey, mp); }catch(e){}
          try{
            const asin2 = firstKey.split("@")[0];
            const listKey2 = normalizeListUrl(url);
            const processed2 = getSet(processedKey);
            processed2.add(asin2 + "@" + listKey2);
            saveSet(processedKey, processed2);
          }catch(e){}
          try{ closeDetailModal(); }catch(e){}
          inFlight = false;
          return;
        }
        // クリック成功扱いになる直前にマーク（ここで例外が出ても致命ではない）
        reqSet.add(firstKey);
        saveSet(requestedKey, reqSet);
      }catch(e){}

      // モーダルの「商品のリクエスト」を押す（価格判定は checkout で行う）
      const granted = await acquireActionLock("request");
      if(!granted){
        push("DEBUG","優先ロック中: リクエストは待機",{url: location.href});
        // rollback "requested" mark so other tab can proceed
        try{
          const reqSet = getSet(requestedKey);
          reqSet.delete(firstKey);
          saveSet(requestedKey, reqSet);
        }catch(e){}
        inFlight = false;
        return;
      }
      // 詳細→リクエスト クリックの最小待機（1〜3秒）。表示されたら即クリック、ただし最低待機だけ守る。
      const minWaitMs = 1000 + Math.floor(Math.random()*2001);
      const waited = Date.now() - (lastActionAt||Date.now());
      const waitUntil = Date.now() + Math.max(0, minWaitMs - waited);
      if(waitUntil > Date.now()){
        push("INFO","リククリック待機", {minWaitMs, remainMs: waitUntil-Date.now(), url: location.href});
        while(Date.now() < waitUntil){
          if(!vhIsRunning()){ push("INFO","停止検出: 待機中断",{url: location.href}); return; }
          await sleep(50);
        }
      }
      try{ clickElem(reqNow); }finally{ setTimeout(releaseActionLock, 2000); }

      push("OK","リクエストクリック実行",{url: location.href});
      playSound("request");
      try{
        const asinP = firstKey.split("@")[0];
        sessionStorage.setItem(pendingCheckoutKey, JSON.stringify({asin: asinP, at: Date.now(), from: normalizeListUrl(url)}));
      }catch(e){}
      try{
        const listKey2 = normalizeListUrl(url);
        const asin2 = firstKey.split("@")[0];
        const processed2 = getSet(processedKey);
        processed2.add(asin2 + "@" + listKey2);
        saveSet(processedKey, processed2);
        push("INFO","処理済みに登録", {asin: asin2, listKey: listKey2});
      }catch(e){}
      clickedMap.delete(firstKey); saveMap(clickedDetailKey, clickedMap);
      }finally{
        setTimeout(releaseActionLock, 2000);
        setTimeout(()=>{ inFlight=false; }, 1500);
      }
    return;
  }

  if(age > 12000){
    push("WARN","待機タイムアウト: 詳細を再試行",{key:firstKey, ageMs: age, url});
    clickedMap.delete(firstKey); saveMap(clickedDetailKey, clickedMap);
  }else{
    push("DEBUG","詳細クリック済み: 待機中",{key:firstKey, ageMs: age, url});
    return;
  }
}

inFlight = true;
      // action lock (avoid overlap across multiple monitored tabs)
      const granted = await acquireActionLock("detail");
      if(!granted){
        push("DEBUG","優先ロック中: 詳細クリックは待機",{url});
        inFlight = false;
        return;
      }
      lastKey = firstKey;
      lastActionAt = now;
      try{ const mp = getMap(clickedDetailKey); mp.set(firstKey, Date.now()); saveMap(clickedDetailKey, mp); }catch(e){}

      const before = location.href;
      try{ if(typeof before==="string" && before.includes("/vine/vine-items")) window.__vh_lastListUrl = before; }catch(e){}
      push("OK","詳細クリック",{url, key:firstKey});
      try{ chrome.runtime.sendMessage({type:"VH_BG_PLAY_SOUND", kind:"detail"}); }catch(e){}
      try{
        // submit if possible
        const form = detail.closest("form");
        if(form && typeof form.requestSubmit==="function"){
          try{ form.requestSubmit(detail); }catch(e){ clickElem(detail); }
        }else{
          clickElem(detail);
          try{ form && form.submit && form.submit(); }catch(e){}
        }

        // Mark this ASIN as globally excluded *only after* we actually clicked "詳細はこちら".
        // (User definition: excluded means we already clicked detail for that ASIN at least once.)
        try{
          const asinOnce = String(firstKey||"").split("@")[0];
          if(asinOnce){
            let tm2=false; try{ tm2 = (await chrome.storage.local.get(["testMode"])).testMode===true; }catch(e){}
            // do not add to excluded list during one-shot test pick runs
            if(!(tm2 && (cfg.testPickOnce===true || __vh_testPickActive2===true))){
              await __vh_addExcluded(asinOnce);
            }else{
              push("DEBUG","テストピック: ASIN除外登録をスキップ",{asin:asinOnce, url:before});
            }
          }
        }catch(e){}

        // wait for request button up to 6s
        push("DEBUG","リクエスト待機開始",{url: before});
        let req=null;
        for(let i=0;i<30;i++){
          if(!vhIsRunning()){ push("INFO","停止検出: リク待機中断",{url: before}); return; }

          if(location.href !== before){
            push("INFO","URL変化",{from: before, to: location.href});
          }
          req = findRequestBtn();
          if(req){
            // Request button: wait/click (modal may render late). If error, reload and restart scanning.
// NOTE: price gating is done on checkout page only.
{
  const deadlineReq = Date.now() + 8000;
  let lastReqWait = 0;
  while(Date.now() < deadlineReq){
    if(detectModalError()){
      push("WARN","モーダルエラー検出: 更新して再スキャン", {url: location.href});
      setTimeout(()=>{ try{ location.reload(); }catch(e){} }, 400);
      return;
    }
    req = findRequestBtn();
    if(req){
      const clickable = req.closest("[data-action='vvp-request-product']") || req.closest("span.a-button") || req;
      inFlight = true;
      try{
        const granted = await acquireActionLock("request");
        if(!granted){
          push("DEBUG","優先ロック中: リクエストは待機",{url: location.href});
          return;
        }
        // 詳細→リクエスト クリックの最小待機（1〜3秒）。表示されていれば待機後即クリック。
        const minWaitMs = 1000 + Math.floor(Math.random()*2001);
        push("INFO","リククリック待機", {minWaitMs, url: location.href});
        setTimeout(()=>{ try{ clickElem(clickable); }catch(e){} }, minWaitMs);
        push("OK","リクエストクリック実行",{url: location.href});
      playSound("request");
      }finally{
        setTimeout(releaseActionLock, 2000);
        setTimeout(()=>{ inFlight=false; }, 1500);
      }
      return;
    }
    const now2 = Date.now();
    if(now2 - lastReqWait > 1200){
      lastReqWait = now2;
      push("DEBUG","リクエストボタン待ち", {url: location.href});
    }
    await sleep(250);
  }
  push("WARN","リクエストボタン待機タイムアウト: 更新して再スキャン", {url: location.href});
  setTimeout(()=>{ try{ location.reload(); }catch(e){} }, 400);
  return;
}

push("OK","リクエスト検出" ,{step:i, url: location.href});
            break;
          }
          await sleep(200);
        }

              if(req){
const granted = await acquireActionLock("request");
if(!granted){
  push("DEBUG","優先ロック中: リクエストは待機",{url: location.href});
  return;
}
try{ clickElem(req); }finally{ setTimeout(releaseActionLock, 2000); }
push("OK","リクエストクリック実行",{url: location.href});
      playSound("request");
          try{
            const listKey2 = normalizeListUrl(before);
            if(firstKey && firstKey.includes("@")){
              const asin2 = firstKey.split("@")[0];
              const processed2 = getSet(processedKey);
              processed2.add(asin2 + "@" + listKey2);
              saveSet(processedKey, processed2);
              push("INFO","処理済みに登録", {asin: asin2, listKey: listKey2});
              try{ const mp2 = getMap(clickedDetailKey); mp2.delete(firstKey); saveMap(clickedDetailKey, mp2); }catch(e){}
            }
          }catch(e){}
        }else{
          push("WARN","リクエスト未検出(最終)",{url: location.href});
          try{ const mp = getMap(clickedDetailKey); mp.delete(firstKey); saveMap(clickedDetailKey, mp); }catch(e){}
        }
      }catch(e){
        push("ERROR","詳細→リクエスト処理失敗",{err:String(e&&e.message||e), url: location.href});
      }finally{
        setTimeout(releaseActionLock, 2000);
        setTimeout(()=>{ inFlight=false; }, 1500);
      }
    lastRun = run;
    }catch(e){
      push("ERROR","tick例外",{err:String(e&&e.message||e), href: location.href});
      inFlight = false;
    }
  }

  try{ sessionStorage.removeItem(clickedDetailKey); }catch(e){}
  push("INFO","起動: 待機状態クリア",{href: location.href});
  push("INFO","standalone controller started",{href: location.href});
  tick();
  setInterval(tick, 2000);
})();


} // end of injection-guard else



// ===== VH NG SYSTEM TOGGLE =====
function vhNgProcess(){
 chrome.storage.local.get(["ngWords","ngCollapseEnabled"],d=>{
  const ng=(Array.isArray(d.ngWords)?d.ngWords:[]).map(s=>String(s).toLowerCase());
  const collapse=!!d.ngCollapseEnabled;
  if(!ng.length) return;
  document.querySelectorAll(".vvp-item-tile").forEach(t=>{
    const title=(t.innerText||"").toLowerCase();
    const hit=ng.find(w=>title.includes(w));
    if(hit){
      t.style.outline="3px solid red";
      t.style.background="rgba(255,0,0,0.08)";
      if(collapse){
        t.style.maxHeight="20px";
        t.style.overflow="hidden";
        t.style.opacity="0.35";
      }else{
        t.style.maxHeight="";
        t.style.overflow="";
        t.style.opacity="";
      }
    }
  });
 });
}
setInterval(vhNgProcess,2000);
const vhNgObserver=new MutationObserver(vhNgProcess);
try{vhNgObserver.observe(document.body,{childList:true,subtree:true});}catch(e){}
// ===== END NG SYSTEM =====



// potluck sound notification
if(!window.__vh_potluck_sound){
window.__vh_potluck_sound=true;
const seen=new Set();

async function vhPlayPotluck(){
 try{
  const d=await chrome.storage.local.get(["potluckSound"]);
  if(d.potluckSound){
    new Audio(d.potluckSound).play();
  }
 }catch(e){}
}

function vhCheckPotluck(){
 const tiles=document.querySelectorAll(".vvp-item-tile");
 tiles.forEach(t=>{
  const asin=t.getAttribute("data-asin");
  if(!asin) return;
  if(!seen.has(asin)){
    if(seen.size>0) vhPlayPotluck();
    seen.add(asin);
  }
 });
}

setInterval(vhCheckPotluck,1200);
}
