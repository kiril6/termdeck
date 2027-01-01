// TermDeck frontend: keep the computer awake while agents work (#281): the header indicator and the palette switch.
// One of the classic scripts in public/js/, loaded in order by index.html and sharing one global scope.
// The server owns the setting and the inhibitor (scripts/keep-awake.js); this only shows and switches it.
"use strict";

const awakeInd=document.getElementById("awake-ind");
let awakeOn=false, awakeWhy="";   // why: on, but nothing can be held
function drawAwake(a){
  awakeOn=!!a?.enabled;
  const why=(awakeOn&&a.why)||"";
  if(why&&why!==awakeWhy) toast(ICON.warn,"Keep awake is on but not working",why+(a.available?". Switch it off and on to try again":""),7000);
  awakeWhy=why;
  awakeInd.hidden=!a?.holding;
  if(!a?.holding) return;
  const n=a.count;
  awakeInd.title="Keeping the TermDeck computer awake: "+(n?n+" agent"+(n>1?"s":"")+" working":"no agent working, releasing in a few minutes");
  awakeInd.setAttribute("aria-label",awakeInd.title);
  awakeInd.querySelector(".aw-n").textContent=n||"";
}
async function loadAwake(){
  try{const r=await fetch("/api/keep-awake",{cache:"no-store"}); drawAwake(r.ok?await r.json():null);}catch{drawAwake(null);}
}
async function toggleAwake(){
  if(!LIVE){toast(ICON.coffee,"Keep awake","Needs the TermDeck server, so it is not part of the demo",3000); return;}
  try{
    await loadAwake();   // another browser may have switched it
    const r=await fetch("/api/keep-awake",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({enabled:!awakeOn})});
    if(!r.ok) throw new Error();
    const a=await r.json(); drawAwake(a);
    if(!a.enabled) toast(ICON.coffee,"Keep awake is off","The TermDeck computer sleeps as its own settings say",3000);
    else if(!a.why) toast(ICON.coffee,"Keep awake is on","While an agent with hooks works, the TermDeck computer will not sleep from being idle",4500);
  }catch{toast(ICON.warn,"Keep awake","Could not change the setting",3000);}
}
if(LIVE) setInterval(loadAwake,60000);   // a restarted server, or a change with no terminal here to push it
