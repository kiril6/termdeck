// TermDeck frontend: the agent overview: who-needs-me queue, approvals, allow-rules.
// One of the classic scripts in public/js/, loaded in order by index.html and sharing one global scope.
"use strict";

/* ════════════════════════════════════════════════
   AGENT OVERVIEW (who-needs-me queue)
   ════════════════════════════════════════════════ */
function getAgentQueue(){
  const list=[];
  sessions.forEach((s)=>{
    const proj=projects.get(s.project);
    const pName=proj?.name||s.project||"project";
    s.tabs.forEach((tab)=>{
      if((!tab.agent&&!scriptAsking(tab))||tab.exited||tab.closedByUser) return;   // a plain shell is listed only while its script asks something (#224)
      let state="working", rank=3;
      if(tab.approval){ state="approval"; rank=1; }
      else if(tab.waiting){ state="waiting"; rank=2; }
      list.push({s,tab,pName,state,rank});
    });
  });
  list.sort((a,b)=>{
    if(a.rank!==b.rank) return a.rank-b.rank;
    const pa=a.pName.localeCompare(b.pName); if(pa!==0) return pa;
    const sa=(a.s.name||"").localeCompare(b.s.name||""); if(sa!==0) return sa;
    return tabName(a.tab).localeCompare(tabName(b.tab));
  });
  return list;
}

// #280: a question from the agent, answered from the queue. The half-made answer lives on tab.ask.ui so a re-render keeps it.
// Every string is the agent's own text: textContent only. One question at a time (Back / Next); keys 1-9 pick an option.
function questionCard(tab){
  const a=tab.ask, qs=a.ask.questions, ui=a.ui||(a.ui={n:0,sel:qs.map(()=>new Set()),text:qs.map(()=>"")});
  const q=qs[ui.n], sel=ui.sel[ui.n], box=el("div","agent-q"); box.tabIndex=0; box.dataset.q=a.reqId+":"+ui.n;
  box.addEventListener("click",(e)=>e.stopPropagation());   // a click on the card's text is not a click on the row (#306)
  const hd=el("div","agent-q-head"); hd.textContent=(qs.length>1?(ui.n+1)+" / "+qs.length+" \u00b7 ":"")+(q.header?q.header+" \u00b7 ":"")+(q.multiSelect?"pick any":"pick one");
  const qt=el("div","agent-q-text"); qt.textContent=q.question;
  const opts=el("div","agent-q-opts"), btns=[];
  const answered=()=>sel.size+(ui.text[ui.n].trim()?1:0)>0;
  const next=el("button","agent-btn allow"); next.type="button"; next.textContent=ui.n<qs.length-1?"Next":"Send answer";
  const other=el("input","agent-q-other"); other.type="text"; other.maxLength=500; other.placeholder="Other\u2026"; other.value=ui.text[ui.n]; other.setAttribute("aria-label","Other answer");
  const sync=()=>{btns.forEach((b,i)=>b.setAttribute("aria-pressed",sel.has(i))); next.disabled=!answered();};
  const toggle=(i)=>{
    if(sel.has(i)) sel.delete(i);
    else{ if(!q.multiSelect){sel.clear(); ui.text[ui.n]=other.value="";} sel.add(i); }   // single choice: an option and a typed answer exclude each other
    sync();
  };
  q.options.forEach((o,i)=>{
    const b=el("button","agent-btn agent-opt"); b.type="button"; b.title=o.description||"";
    const k=el("kbd"); k.textContent=String(i+1); const l=el("span"); l.textContent=o.label; b.append(k,l);
    b.addEventListener("click",(e)=>{e.stopPropagation(); toggle(i);});
    btns.push(b); opts.append(b);
  });
  other.addEventListener("input",()=>{ui.text[ui.n]=other.value; if(!q.multiSelect&&other.value.trim()) sel.clear(); sync();});
  const go=()=>{
    if(!answered()) return;
    if(ui.n<qs.length-1){ui.n++; updateAgentOverview(); return;}
    const picks=qs.map((_,n)=>({i:[...ui.sel[n]].sort((x,y)=>x-y),text:ui.text[n].trim()}));
    if(tab.conn?.answer) tab.conn.answer(a.reqId,picks);
  };
  next.addEventListener("click",(e)=>{e.stopPropagation(); go();});
  const row=el("div","agent-row-btns");
  if(ui.n>0){const back=el("button","agent-btn"); back.type="button"; back.textContent="Back"; back.addEventListener("click",(e)=>{e.stopPropagation(); ui.n--; updateAgentOverview();}); row.append(back);}
  const deny=el("button","agent-btn deny"); deny.type="button"; deny.textContent="Skip"; deny.title="Decline to answer here (the agent is told no)";
  deny.addEventListener("click",(e)=>{e.stopPropagation(); if(tab.conn?.approve) tab.conn.approve(a.reqId,"deny");});
  row.append(next,deny);
  box.addEventListener("keydown",(e)=>{
    if(e.key==="Enter"&&e.repeat){e.preventDefault(); return;}   // a held Enter must not run through the questions
    if(e.target===other){ if(e.key==="Enter"){e.preventDefault(); go();} return; }
    if(/^[1-9]$/.test(e.key)&&+e.key<=q.options.length){e.preventDefault(); toggle(+e.key-1);}
    else if(e.key==="Enter"&&answered()){e.preventDefault(); go();}
  });
  box.append(hd,qt,opts,other,row); sync();
  return box;
}
// #280: the plan the agent wants approved, read-only in the file viewer (mdToHtml escapes everything first).
function showPlan(text){
  closeModals("file"); fvSeq++;
  fvName.textContent="Plan"; fvPath.textContent=""; fvText=null; fvTable=false; fvRendered=false; fvTog.hidden=true;
  fvBody.className="fv-body md"; fvBody.innerHTML=mdToHtml(text);
  fileOverlay.classList.add("open"); fileOverlay.focus();
}

// #306: the list is rebuilt on every agent event, which would drop focus from a half-typed answer. Put it back into the
// same question of the same request; after Next / Back, onto that request's new card (never onto one of its buttons).
const cardParts=(box)=>[box,...box.querySelectorAll("button,input")];
function holdCardFocus(){
  const a=document.activeElement, box=a?.closest?.(".agent-q");
  if(!box||!agentList.contains(box)) return ()=>{};
  const key=box.dataset.q, i=cardParts(box).indexOf(a), from=a.selectionStart, to=a.selectionEnd;
  return ()=>{
    const cards=[...agentList.querySelectorAll(".agent-q")], req=key.split(":")[0]+":";
    const same=cards.find((b)=>b.dataset.q===key), t=same?cardParts(same)[i]:cards.find((b)=>b.dataset.q.startsWith(req));
    if(!t) return;
    t.focus({preventScroll:true});
    if(t.tagName==="INPUT") t.setSelectionRange(from,to);
  };
}

function renderAgentList(queue){
  if(!agentList) return;
  if(!queue) queue=getAgentQueue();
  const ut=usageSum();
  if(agentPopCount){agentPopCount.textContent=queue.length+" active"+(ut.tokens?" \u00b7 "+fmtTok(ut.tokens)+" tok":""); agentPopCount.title=ut.tokens?ut.tabs+" agent"+(ut.tabs===1?"":"s")+" \u00b7 "+usageTip(ut):"";}
  const refocus=holdCardFocus(), scrolled=agentList.scrollTop;
  agentList.innerHTML="";
  if(!queue.length){
    const emp=el("div","agent-empty");
    const t1=el("span"); t1.textContent="No active agents";
    const t2=el("span","agent-empty-sub"); t2.textContent="Agents you start show up here";
    // The palette's Agents tab is the one place to start an agent (presets, new agent task) — no second menu here.
    const go=el("button","agent-btn agent-start"); go.type="button";
    go.innerHTML=ICON.plus+"<span>Start an agent\u2026</span>";
    const k=el("kbd","agent-start-kbd"); k.textContent=kbd("\u2318","K"); go.append(k);
    go.title="Command palette \u2192 Agents: launch an AI CLI, or start an agent task in its own git worktree";
    go.addEventListener("click",(e)=>{e.stopPropagation(); openPalette(); setPalCat("Agents");});   // openPalette closes this popover
    emp.append(t1,t2,go);
    agentList.append(emp);
    return;
  }
  queue.forEach(({s,tab,pName,state})=>{
    const row=el("div","agent-row "+state+(tabShielded(s,tab)?" shielded":"")); row.dataset.term=s.id+"-"+tab.id;   // mxShieldSync() keeps the class current
    const dot=el("span","agent-row-dot");
    const info=el("div","agent-row-info");
    const path=el("div","agent-row-path");
    path.textContent=pName+" · "+(s.name||"session")+" · "+tabName(tab);
    path.title=path.textContent;
    const st=el("div","agent-row-state");
    st.textContent=state==="approval"?"needs approval":state;
    const extra=evtSummary(tab);
    if(extra){const x=el("span","agent-row-evt"); x.textContent=" · "+extra; st.append(x);}   // textContent only — event data is untrusted
    const lab=tabLabel(tab);
    if(lab){const x=el("span","agent-row-evt"); x.textContent=" \u00b7 "+lab; st.append(x);}
    const subs=subsText(tab);
    if(subs){const x=el("span","agent-row-evt"); x.textContent=" \u00b7 "+subs; x.title=subsTip(tab); st.append(x);}
    const ue=usage.tabs[s.id+"-"+tab.id];
    if(ue){const u=usageOf(ue), x=el("span","agent-row-evt"); x.textContent=" \u00b7 "+fmtTok(u.tokens)+" tok"; x.title=usageTip(u); st.append(x);}
    info.append(path,st);
    if(tab.loop){const l=el("div","agent-row-loop"), x=el("span"); x.textContent=loopText(tab.loop); l.append(loopBadge(s,tab),x); info.append(l);}
    if(state==="approval"&&tab.ask){   // exact request + one-click answer; textContent only — the command is untrusted
      if(tab.asks.length>1){   // #286: several requests wait for this terminal: step through them, each answered on its own
        const nav=el("div","agent-ask-nav"), n=tab.asks.length;
        const step=(d)=>(e)=>{e.stopPropagation(); tab.askIdx=(tab.askIdx+d+n)%n; syncAsk(tab); updateAgentOverview();};
        const pv=el("button","agent-btn"), nx=el("button","agent-btn"), lb=el("span");
        pv.type=nx.type="button"; pv.textContent="\u2039"; nx.textContent="\u203a"; pv.title="Previous request"; nx.title="Next request";
        lb.textContent=(tab.askIdx+1)+" of "+n+" waiting";
        pv.addEventListener("click",step(-1)); nx.addEventListener("click",step(1));
        nav.append(pv,lb,nx); info.append(nav);
      }
      const hid=el("div","agent-shield-note"); hid.textContent="Hidden by the privacy shield"; info.append(hid);   // CSS shows it only while shielded
      const q=el("div","agent-row-ask"+(tab.ask.script?" full":"")); q.textContent=tab.ask.text; q.title=tab.ask.text;
      const kind=tab.ask.ask?.kind, bt=el("div","agent-row-btns");
      const decide=(d)=>{const a=tab.ask; if(!a||!tab.conn?.approve)return; tab.conn.approve(a.reqId,d);};
      if(kind==="question"){   // #280: the agent asked something: answer it here (a plain Approve would give it no answer)
        info.append(questionCard(tab));   // the card shows the question itself
      }else{
        const btns=kind==="plan"?[["","Review plan"],["allow","Approve"],["deny","Keep planning"]]:[["allow","Approve"],["deny","Deny"]];
        for(const [d,label] of btns){
          const b=el("button","agent-btn "+d+(d?"":" agent-reveals")); b.textContent=label; b.type="button";
          b.addEventListener("click",(e)=>{e.stopPropagation(); if(d) decide(d); else showPlan(tab.ask.ask.plan);});
          bt.append(b);
        }
      }
      if(tab.ask.canRule){
        const al=el("button","agent-btn agent-reveals"); al.textContent="Always allow\u2026"; al.type="button"; al.title="Create an opt-in rule for this command in this repo";
        al.addEventListener("click",(e)=>{e.stopPropagation(); alwaysAllow(tab);});
        bt.append(al);
      }
      if(kind!=="question") info.append(q);
      if(tab.ask.risk){const rk=el("div","agent-risk"); rk.textContent="\u26a0 "+tab.ask.risk+" \u2014 always needs your click"; info.append(rk);}
      if(kind!=="question") info.append(bt);
    }
    const ov=overlapByProject.get(s.project);
    if(ov){const w=el("div","agent-row-warn"); w.textContent="\u26a0 "+overlapText(ov); w.title=w.textContent; info.append(w);}   // textContent: file names are untrusted
    row.append(dot,info);
    row.addEventListener("click",()=>{
      revealTab(s,tab);
      if(agentPop) agentPop.classList.remove("open");
    });
    agentList.append(row);
  });
  agentList.scrollTop=scrolled;
  refocus();
}

function updateAgentOverview(){
  if(!agentBadge) return;
  const queue=getAgentQueue();
  const hasAppr=queue.some((x)=>x.state==="approval");
  const hasWait=queue.some((x)=>x.state==="waiting");
  // working = live agent tab that's neither waiting nor blocked, or a shell streaming output for a command (tab.busy)
  const workingTabs=new Set(queue.filter((x)=>x.state==="working").map((x)=>x.tab));
  const isWorking=(t)=>workingTabs.has(t)||(!t.agent&&!t.exited&&!!t.busy);   // a boolean: toggle(name, undefined) flips the class
  sessions.forEach((sess)=>{
    sess.tabs.forEach((t)=>t.wt.classList.toggle("working",isWorking(t)));
    sess.chip.classList.toggle("working",sess.tabs.some(isWorking));
  });
  matrixSync(queue);   // focus veils + background rain speed

  agentBadge.className="agent-badge"+(hasAppr?" approval":(hasWait?" waiting":(queue.length?" working":"")));

  if(agentBtn){
    const apprCount=queue.filter((x)=>x.state==="approval").length;
    const waitCount=queue.filter((x)=>x.state==="waiting").length;
    let tip="Sessions \u2014 "+queue.length+" active agent"+(queue.length===1?"":"s");
    if(hasAppr) tip="Sessions \u2014 "+apprCount+" need"+(apprCount===1?"s":"")+" approval";
    else if(hasWait) tip="Sessions \u2014 "+waitCount+" waiting";
    else if(!queue.length) tip="Sessions \u2014 no active agents";
    agentBtn.title=tip;
  }

  if(agentPop&&agentPop.classList.contains("open")){
    renderAgentList(queue);
  }
}

// Recent approval decisions (server-side audit, #44): when, which terminal, what, and who decided.
const agentAudit=document.getElementById("agent-audit");
async function loadAudit(){
  if(!LIVE||!agentAudit)return;
  let rows; try{rows=await (await fetch("/api/approvals")).json();}catch{return;}
  agentAudit.innerHTML=""; agentAudit.hidden=!rows.length; if(!rows.length)return;
  const h=el("div"); h.textContent="Recent approvals"; agentAudit.append(h);
  const src={click:"you",terminal:"in terminal",timeout:"timed out",superseded:"replaced",rule:"rule",ask:"asked by a script"};
  rows.slice(0,8).forEach((a)=>{
    const sess=sessions.get(String(a.id).split("-")[0]);
    const r=el("div","agent-audit-row"); r.dataset.term=a.id;
    const tab=sess?.tabs.find((t)=>sess.id+"-"+t.id===a.id); if(tab&&tabShielded(sess,tab)) r.classList.add("shielded");
    const d=el("b"); d.textContent=a.source==="rule"?"Auto-allowed":a.decision==="allow"?"Approved":a.decision==="deny"?"Denied":"Not decided";
    r.append(new Date(a.ts).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"})+" · ",d,
      document.createTextNode(" · "+(sess?.name||a.id)+" · "+[a.tool,a.files?.[0]||a.detail].filter(Boolean).join(" ")+" · "+(src[a.source]||a.source)));
    r.title=r.textContent; agentAudit.append(r);
  });
}
// Opt-in allow-rules (#44 phase 2): created from an approval row, listed here, deletable, pausable.
const agentRules=document.getElementById("agent-rules");
async function loadRules(){
  if(!LIVE||!agentRules)return;
  let st; try{st=await (await fetch("/api/approval-rules")).json();}catch{return;}
  agentRules.innerHTML=""; agentRules.hidden=!st.rules.length; if(!st.rules.length)return;
  const h=el("div"); h.textContent="Auto-allow rules \u00b7 "+(st.enabled?"on":"paused")+" \u00b7 "; 
  const tg=el("button","agent-rule-x"); tg.type="button"; tg.textContent=st.enabled?"pause":"resume";
  tg.addEventListener("click",async()=>{try{await fetch("/api/approval-rules/enabled",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({enabled:!st.enabled})});}catch{} loadRules();});
  h.append(tg); agentRules.append(h);
  st.rules.forEach((r)=>{
    const row=el("div","agent-audit-row");
    row.append(document.createTextNode(r.agent+" \u00b7 "+(r.mode==="exact"?"exactly ":"starts with ")+r.pattern+" \u00b7 in "+r.dir+" "));
    const x=el("button","agent-rule-x"); x.type="button"; x.textContent="\u2715"; x.title="Delete this rule";
    x.addEventListener("click",async()=>{try{await fetch("/api/approval-rules/"+encodeURIComponent(r.id),{method:"DELETE"});}catch{} loadRules();});
    row.append(x); row.title=row.textContent; agentRules.append(row);
  });
}
async function alwaysAllow(tab){
  const a=tab.ask; if(!a)return;
  const w=a.cmd.trim().split(/\s+/), pre=w.length>=2?w.slice(0,2).join(" "):"";
  const v=await inputModal("Always allow this command?",[
    {type:"note",label:"termdeck will then answer on its own, without asking, whenever this agent runs a matching command in the git repo / worktree (or folder) containing:\n"+a.cwd+"\n\nTurned on only by you, right now. Risky commands (deleting, sudo, network, secrets\u2026) are never covered. Every automatic answer is logged and shown as a toast; manage or pause rules under Agents."},
    {key:"mode",label:"Allow",type:"select",options:[{value:"exact",label:"Only exactly: "+a.cmd},...(pre?[{value:"prefix",label:"Starting with: "+pre+" + plain words (no options, no paths outside the project)"}]:[])]},
  ],"Always allow");
  if(!v)return;
  let r; try{r=await fetch("/api/approval-rules",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({reqId:a.reqId,mode:v.mode})});}catch{toast(ICON.bot,"Rule not saved","Server unreachable",4000);return;}
  if(!r.ok){let e={}; try{e=await r.json();}catch{} toast(ICON.bot,"Rule not saved",e.error||"Refused",5000);return;}
  toast(ICON.bot,"Auto-allow rule saved",(v.mode==="exact"?"exactly ":"starts with ")+(v.mode==="exact"?a.cmd:pre),4000);
  if(tab.ask&&tab.ask.reqId===a.reqId&&tab.conn?.approve) tab.conn.approve(a.reqId,"allow");   // and answer this one now
  loadRules();
}
// Sessions → History (#352): what the toasts said, so a missed or snoozed one can still be found.
const noticeList=document.getElementById("notice-list"), histBtn=document.getElementById("agent-to-history"), queueBtn=document.getElementById("agent-to-queue");
function renderNotices(){
  const unread=notices.filter((e)=>!e.read).length;
  histBtn.textContent="History"+(unread?" ("+unread+")":"");
  document.getElementById("notice-read-all").disabled=!unread;
  if(document.getElementById("agent-history").hidden||!agentPop.classList.contains("open"))return;
  const held=noticeList.contains(document.activeElement)&&document.activeElement.dataset.n, scrolled=noticeList.scrollTop;
  noticeList.innerHTML="";
  if(!notices.length){const emp=el("div","agent-empty"); emp.textContent="No notifications yet"; noticeList.append(emp);}
  notices.forEach((e)=>{
    const at=noticeTarget(e);
    const row=el("button","agent-row notice-row"+(e.read?"":" unread")+(at&&tabShielded(at.s,at.tab)?" shielded":"")); row.type="button";
    row.dataset.n=e.n; row.dataset.term=e.sid+"-"+e.tid;   // mxShieldSync() keeps the shield class current
    const info=el("span","agent-row-info"), path=el("span","agent-row-path"), st=el("span","agent-row-state");
    path.textContent=at?noticePath(at.s,at.tab):e.path; path.title=path.textContent;   // textContent only: names are yours, but can hold anything
    st.textContent=(e.read?"":"Unread · ")+e.title+" · "+new Date(e.ts).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"})+(at||!e.sid?"":" · closed");
    st.title=new Date(e.ts).toLocaleString();
    if(e.note){const x=el("span","agent-row-evt"); x.textContent=" · "+e.note; st.append(x);}
    info.append(path,st); row.append(el("span","agent-row-dot"),info);
    if(at||e.kind==="limit") row.addEventListener("click",()=>openNotice(e)); else row.setAttribute("aria-disabled","true");
    noticeList.append(row);
  });
  noticeList.scrollTop=scrolled;
  if(held) noticeList.querySelector('[data-n="'+held+'"]')?.focus({preventScroll:true});
}
function setAgentView(history){
  document.getElementById("agent-queue").hidden=history; document.getElementById("agent-history").hidden=!history;
  [[queueBtn,!history],[histBtn,history]].forEach(([b,on])=>{b.classList.toggle("on",on); b.setAttribute("aria-pressed",String(on));});
  renderNotices();
}
queueBtn.addEventListener("click",()=>setAgentView(false));
histBtn.addEventListener("click",()=>setAgentView(true));
document.getElementById("notice-read-all").addEventListener("click",()=>markNoticesRead(()=>true));
function openAgentPop(history=false){
  closeModals("agent");
  loadAudit(); loadRules();
  const r=agentBtn.getBoundingClientRect();
  agentPop.style.top=(r.bottom+6)+"px";
  agentPop.style.left=Math.max(12,Math.min(window.innerWidth-352,r.right-340))+"px";
  agentPop.classList.add("open");
  renderAgentList(); setAgentView(history);
}
function openTabWS(s,tab){
  const proto=location.protocol==="https:"?"wss":"ws";
  const p=new URLSearchParams({id:s.id+"-"+tab.id, cols:tab.term.cols||80, rows:tab.term.rows||24});
  if(tab.cwd) p.set("cwd",tab.cwd);
  if(tab.shell) p.set("shell",tab.shell);   // server honours it only if it is in its shell allowlist
  const start=tab.agent&&tab.attached?tab.resume:tab.cmd;   // an agent that has started once resumes: its task prompt is never sent twice
  if(start) p.set("cmd",start);   // startup command; backend runs it only on a fresh shell
  if(s.isLog)  p.set("log","1");
  // One socket per tab: silence + close the previous one first, or the server's "taken" for it would mark the live tab dead (#300).
  const old=tab.ws; if(old){old.onopen=old.onmessage=old.onclose=old.onerror=null; try{old.close();}catch{}}
  const ws=tab.ws=new WebSocket(proto+"://"+location.host+"/?"+p.toString());
  tab.exited=false;
  setTabStatus(s,tab,tab.reconnecting?"reconnecting":"pending");

  ws.onopen=()=>{tab.retries=0; tab.reconnecting=false; setTabStatus(s,tab,"live"); refitTab(s,tab); requestAnimationFrame(()=>snapWinHeight(s));};
  ws.onmessage=(ev)=>{
    let m; try{m=JSON.parse(ev.data);}catch{return;}
    if(m.type==="attach"){
      tab.attached=true;
      tab.atShell=undefined; if(!m.resumed) tab.hookEvt=null;   // #233: a new shell, or the server lost track of the agent in an old one
      tab.tmuxAlt=undefined;   // a restarted server may run without tmux; with it, the next poll says
      if(scriptAsking(tab)) setWaiting(s,tab,false);
      tab.asks=[]; setLabels(s,tab,null); setSubs(s,tab,null); syncAsk(tab);   // the server replays the requests still held (#286); ones that ended while we were away must not linger
      if(m.resumed){tab.term.reset(); tab.replay=true; tab.replayAt=Date.now();}   // replayAt: the OSC shield ignores re-sent sequences   // next output chunk is the replayed ring buffer, not live output
      if(m.cwd){tab.cwd=m.cwd; if(s.activeTabId===tab.id) setCwdBadge(s,m.cwd);}
      if(m.shell){tab.shellName=m.shell; if(s.activeTabId===tab.id) s.badgeShell.textContent=m.shell;}
    }else if(m.type==="agent"){
      agentEvent(s,tab,m.event);
    }else if(m.type==="subs"){ setSubs(s,tab,m.list);
    }else if(m.type==="fg"){ setForeground(s,tab,m.shell);
    }else if(m.type==="limits"){ setLimits(m.reading);
    }else if(m.type==="awake"){ drawAwake(m);
    }else if(m.type==="labels"){ setLabels(s,tab,{label:m.label,phase:m.phase});
    }else if(m.type==="notify"){ scriptNotify(s,tab,m);
    }else if(m.type==="ask"){ scriptAsk(s,tab,m.event);
    }else if(m.type==="autoallow"){   // an allow-rule answered on its own — never silent
      toast(ICON.bot,"Auto-allowed by rule","\""+s.name+"\""+(tabShielded(s,tab)?"":": "+[m.tool,m.detail].filter(Boolean).join(" ").slice(0,80)+" (rule: "+m.rule+")"),6000,()=>{revealWindow(s);switchTab(s,tab.id);});
      loadAudit();
    }else if(m.type==="approval"){   // the held request ended (clicked, answered in the terminal, timed out)
      const i=tab.asks?tab.asks.findIndex((x)=>x.reqId===m.reqId):-1;
      if(i>=0){const [a]=tab.asks.splice(i,1); syncAsk(tab); if(a.script&&!tab.asks.length) setWaiting(s,tab,false); if(a.script&&tab.loop?.due) loopTry(s,tab); updateAgentOverview(); loadAudit();}   // a script's question ends without an agent event
    }else if(m.type==="output"){
      const before=watchingTab(s,tab)||tab.attn?null:screenText(tab.term);
      if(tab.replay){tab.muteReplies=true; tab.term.write(m.data,()=>{tab.muteReplies=false;});}   // see TERM_REPLY_RE
      else tab.term.write(m.data);
      // On reattach the server replays the whole ring buffer in one chunk. Scanning all of it
      // would re-match an approval prompt you ALREADY answered and fire a false red. The tail is
      // the current screen, so that's the only part that reflects live state.
      if(!tab.replay) noteCommandOutput(s,tab,m.data);
      const scan=tab.replay?m.data.slice(-REPLAY_SCAN):m.data; tab.replay=false;
      if(!tab.agent) noteShellOutput(s,tab);
      { const plain=scan.replace(ANSI_RE,""); tab.outTail=plain.slice(-120);        // port: latest localhost:PORT in the current screen
        const all=[...plain.matchAll(new RegExp(PORT_RE.source,"g"))];
        if(all.length){const np=+all[all.length-1][1]; if(np<=65535&&np!==tab.port){tab.port=np; if(s.activeTabId===tab.id)updateCmdBadges(s);}} }
      if(tab.agent&&!tab.evt){ armAgentIdle(s,tab); if(APPROVAL_RE.test(scan)) agentApproval(s,tab); }   // heuristics only until hook events take over   // (re)arm idle watch; a tool-approval prompt jumps straight to the louder red state
      // "command finished" heuristic: OSC 133;D (shell integration, reliable if configured),
      // a bell, or the prompt returning \u2014 trailing $ # % > covers bash/zsh/fish/PowerShell. zsh and bash 5.1+
      // end the prompt with escape codes (erase-line \x1b[K, bracketed paste \x1b[?2004h), so strip those first.
      const key=s.id+tab.id;
      const promptBack=m.data.includes("\x1b]133;D")||m.data.replace(OSC_NOTE_RE,"").includes("\x07")||PROMPT_END_RE.test(m.data.replace(TRAIL_ESC_RE,""));
      // The prompt coming back always ends the long-run timer; the 3s cooldown only throttles the notifications.
      // (Gating clearRunning on it left a command run within 3s of the last prompt "running" until the 20s nudge.)
      if(promptBack&&tab.port){tab.port=null; if(s.activeTabId===tab.id)updateCmdBadges(s);}   // command ended → its server is gone
      const dur=promptBack?clearRunning(s,tab):null;   // elapsed ms (null if untracked)
      const done=promptBack&&!doneCooldown.get(key);
      const watching=watchingTab(s,tab);
      if(done){
        doneCooldown.set(key,true); setTimeout(()=>doneCooldown.delete(key),3000);
        if(gameMatches(s,tab)) gameOnTermDone(s.name,dur);
        if(!watching){
          markAttnIfNews(s,tab,m.data,before);
          // Only announce completion of a command we actually saw start (Enter \u2192 markRunning).
          // A bare prompt redraw \u2014 e.g. every shell reflowing when you tile \u2014 is not a "done".
          // A failed command says so instead (#48): the check needs the prompt on screen first.
          if(dur!=null) setTimeout(()=>{if(!tab.closedByUser&&!checkFailed(s,tab)) notifyToast("done",ICON.check,"Done","\""+s.name+"\" finished in "+fmtDur(dur),3000,()=>revealTab(s,tab),{s,tab,note:"finished in "+fmtDur(dur)});},tab.agent?0:FAIL_QUIET_MS);
        }
      }else if(!watching){
        markAttnIfNews(s,tab,m.data,before);
      }
    }else if(m.type==="cwd"){          // live cwd: shell cd'd — backend polled the new dir
      if(m.cwd){tab.cwd=m.cwd; if(s.activeTabId===tab.id) setCwdBadge(s,m.cwd); if(followTerm&&sidebarOpen&&focusedId===s.id) followTree();}
    }else if(m.type==="alt"){          // tmux only: a full-screen program (vim, less) runs inside the shell, polled by the server
      tab.tmuxAlt=!!m.on; if(typeof m.title==="string") agentTitle(s,tab,m.title);
    }else if(m.type==="git"){
      tab.git=m.git; if(s.activeTabId===tab.id) fillGit(s.badgeGit,m.git);
    }else if(m.type==="error"&&m.code==="panel_cap_reached"){
      // Backend terminal cap (TD_MAX_PANELS): retrying can't help until something closes, so park the tab
      // as dead (no auto-reconnect; the window's \u27f3 restarts it) and say why instead of looping forever.
      tab.exited=true; setTabStatus(s,tab,"dead");
      const lim=Number.isFinite(m.limit)?m.limit:"?";
      tab.term.write("\r\n\x1b[31m[terminal limit reached ("+lim+") \u2014 close a window or raise TD_MAX_PANELS, then click \u27f3 to retry]\x1b[0m\r\n");
      if(Date.now()-capToastAt>3000){capToastAt=Date.now(); toast(ICON.warn,"Terminal limit reached","The server allows "+lim+" live terminals. Close one, then click \u27f3 on this window.",6000,()=>revealWindow(s));}
    }else if(m.type==="taken"){
      // The same terminal was opened in another browser / device: the shell lives on there. Don't reconnect on our
      // own (the two would steal it back and forth); the window's ⟳ takes it back.
      tab.exited=true; tab.typed=true; setTabStatus(s,tab,"dead");   // typed: taken back later, nobody here knows what was typed there
      tab.term.write("\r\n\x1b[33m[opened on another device — click ⟳ to use it here]\x1b[0m\r\n");
    }else if(m.type==="exit"){
      tab.exited=true; setTabStatus(s,tab,"dead"); setTabTitle(s,tab,""); setSubs(s,tab,null); tab.openReqs?.clear(); tab.typed=false;
      if(tab.agent) updateAgentOverview();
      tab.term.write("\r\n\x1b[2m[process exited \u2014 click \u27f3 to restart]\x1b[0m\r\n");
      announceExit(s,tab);   // coalesced: a burst (e.g. mass reattach after long away) becomes ONE toast
    }
  };
  ws.onclose=()=>{if(tab.closedByUser||tab.exited)return; checkSignedIn(); scheduleTabRecon(s,tab);};
  ws.onerror=()=>{};
  let sentC=0,sentR=0;   // #312: a refit that kept the same grid sends nothing
  tab.conn={
    send:(d,own)=>{if(ws.readyState!==1)return; if(!own) noteTyped(tab,d); ws.send(JSON.stringify({type:"input",data:d}));},   // own: typed by a loop (#233)
    cwd:()=>{if(ws.readyState===1) ws.send('{"type":"cwd"}');},
    resize:(c,r)=>{if(ws.readyState!==1||(c===sentC&&r===sentR))return; sentC=c; sentR=r; ws.send(JSON.stringify({type:"resize",cols:c,rows:r}));},
    kill:()=>ws.readyState===1&&(ws.send(JSON.stringify({type:"kill"})),true),   // true = sent
    approve:(reqId,decision)=>ws.readyState===1&&ws.send(JSON.stringify({type:"approve",reqId,decision})),
    answer:(reqId,picks)=>ws.readyState===1&&ws.send(JSON.stringify({type:"approve",reqId,decision:"answer",picks})),
    close:()=>ws.close(),
  };
}
// Coalesce "shell exited" toasts: on mass reattach after a long absence every dead PTY fires exit
// near-simultaneously — collapse a burst into a single toast instead of N stacked ones.
let capToastAt=0;   // one "terminal limit" toast per burst, not one per refused tab
const DEAD_DOT='<span class="led dead"></span>';
let exitBatch=[], exitTimer=null;
function announceExit(s,tab){
  exitBatch.push({s,tab}); clearTimeout(exitTimer); exitTimer=setTimeout(flushExit,700);
}
function flushExit(){
  const b=exitBatch; exitBatch=[]; if(!b.length)return;
  const {s,tab}=b[0], jump=()=>{switchTab(s,tab.id);revealWindow(s);};
  if(b.length===1) toast(DEAD_DOT,"Shell exited","\""+s.name+"\" tab "+(s.tabs.indexOf(tab)+1),4000,jump);
  else             toast(DEAD_DOT,"Shells exited",b.length+" shells exited while you were away",5000,jump);
}
// The server answers 401 when this browser's sign-in cookie is missing or stale (cleared cookies, or a remote-mode
// restart): say so once instead of reconnecting silently forever. Reconnects keep going and succeed once signed in.
let signedOutAt=0;
function checkSignedIn(){
  if(Date.now()-signedOutAt<30000) return;
  fetch("/api/version",{cache:"no-store"}).then((r)=>{
    if(r.status!==401||Date.now()-signedOutAt<30000) return;
    signedOutAt=Date.now();
    toast(ICON.warn,"Signed out of termdeck","Run `termdeck open` in a terminal (or open the link termdeck printed at startup), then reload.",0);
  }).catch(()=>{});
}
function scheduleTabRecon(s,tab){
  tab.reconnecting=true; tab.retries++;
  setTabStatus(s,tab,"reconnecting");
  const d=Math.min(5000,500*Math.pow(2,Math.min(tab.retries,4)));
  clearTimeout(tab.reconnectTimer);
  tab.reconnectTimer=setTimeout(()=>{if(sessions.has(s.id)&&s.tabs.includes(tab))openTabWS(s,tab);},d);
}
// Tab wake (sleep/background → refocus) drops the localhost WS but fires no network event.
// On refocus, skip the up-to-5s backoff wait: reset + reconnect every reconnecting tab now.
document.addEventListener("visibilitychange",()=>{
  if(document.hidden||!LIVE)return;
  sessions.forEach((s)=>s.tabs.forEach((tab)=>{
    if(tab.reconnecting&&!tab.closedByUser&&!tab.exited&&tab.ws?.readyState!==0){   // not while a socket is still connecting (#300)
      clearTimeout(tab.reconnectTimer); tab.retries=0; openTabWS(s,tab);
    }
  }));
});
function setTabStatus(s,tab,status){
  tab.status=status;
  if(status==="dead") loopEnd(s,tab,"Loop ended","the terminal closed, or was opened elsewhere");
  tab.wtDot.className="wt-dot "+status;
  // Window/chip LED summarizes ALL tabs (worst wins), not just the active one.
  const rank={dead:3,reconnecting:2,pending:1,live:0};
  const agg=s.tabs.reduce((w,t)=>rank[t.status||"pending"]>rank[w]?(t.status||"pending"):w,"live");
  s.status=agg; s.led.className="win-led "+agg; s.cled.className="cled "+agg;
  s.win.classList.toggle("dead",agg==="dead");
  updateConn();
}

function restartSession(s){
  if(!LIVE)return;
  s.tabs.forEach((tab)=>{
    if(!tab.exited)return;   // ⟳ shows when ANY tab is dead — leave the live ones alone (#300)
    clearTimeout(tab.reconnectTimer); tab.exited=false; tab.retries=0; tab.reconnecting=false;
    tab.term.reset(); openTabWS(s,tab);
  });
  s.win.classList.remove("dead");
  if(s.tabs.some((t)=>t.agent)) updateAgentOverview();
}

// End a tab's shell: over its socket when it is open, else over HTTP — the window was closed while reconnecting, so no
// `kill` could go out and the tmux session (and any agent in it) would live on invisibly (#302). Not for a tab that
// exited or was taken by another device: that shell is gone, or belongs to the other screen now.
function killTabShell(s,tab){
  if(!tab.conn)return;
  if(tab.conn.kill?.()!==true&&LIVE&&!tab.exited)
    fetch("/api/session-kill",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:s.id+"-"+tab.id}),keepalive:true}).catch(()=>{});   // server down: "Kill orphaned tmux sessions" in the palette sweeps it later
  if(tab.conn.close)tab.conn.close();
}
// tmux names a terminal td_<id without punctuation>; same rule as scripts/sessions.js tmuxSessionName.
const tmuxNameOf=(id)=>"td_"+String(id).replace(/[^A-Za-z0-9_]/g,"").slice(0,60);
// Palette: list the server's td_* tmux sessions that no window here owns and nothing is attached to, then kill them on confirm.
async function sweepOrphans(){
  if(!LIVE){toast(ICON.warn,"Needs the real server","tmux sessions only exist when termdeck runs with its backend.",3500);return;}
  let names;
  try{const r=await fetch("/api/orphans",{cache:"no-store"}); if(!r.ok)throw 0; names=(await r.json()).names;}
  catch{toast(ICON.warn,"Couldn't list tmux sessions","The server did not answer.",4000);return;}
  const mine=new Set([...sessions.values()].flatMap((x)=>x.tabs.map((t)=>tmuxNameOf(x.id+"-"+t.id))));
  const orphans=names.filter((n)=>!mine.has(n));
  if(!orphans.length){toast(ICON.check,"No orphaned sessions","Every termdeck tmux session belongs to an open window.",3500);return;}
  if(!(await confirmModal(orphans.length+" tmux session"+(orphans.length>1?"s":"")+" no window here uses ("+orphans.slice(0,5).join(", ")+(orphans.length>5?", …":"")+"). Kill "+(orphans.length>1?"them":"it")+"? Any shell, agent or dev server inside stops. A window open on another browser or device would lose its shell too.","Kill",true)))return;
  try{
    const r=await fetch("/api/orphans/kill",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({names:orphans})});
    const k=(await r.json()).killed||[];
    toast(ICON.check,"Killed "+k.length+" tmux session"+(k.length===1?"":"s"),"",3500);
  }catch{toast(ICON.warn,"Couldn't kill them","The server did not answer.",4000);}
}

function closeSession(s,skipCount){
  if(!skipCount) rememberClosed(s);   // skipCount: a deleted project or a restored layout closes windows in bulk, after asking
  s.closedByUser=true;
  s.tabs.forEach((tab)=>{
    if(findTarget===tab) closeFind();
    tab.closedByUser=true; loopEnd(s,tab); clearTimeout(tab.reconnectTimer); stopAgentIdle(s,tab); clearRunning(s,tab);
    killTabShell(s,tab); tabNoticesRead(s,tab);
    glDetach(tab); try{tab.term.dispose();}catch{}
  });
  s.win.remove(); s.chip.remove(); syncWebgl();
  const gp=s.glue&&sessions.get(s.glue); if(gp)gp.glue=null;
  const pid=s.project;
  sessions.delete(s.id); order=order.filter((x)=>x!==s.id);
  if(focusedId===s.id) focusedId=null;
  if(s.project===activeProject&&![...sessions.values()].some((x)=>x.project===activeProject))hint.style.display="";
  updateConn(); updateDockEdges(); updateProjEdges(); updateProjectAttention(pid); updateAgentOverview(); if(!skipCount){updateProjCounts(); scheduleSave();}
}
