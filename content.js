// ===== VH HARD FIX BUILD =====
// checkoutフリーズ完全防止 + pendingCheckout安全解除 + confirm失敗fallback

(function(){

function vhIsCheckout(){
const u = location.href;
return u.includes("checkout")
|| u.includes("/buy/")
|| u.includes("/gp/buy/")
|| u.includes("spc");
}

let vhCheckoutWatchStarted=false;

function vhCheckoutWatch(){

if(!vhIsCheckout()) return;

if(vhCheckoutWatchStarted) return;

vhCheckoutWatchStarted=true;

console.log("VH checkout watchdog start");

setTimeout(()=>{

if(vhIsCheckout()){
console.log("VH checkout watchdog BACK");

```
 try{ history.back(); }
 catch(e){
   location.href="https://www.amazon.co.jp/vine/vine-items";
 }
```

}

},7000);

}

setInterval(vhCheckoutWatch,1200);

// pendingCheckout safety breaker
let vhPendingStarted=Date.now();

function vhPendingBreaker(){

const u = location.href;

if(u.includes("/vine/vine-items")){
if(Date.now()-vhPendingStarted > 6000){
console.log("VH pending breaker reload");
location.reload();
}
}

}

setInterval(vhPendingBreaker,2000);

// confirm fail fallback
function vhConfirmFallback(){

if(!vhIsCheckout()) return;

const btn =
document.querySelector("#placeYourOrder1")
|| Array.from(document.querySelectorAll("button,input"))
.find(e=>{
const t=(e.innerText||e.value||"");
return t.includes("注文を確定") || t.includes("Place your order");
});

if(!btn){
console.log("VH confirm button not found → BACK");
setTimeout(()=>{
try{ history.back(); }
catch(e){
location.href="https://www.amazon.co.jp/vine/vine-items";
}
},3000);
}

}

setInterval(vhConfirmFallback,2500);

})();
// ===== END HARD FIX =====
