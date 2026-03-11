const slots=document.getElementById("slots");
function cls(s){
  if(s==="監") return "g";
  if(s==="成") return "r";
  if(s==="警") return "y";
  return "b";
}
function defaultLabel(i){
  if(i===0) return "おすすめ";
  if(i===1) return "すべて";
  return `追加${i-1}`;
}
let enabledSlots=[true,true,true,true,true];
function draw(tabsObj){
  slots.innerHTML="";
  const arr=Object.values(tabsObj||{}).sort((a,b)=>a.slot-b.slot);
  for(let i=0;i<5;i++){
    const t=arr.find(x=>x.slot===i);
    const div=document.createElement("div");
        div.className="t "+(t?cls(t.state):(enabledSlots[i]===false?"y":""));
    const label = t && t.label ? t.label : defaultLabel(i);
    const line1 = label;
        const isOff = (enabledSlots[i]===false);
    const s = isOff ? "OFF" : (t?t.state:"-");
    const d = isOff ? "停止" : (t&&t.detail?t.detail:"");
    const line2 = `${s} ${d}`.trim();
    div.innerHTML = `<div style="font-size:12px;line-height:14px">${line1}</div><div style="font-size:12px;line-height:14px">${line2}</div>`;
    slots.appendChild(div);
  }
}
chrome.storage.local.get(["_tabsState","enabledSlots"], d=>{ enabledSlots = Array.isArray(d.enabledSlots)&&d.enabledSlots.length>=5 ? d.enabledSlots.slice(0,5).map(v=>v!==false) : [true,true,true,true,true]; draw(d._tabsState||{}); });
chrome.runtime.onMessage.addListener(msg=>{ if(msg.type==="tabsUpdate") draw(msg.tabs||{}); });
document.getElementById("close").onclick=()=>{ chrome.runtime.sendMessage({type:"closeStatus"}); window.close(); };

chrome.storage.onChanged.addListener(ch=>{ if(ch.enabledSlots){ enabledSlots=(ch.enabledSlots.newValue||[]).slice(0,5).map(v=>v!==false); chrome.storage.local.get(["_tabsState"], d=>draw(d._tabsState||{})); } });
