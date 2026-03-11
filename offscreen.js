let ctx = null;

function ensureCtx(){
  if(!ctx){
    ctx = new (self.AudioContext || self.webkitAudioContext)();
  }
  if(ctx.state === "suspended"){
    ctx.resume().catch(()=>{});
  }
}

let lastAudio = null;
function playAudio(src){
  try{
    if(lastAudio){ try{ lastAudio.pause(); }catch(e){} lastAudio = null; }
    const a = new Audio();
    a.src = src;
    a.volume = 1.0;
    a.currentTime = 0;
    lastAudio = a;
    const p = a.play();
    if(p && typeof p.catch==="function") p.catch(()=>{});
  }catch(e){}
}

function beep({freq=880, dur=0.08, gap=0.04, count=1}){
  ensureCtx();
  const t0 = ctx.currentTime + 0.01;
  for(let i=0;i<count;i++){
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = "sine";
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t0 + i*(dur+gap));
    g.gain.exponentialRampToValueAtTime(0.15, t0 + i*(dur+gap) + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + i*(dur+gap) + dur);
    o.connect(g); g.connect(ctx.destination);
    o.start(t0 + i*(dur+gap));
    o.stop(t0 + i*(dur+gap) + dur + 0.02);
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse)=>{
  try{
    if(msg && msg.type==="VH_PLAY_SOUND"){
      // Custom audio (data URL) if provided
      if(msg.src && typeof msg.src==="string" && msg.src.startsWith("data:audio")){
        playAudio(msg.src);
        sendResponse({ok:true});
        return true;
      }
      if(msg.kind==="request"){
        beep({freq:660, dur:0.06, gap:0.03, count:2});
      }else if(msg.kind==="order"){
        beep({freq:990, dur:0.12, gap:0.05, count:2});
      }else if(msg.kind==="detail"){
        beep({freq:740, dur:0.07, gap:0.03, count:1});
      }else{
        beep({freq:880, dur:0.08, gap:0.04, count:1});
      }
      sendResponse({ok:true});
      return true;
    }
  }catch(e){}
});
