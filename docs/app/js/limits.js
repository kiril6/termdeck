// TermDeck frontend: plan limits per agent account (#282): the top-bar gauge, the dialog and the one alert per window.
// One of the classic scripts in public/js/, loaded in order by index.html and sharing one global scope.
"use strict";

// Readings come from the CLI itself (scripts/td-limits.js), kept by the server: {agent, account, windows:[{minutes, used, resetsAt}], at}.
// Nothing here is estimated from token counts. The pace only extends the CLI's own number in a straight line.
const LIMIT_HIGH=90, LIMIT_PACE_FROM=50;   // % used. The pace warns only from here on: early in a window a little use looks like a lot
const LIMIT_AGENTS={claude:"Claude Code"};
const limitsBtn=document.getElementById("limits-btn");
let limits=[], limitsBody=null;            // limitsBody: the open dialog's content
const limitName=(min)=>min===10080?"Weekly":min%1440===0?min/1440+"-day":Math.round(min/60)+"-hour";
const limitAgent=(r)=>LIMIT_AGENTS[r.agent]||r.agent;
// level: "high" | "pace" (runs out before the reset at this rate) | "". even: where even use would be now, in %.
function limitState(w,now){
  const len=w.minutes*60000, even=Math.min(100,Math.max(0,(1-(w.resetsAt-now)/len)*100));
  if(w.resetsAt<=now) return {over:true,level:"",even:0,out:0};
  const out=w.used>=100?now:w.used>0&&even>0?now+(100-w.used)/w.used*even/100*len:Infinity;   // when it reaches 100 %
  return {over:false,even,out,level:w.used>=LIMIT_HIGH?"high":w.used>=LIMIT_PACE_FROM&&out<w.resetsAt?"pace":""};
}
const limitWhen=(ts,now)=>new Date(ts).toLocaleString([],{...(ts-now>864e5?{weekday:"short"}:{}),hour:"2-digit",minute:"2-digit"});
function limitIn(ms){const m=Math.max(1,Math.round(ms/60000)), d=Math.floor(m/1440), h=Math.floor(m%1440/60); return d?d+"d "+h+"h":h?h+"h "+m%60+"m":m+"m";}
function limitNote(w,st,now){
  if(st.over) return "Reset, no reading since";
  if(w.used>=100) return "Used up until the reset";
  if(st.out<w.resetsAt&&w.used>=LIMIT_PACE_FROM) return "At this rate it runs out "+limitWhen(st.out,now)+", before the reset";
  return w.used>st.even+5?"Ahead of even use":"Within even use";
}
function setLimits(r){
  const i=limits.findIndex((x)=>x.agent===r.agent&&x.account===r.account);
  if(i<0) limits.push(r); else limits[i]=r;
  limitAlerts(r); drawLimits();
}
async function loadLimits(){
  let list; try{const r=await fetch("/api/limits",{cache:"no-store"}); if(!r.ok)return; list=await r.json();}catch{return;}
  limits=list; limits.forEach(limitAlerts); drawLimits();
}
// One alert per window of each account, remembered over a reload. Reset times can wobble, so "same window" allows 10 minutes.
const LIMIT_ALERTS="td.limitalerts.v1";
function limitAlerts(r){
  const now=Date.now(); let told; try{told=JSON.parse(localStorage.getItem(LIMIT_ALERTS)||"{}")||{};}catch{told={};}
  r.windows.forEach((w)=>{
    const st=limitState(w,now), key=r.agent+" "+r.account+" "+w.minutes;
    if(!st.level||Math.abs((told[key]||0)-w.resetsAt)<600000) return;
    told[key]=w.resetsAt; try{localStorage.setItem(LIMIT_ALERTS,JSON.stringify(told));}catch{}
    const title=limitName(w.minutes)+" limit "+Math.floor(w.used)+"% used";
    notifyToast("limit",ICON.gauge,title,limitAgent(r)+" · "+(w.used>=100?"used up, ":st.out<w.resetsAt?"at this rate gone by "+limitWhen(st.out,now)+", ":"")+"resets "+limitWhen(w.resetsAt,now),12000,openLimits,{path:limitAgent(r)+" · "+r.account});
  });
}
function drawLimits(){
  const now=Date.now(), open=limits.flatMap((r)=>r.windows.map((w)=>({r,w,st:limitState(w,now)}))).filter((x)=>!x.st.over);
  const rank={high:2,pace:1,"":0}, top=open.sort((a,b)=>rank[b.st.level]-rank[a.st.level]||b.w.used-a.w.used)[0];   // the one closest to running out
  limitsBtn.hidden=!top;
  if(top){
    limitsBtn.dataset.level=top.st.level;
    limitsBtn.querySelector(".lim-pct").textContent=Math.floor(top.w.used)+"%";
    limitsBtn.title=limitName(top.w.minutes)+" limit "+Math.floor(top.w.used)+"% used · "+limitAgent(top.r)+" · "+limitNote(top.w,top.st,now);
    limitsBtn.setAttribute("aria-label","Plan limits: "+limitsBtn.title);
  }
  if(limitsBody) fillLimits(now);
}
function fillLimits(now){   // textContent only: the account is a folder name
  const line=(cls,text)=>{const n=el("div",cls); n.textContent=text; return n;};
  limitsBody.replaceChildren();
  if(!limits.length){
    limitsBody.append(line("lim-note","No reading yet. Claude Code (Pro, Max or Ultra plan) reports its limits after its first answer in a termdeck terminal. Turn it on once, then open a new terminal:"));
    const code=el("code","lim-cmd"); code.textContent="termdeck hooks install --agent claude --limits"; limitsBody.append(code);
    return;
  }
  limits.forEach((r)=>{
    const head=el("div","lim-acct"), name=el("b"); name.textContent=limitAgent(r); head.append(name,line("lim-note",r.account)); limitsBody.append(head);
    r.windows.forEach((w)=>{
      const st=limitState(w,now), row=el("div","lim-row"), top=el("div","lim-top"), label=limitName(w.minutes)+" limit";
      top.append(line("",label),line("",st.over?"":Math.floor(w.used)+"% used · resets in "+limitIn(w.resetsAt-now)+" ("+limitWhen(w.resetsAt,now)+")"));
      const bar=el("div","lim-bar"), fill=el("span","lim-fill"), even=el("span","lim-even");
      bar.setAttribute("role","meter"); bar.setAttribute("aria-label",label+", "+limitAgent(r)); bar.setAttribute("aria-valuemin","0"); bar.setAttribute("aria-valuemax","100"); bar.setAttribute("aria-valuenow",String(st.over?0:Math.floor(w.used)));
      fill.style.width=(st.over?0:w.used)+"%"; even.style.left=st.even+"%"; even.title="Even use would be here now"; even.hidden=st.over;
      bar.append(fill,even); row.dataset.level=st.level; row.append(top,bar,line("lim-note",limitNote(w,st,now))); limitsBody.append(row);
    });
    limitsBody.append(line("lim-note","Reported by the CLI "+(now-r.at<60000?"just now":limitIn(now-r.at)+" ago")));
  });
  limitsBody.append(line("lim-note lim-foot","The mark on each bar is where even use would be now. All terminals on one account share its limits. Only Claude Code is read so far."));
}
function openLimits(){
  if(limitsBody) return;
  closeModals("limits");
  const o=el("div","lim-overlay"), card=el("div","lim-card"), head=el("div","lim-head"), h=el("b"), x=el("button","lay-del");
  h.textContent="Plan limits"; x.type="button"; x.innerHTML=ICON.x; x.setAttribute("aria-label","Close");
  const close=()=>{o.remove(); limitsBody=null; document.removeEventListener("keydown",onKey);};
  const onKey=(e)=>{if(e.key==="Escape") close();};
  x.addEventListener("click",close); o.addEventListener("mousedown",(e)=>{if(e.target===o)close();});
  limitsBody=el("div"); fillLimits(Date.now());
  head.append(h,x); card.append(head,limitsBody); o.append(card); asDialog(o,"Plan limits"); document.body.append(o); document.addEventListener("keydown",onKey);
  if(LIVE) loadLimits();   // the age of a reading moves on without a message
}
limitsBtn.addEventListener("click",openLimits);
setInterval(()=>{if(!document.hidden&&limits.length) drawLimits();},60000);   // times and pace move on; a window can reset
