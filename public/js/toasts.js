// TermDeck frontend: toasts, OS notifications, the confirm and text-input modals.
// One of the classic scripts in public/js/, loaded in order by index.html and sharing one global scope.
"use strict";

/* ════════════════════════════════════════════════
   TOASTS
   ════════════════════════════════════════════════ */
const TOAST_ACTION_MIN_MS=10000;   // a toast you can act on stays at least this long
function toast(icon, title, msg, ms=4000, onClick){
  if(onClick&&ms>0) ms=Math.max(ms,TOAST_ACTION_MIN_MS);
  const key=icon+"\n"+title+"\n"+(msg||"");
  // Same matter already on screen → replace it (latest wins, timer resets) instead of stacking.
  [...toastsEl.children].find((x)=>x.dataset.key===key)?.remove();
  const t=el("div","toast"); t.dataset.key=key;
  const ti=el("span","t-icon"); if(/</.test(icon)) ti.innerHTML=icon; else ti.textContent=icon;
  const tb=el(onClick?"button":"div","t-body");
  const tt=el("span","t-title"); tt.textContent=title; tb.append(tt);
  if(msg){const tm=el("span","t-msg"); tm.textContent=msg; tb.append(tm);}
  const tc=el("button","t-close"); tc.type="button"; tc.innerHTML=ICON.x; tc.setAttribute("aria-label","Dismiss "+title);
  t.append(ti,tb,tc);
  toastsEl.append(t);
  const dismiss=()=>{t.classList.add("tout"); setTimeout(()=>t.remove(),200);};
  tc.addEventListener("click",(e)=>{e.stopPropagation();dismiss();});
  if(onClick){
    t.classList.add("clickable"); tb.type="button";
    t.addEventListener("click",()=>{onClick();dismiss();});
  }
  // Auto-hide, but pause the countdown while the pointer is over the toast or it has keyboard focus
  // (so you can read/click the "play a game?" offer); the countdown re-arms once both are gone.
  let timer, hover=false, focus=false;
  const arm=()=>{clearTimeout(timer); if(ms>0&&!hover&&!focus)timer=setTimeout(dismiss,ms);};
  t.addEventListener("mouseenter",()=>{hover=true;arm();});
  t.addEventListener("mouseleave",()=>{hover=false;arm();});
  t.addEventListener("focusin",()=>{focus=true;arm();});
  t.addEventListener("focusout",()=>{focus=false;arm();});
  arm();
  osNotify(icon,title,msg,onClick);
  return t;
}
// Mirror toast to an OS notification — only when the browser window is NOT focused (no point
// double-notifying while the user is looking) and the user granted permission via the browser API.
function osNotify(icon,title,msg,onClick){
  if(!("Notification" in window)||Notification.permission!=="granted"||document.hasFocus())return;
  const ic=/</.test(icon)?"":icon;   // SVG-markup icons render only in-app; keep OS title clean
  try{
    const n=new Notification((ic?ic+" ":"")+title,{body:document.documentElement.classList.contains("td-shield")?"":msg||"",tag:title});   // privacy shield: title only
    if(onClick) n.onclick=()=>{window.focus();onClick();n.close();};
  }catch{}
}
// #313: ask with context, not on the first click: once, when there is first something to be told about. The browser only
// shows its prompt on a gesture, so the toast's click asks; ⌘K → "Enable desktop notifications" asks any time later.
const NOTIFY_ASKED_KEY="td.notifyAsked.v1";
function offerNotify(){
  if(!("Notification" in window)||Notification.permission!=="default")return;
  try{if(localStorage.getItem(NOTIFY_ASKED_KEY))return; localStorage.setItem(NOTIFY_ASKED_KEY,"1");}catch{return;}
  toast(ICON.bell,"Desktop notifications?","Click to also be told when termdeck is in the background",0,enableNotify);
}
async function enableNotify(){
  if(!("Notification" in window)){toast(ICON.warn,"Not supported","This browser has no desktop notifications",3500);return;}
  try{if(Notification.permission==="default") await Notification.requestPermission();}catch{}
  const p=Notification.permission;
  toast(ICON.bell,p==="granted"?"Desktop notifications on":"Desktop notifications off",p==="denied"?"Blocked: allow them in the browser's site settings":"",3500);
}
/* ════════════════════════════════════════════════
   SNOOZE (#284) — pauses what pulls you in: agent toasts, native notifications and the phone webhook.
   The queue, attention dots and LEDs keep working, and an approval request is still held and listed.
   ════════════════════════════════════════════════ */
const SNOOZE_KEY="td.snooze.v1", SNOOZE_FOREVER=Number.MAX_SAFE_INTEGER;   // value = end time in ms; not part of exported settings
let snoozeTimer=0, snoozeTally={};
function snoozeEnd(){try{return +localStorage.getItem(SNOOZE_KEY)||0;}catch{return 0;}}
const snoozed=()=>snoozeEnd()>Date.now();
// kind: "done" | "failed" | "waiting" | "approval" | "running" | "limit" | "note" — counted for the summary shown on resume.
// src: {s,tab,note?} — the terminal it is about (a plan limit: just {path}), for the history (Sessions → History). Recorded while snoozed too.
function notifyToast(kind,icon,title,msg,ms,onClick,src){
  recordNotice(kind,title,src);
  if(snoozed()){snoozeTally[kind]=(snoozeTally[kind]||0)+1; return null;}
  const shown=toast(icon,title,msg,ms,onClick); offerNotify();
  return shown;
}
/* ════════════════════════════════════════════════
   NOTIFICATION HISTORY (#352) — newest first, in memory only: a reload empties it.
   Ids and names, never the window or tab objects: an entry must not keep a closed terminal alive.
   ════════════════════════════════════════════════ */
const NOTICE_MAX=100;
let notices=[], noticeSeq=0;
const noticePath=(s,tab)=>(projects.get(s.project)?.name||"project")+" · "+(s.name||"session")+" · "+tabName(tab);
const watchingTab=(s,tab)=>focusedId===s.id&&s.activeTabId===tab.id&&!s.minimized&&s.project===activeProject&&document.hasFocus();
function recordNotice(kind,title,src){
  const {s,tab,note}=src||{};
  notices.unshift({n:++noticeSeq,kind,title,note:note||"",ts:Date.now(),sid:s?.id,tid:tab?.id,path:s?noticePath(s,tab):src?.path||"",
    read:!!s&&watchingTab(s,tab)});   // "Still working" also fires while you look at the tab
  notices.length=Math.min(notices.length,NOTICE_MAX);
  renderNotices();
}
function noticeTarget(e){   // null once the tab or window is closed
  const s=sessions.get(e.sid), tab=s?.tabs.find((t)=>t.id===e.tid);
  return tab?{s,tab}:null;
}
function markNoticesRead(match){
  const hit=notices.filter((e)=>!e.read&&match(e)); if(!hit.length)return;
  hit.forEach((e)=>{e.read=true;}); renderNotices();
}
const tabNoticesRead=(s,tab)=>markNoticesRead((e)=>e.sid===s.id&&e.tid===tab.id);
// The tab first, then the window: the other way round would "view" the window's current tab and mark its entries read too.
function revealTab(s,tab){switchTab(s,tab.id); revealWindow(s);}
function openNotice(e){
  if(e.kind==="limit"){markNoticesRead((x)=>x===e); openLimits(); return;}   // account alerts have no terminal
  const at=noticeTarget(e); if(!at){renderNotices();return;}
  agentPop.classList.remove("open");
  revealTab(at.s,at.tab);
}
function jumpToUnread(){
  const e=notices.find((x)=>!x.read&&(x.kind==="limit"||noticeTarget(x)));
  if(e) openNotice(e); else toast(ICON.bell,"Nothing unread","No notification is waiting for you",2200);
}
// Back in the browser with the tab already focused: no click follows, so this is the moment it is seen.
window.addEventListener("focus",()=>{const s=sessions.get(focusedId), t=s&&activeTab(s); if(t&&watchingTab(s,t)) tabNoticesRead(s,t);});
function snoozeLabel(end){
  if(end>=SNOOZE_FOREVER)return "On";
  const m=Math.max(1,Math.ceil((end-Date.now())/60000));
  return m>=60?Math.floor(m/60)+"h"+(m%60?" "+m%60+"m":""):m+"m";
}
function snoozeSync(end){   // the webhook is sent by the server: tell it (fails open — no answer = it notifies as today)
  if(LIVE) fetch("/api/snooze",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({until:end})}).catch(()=>{});
}
function snoozeTick(){
  clearTimeout(snoozeTimer);
  const end=snoozeEnd(), btn=document.getElementById("snooze-btn");
  if(end<=Date.now()){
    if(btn)btn.hidden=true;
    if(end){   // it ran out (or was cancelled): clear it, say what was held back
      try{localStorage.removeItem(SNOOZE_KEY);}catch{}
      snoozeSync(0);
      const parts=[["done","finished"],["failed","failed"],["waiting","waiting"],["approval","need approval"],["running","still running"],["limit","plan limit"],["note","other"]].filter(([k])=>snoozeTally[k]).map(([k,w])=>snoozeTally[k]+" "+w);
      snoozeTally={};
      toast(ICON.bell,"Notifications back on",parts.length?"While snoozed: "+parts.join(", "):"Snooze ended",5000);
    }
    return;
  }
  if(btn){btn.hidden=false; btn.querySelector(".sn-left").textContent=snoozeLabel(end); btn.title="Notifications snoozed ("+(end>=SNOOZE_FOREVER?"until you turn them back on":snoozeLabel(end)+" left")+") — click to resume";}
  if(end<SNOOZE_FOREVER) snoozeTimer=setTimeout(snoozeTick,Math.min(end-Date.now(),30000));
}
function snoozeFor(min){   // min: minutes, or 0 = until turned back on
  const end=min?Date.now()+min*60000:SNOOZE_FOREVER;
  try{localStorage.setItem(SNOOZE_KEY,String(end));}catch{toast(ICON.warn,"Can't snooze","This browser won't store it");return;}
  snoozeTally={}; snoozeSync(end); snoozeTick();
  toast(ICON.bellOff,"Notifications snoozed",min?"for "+(min>=60?min/60+" h":min+" min"):"until you turn them back on",3000);
}
function snoozeResume(){
  if(!snoozed()){toast(ICON.bell,"Notifications are on","Nothing is snoozed",2200);return;}
  try{localStorage.setItem(SNOOZE_KEY,"1");}catch{}   // already in the past: snoozeTick() ends it and shows the summary
  snoozeTick();
}
document.getElementById("snooze-btn").addEventListener("click",snoozeResume);
snoozeTick(); if(snoozed()) snoozeSync(snoozeEnd());   // after a reload: keep the server (webhook) in step
// Escape belongs to the top prompt, even when focus has slipped out of it. Capture before
// a terminal behind the prompt can take Enter, or a parent dialog can see the same Escape.
function promptKeys(o,cancel,submit){
  const guard=(e)=>{
    if((e.key!=="Escape"&&e.key!=="Enter")||topModal()!==o) return;
    if(e.key==="Escape"){e.stopPropagation(); cancel();}
    else if(!o.contains(e.target)){e.preventDefault(); e.stopPropagation();}
  };
  document.addEventListener("keydown",guard,true);
  o.addEventListener("keydown",(e)=>{
    if(e.key!=="Enter"||e.isComposing||e.target.tagName==="BUTTON"||(e.shiftKey&&e.target.tagName==="TEXTAREA")) return;
    e.preventDefault(); submit();   // focused buttons handle Enter themselves (including Cancel)
  });
  return ()=>document.removeEventListener("keydown",guard,true);
}
// In-app confirm modal (themed, promise-based) — for app-controlled destructive actions.
// The browser-close path (beforeunload) can't use this; the browser forbids custom UI there.
function confirmModal(msg, okLabel="Confirm", danger=false){
  return new Promise((resolve)=>{
    const o=el("div"); o.style.cssText="position:fixed;inset:0;z-index:9998;display:flex;align-items:center;justify-content:center;background:rgba(4,7,11,.6);backdrop-filter:blur(3px);padding:24px";
    const card=el("div"); card.style.cssText="max-width:400px;width:100%;background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:22px 22px 18px;color:var(--text);font:14px/1.5 system-ui,sans-serif;box-shadow:0 18px 50px rgba(0,0,0,.5)";
    const body=el("div"); body.textContent=msg; body.style.cssText="margin-bottom:18px";
    const row=el("div"); row.style.cssText="display:flex;gap:10px;justify-content:flex-end";
    const cancel=el("button","cm-btn cm-cancel"); cancel.textContent="Cancel";
    const ok=el("button","cm-btn cm-ok"+(danger?" danger":"")); ok.textContent=okLabel;
    if(!danger) ok.style.background="var(--accent)";   // danger fill comes from .cm-ok.danger CSS; accent set inline
    ok.style.color=danger?"#fff":"";   // white on the red danger button; accent button keeps its dark CSS text
    const done=(v)=>{unbind();o.remove();resolve(v);};
    const unbind=promptKeys(o,()=>done(false),()=>done(true));
    cancel.addEventListener("click",()=>done(false));
    ok.addEventListener("click",()=>done(true));
    o.addEventListener("mousedown",(e)=>{if(e.target===o)done(false);});
    row.append(cancel,ok); card.append(body,row); o.append(card); asDialog(o,msg); document.body.append(o);
    ok.focus();
  });
}
// Small in-app text-input modal. fields:[{key,label,placeholder,value,suggest}] → resolves values obj, or null on cancel.
// type "textarea": Enter still submits, Shift+Enter starts a new line. suggest: strings offered as a dropdown under a text field (still free to type). check(values): async, returns an error
// message to show in the dialog (which stays open with what was typed) or nothing to close and resolve.
function inputModal(title, fields, okLabel="Save", check=null){
  return new Promise((resolve)=>{
    const o=el("div"); o.style.cssText="position:fixed;inset:0;z-index:9998;display:flex;align-items:center;justify-content:center;background:rgba(4,7,11,.6);backdrop-filter:blur(3px);padding:24px";
    const card=el("div"); card.style.cssText="max-width:440px;width:100%;background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:20px 22px 18px;color:var(--text);font:14px/1.5 system-ui,sans-serif;box-shadow:0 18px 50px rgba(0,0,0,.5)";
    const h=el("div"); h.textContent=title; h.style.cssText="font-weight:600;margin-bottom:14px";
    const inputs={};
    card.append(h);
    fields.forEach((f)=>{
      if(f.type==="note"){const n=el("div"); n.textContent=f.label; n.style.cssText="color:var(--muted);font-size:12px;margin:8px 0 2px;white-space:pre-wrap"; card.append(n); return;}
      const lab=el("label"); lab.textContent=f.label; lab.style.cssText="display:block;color:var(--muted);font-size:12px;margin:10px 0 4px";
      const inp=el(f.type==="select"||f.type==="textarea"?f.type:"input");
      if(f.type==="select"){(f.options||[]).forEach((o)=>{const op=el("option");op.value=o.value;op.textContent=o.label;inp.append(op);}); if(f.value) inp.value=f.value;}
      else{if(f.type==="textarea") inp.rows=4; else inp.type="text"; inp.spellcheck=false; inp.placeholder=f.placeholder||""; inp.value=f.value||"";
        if(f.suggest?.length){const dl=el("datalist"); dl.id=newId("dl"); f.suggest.forEach((v)=>{const op=el("option");op.value=v;dl.append(op);}); inp.setAttribute("list",dl.id); card.append(dl);}}
      if(f.complete){const dl=el("datalist");dl.id=newId("dl");inp.setAttribute("list",dl.id);card.append(dl);let seq=0;
        inp.addEventListener("input",async()=>{const current=++seq;let values=[];try{values=await f.complete(inp.value);}catch{}if(current!==seq)return;
          dl.replaceChildren(...values.map((v)=>{const op=el("option");op.value=v;return op;}));});}
      inp.style.cssText="width:100%;background:var(--bg);border:1px solid var(--line);border-radius:6px;color:var(--text);font:13px ui-monospace,monospace;padding:8px 10px;outline:none";
      lab.htmlFor=inp.id=newId("in"); inputs[f.key]=inp; card.append(lab,inp);
    });
    const row=el("div"); row.style.cssText="display:flex;gap:10px;justify-content:flex-end;margin-top:18px";
    const cancel=el("button","cm-btn cm-cancel"); cancel.textContent="Cancel";
    const ok=el("button","cm-btn cm-ok"); ok.textContent=okLabel; ok.style.background="var(--accent)";
    let busy=false;   // a check in flight may already have acted (created something): no cancelling under it
    const close=(v)=>{if(busy)return; unbind();o.remove();resolve(v);};
    const err=el("div"); err.setAttribute("role","alert"); err.style.cssText="color:var(--dead);font-size:12px;margin-top:10px;white-space:pre-wrap"; err.hidden=true;
    const submit=async()=>{
      if(busy)return;
      const out={};for(const k in inputs)out[k]=inputs[k].value.trim();
      if(check){
        // Native disabled drops keyboard focus. The busy guard above already blocks repeat submissions.
        busy=true; ok.setAttribute("aria-disabled","true"); err.hidden=true;
        let msg; try{msg=await check(out);}catch(e){msg=e.message;}
        busy=false; ok.removeAttribute("aria-disabled");
        if(msg){err.textContent=msg; err.hidden=false; return;}
      }
      close(out);
    };
    const unbind=promptKeys(o,()=>close(null),submit);
    cancel.addEventListener("click",()=>close(null));
    ok.addEventListener("click",submit);
    o.addEventListener("mousedown",(e)=>{if(e.target===o)close(null);});
    row.append(cancel,ok); card.append(err,row); o.append(card); asDialog(o,title); document.body.append(o);
    const ins=Object.values(inputs); (ins.find((i)=>!i.value)||ins[0]||ok).focus();   // first empty field: a pre-filled one needs no typing
  });
}

// Paste via xterm so bracketed-paste mode wraps it (shells at a prompt won't auto-run newlines),
// and it routes through onData → conn.send + broadcast + running-timer like real input. A multi-line
// paste (interior newline = more than one command) asks first — belt-and-suspenders for shells/TUIs
// that don't enable bracketed paste.
async function safePaste(s,tab,text){
  if(!tab.term)return;
  if(/\n[\s\S]*\S/.test(text.replace(/\n+$/,""))){   // newline followed by more content → multiple commands
    const n=text.split("\n").filter((l)=>l.trim()).length;
    const ok=await inputModal("Paste "+n+" lines into “"+s.name+"”? Multi-line paste can run commands immediately.",[],"Paste");
    if(!ok)return;
  }
  try{tab.term.paste(text);}catch{if(tab.conn?.send)tab.conn.send(text);}
}
