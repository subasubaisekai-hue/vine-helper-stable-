const content = document.getElementById("content");
function esc(s){
  return String(s).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;")
    .replaceAll('"',"&quot;").replaceAll("'","&#39;");
}
function draw(){
  chrome.storage.local.get(["autoPlaceOrder","genres","ngWords","requestedItems"], d=>{
    const hm = !!d.autoPlaceOrder;
    const genres = d.genres || [];
    const ng = d.ngWords || [];
    const req = d.requestedItems || [];
    let html = "";
    html += `<div class="card"><b>注文確定(安全):</b> ${hm ? "ON" : "OFF"}</div>`;
    html += `<div class="card"><b>リク到達:</b> ${req.length} 件 <br><small>リセットは popup の「ログ」タブ</small></div>`;
    html += `<div class="card"><b>ジャンル</b><div><small>編集は popup の「ジャンル」/「高額」タブで</small></div>`;
    genres.forEach(g=>{
      html += `<div style="margin-top:6px"><b>${esc(g.name)}</b> / 金額: ${Number(g.minPrice)||0}円<br>`;
      html += (g.words||[]).map(w=>`<span class="pill">${esc(w)}</span>`).join("") || "<small>（ワードなし）</small>";
      html += `</div>`;
    });
    html += `</div>`;
    html += `<div class="card"><b>NGワード</b><div>`;
    html += ng.length ? ng.map(w=>`<span class="pill">${esc(w)}</span>`).join("") : "<small>（なし）</small>";
    html += `</div></div>`;
    content.innerHTML = html;
  });
}
document.getElementById("close").onclick=()=>{
  chrome.runtime.sendMessage({type:"closeList"});
  window.close();
};
draw();
chrome.storage.onChanged.addListener(ch=>{
  if(ch.highMode || ch.genres || ch.ngWords || ch.requestedItems) draw();
});
