// TermDeck frontend: when is it safe to type into an agent's terminal, and loops: the same prompt again each time the agent
// finishes a turn, up to a set number of runs (#233).
// One of the classic scripts in public/js/, loaded in order by index.html and sharing one global scope.
"use strict";

// ── What the page knows about the input box ─────────────────────────────────
// Only trusted hook events count here (the terminal's own hook, or a signed-in browser): the output heuristics are guesses, and
// Enter on a prompt they missed accepts its highlighted choice.
//   tab.hookEvt   the last trusted event
//   tab.openReqs  who has an unanswered permission request: a sub-agent's id, "" = the main agent. Looking at the tab clears
//                 tab.approval, and the main agent's `stop` replaces the last event, while the prompt is still on screen.
//   tab.typed     there may be unsent text in the terminal
//   tab.atShell   a shell is in the foreground; undefined = the server can't tell
const MOUSE_RE=/^(?:\x1b\[(?:<[\d;]+[Mm]|M[\s\S]{3}|[\d;]+M))+$/;
function noteTyped(tab,d){   // every write to the terminal but the loop's own: keys, paste, snippets, dropped files, Send to agent, Cast
  if(TERM_REPLY_RE.test(d)||d==="\x1b[I"||d==="\x1b[O"||MOUSE_RE.test(d)) return;
  const ask=tab.hookEvt;
  if(ask?.type==="permission_request"&&!ask.answered){   // these keys answer the prompt. Esc, or "No", sends no event: what follows is in the input box again
    ask.answered=(/^(?:AskUserQuestion|ExitPlanMode)$/.test(ask.tool)?/^[\x1b\x03]$/:/^[\x1b\x03\r\d]$/).test(d); return;
  }
  if(d==="\r"&&!tab.typed) return;                       // Enter on an empty input box
  tab.typedEnter=/(?:^|[^\x1b\\])\r$/.test((tab.typedLast||"")+d);   // Alt+Enter and "\" + Enter start a new line
  tab.typedLast=d.slice(-1); tab.typed=true;
}
// Returns true when the loop deals with the event itself, so "Waiting on you" stays quiet.
function hookEvent(s,tab,ev){
  const who=ev.sub||"";
  // A sub-agent's last tool result can arrive after its end, and after the main agent's `stop` (#230): it is not news.
  if(!(ev.agent==="claude"&&who&&ev.type==="tool_end"&&!tab.subs?.some((a)=>a.id===who))) tab.hookEvt=ev;
  if(ev.type==="permission_request") (tab.openReqs||(tab.openReqs=new Set())).add(who); else tab.openReqs?.delete(who);
  // The CLI also sends this for turns it starts itself, while your text is still in the box.
  if(ev.type==="prompt_submit"&&!who&&tab.typedEnter) tab.typed=false;
  return loopEvent(s,tab,ev);
}
// null = safe to send now. The order matters: #235 may override the last three after showing them, so none may hide another reason.
function promptBlock(s,tab){
  if(!LIVE||s.isLog||tab.exited||tab.closedByUser||tab.status!=="live") return "off";
  if(tab.approval||tab.asks?.length||tab.openReqs?.size) return "approval";
  if(tab.atShell===true) return "cli-gone";
  if(tab.atShell===undefined) return "cli-unknown";
  if(!tab.agent||!tab.hookEvt) return "no-hooks";
  if(tab.hookEvt.type!=="stop"||tab.hookEvt.sub||tab.subs?.length) return "busy";
  if(tab.typed) return "typed";
  return null;
}
const BLOCK_TEXT={off:"the terminal is not connected",approval:"the agent needs your answer","cli-gone":"the agent is no longer running",
  "cli-unknown":"can't tell whether the agent is still running","no-hooks":"no hook event from the agent yet",busy:"the agent is working",typed:"you typed in this terminal"};

// ── Loops ───────────────────────────────────────────────────────────────────
// tab.loop = {prompt,max,wait,n,state,why,…}. In memory only: a reload ends it, and nothing starts again by itself.
//   state  running (the agent works on a run) | waiting (why says for what) | paused (why)
//   ready  the last run was taken by the agent (or none was sent): without this a `stop` replayed after a reconnect would send twice
//   due    the wait is over and only promptBlock holds the run back
const LOOP_MAX=50, LOOP_RUNS=5, LOOP_WAIT_MIN=10, LOOP_WAIT_MAX=3600, LOOP_ENTER_MS=150, LOOP_TAKEN_MS=30000;
function loopStop(tab){
  const L=tab.loop; clearTimeout(L.timer); clearTimeout(L.sendT); L.timer=L.sendT=null; L.due=false;
  if(L.boxed){L.boxed=false; tab.typed=true;}   // stopped between the paste and its Enter: the prompt is still in the input box
}
function loopSet(s,tab,state,why){
  Object.assign(tab.loop,{state,why:why||""}); drawLoop(s,tab);
}
function loopEnd(s,tab,title,note){   // no title = you ended it, or something else already says so
  const L=tab.loop; if(!L)return;
  loopStop(tab); tab.loop=null; drawLoop(s,tab);
  if(title) loopSay(s,tab,"done",ICON.check,title,note);
}
function loopPause(s,tab,why,quiet){
  loopStop(tab); loopSet(s,tab,"paused",why);
  if(!quiet) loopSay(s,tab,"waiting",ICON.repeat,"Loop paused",why);
}
function loopSay(s,tab,kind,icon,title,note){
  const idle=agentIdle.get(s.id+tab.id); if(idle) idle.notified=true;   // this toast instead of "Waiting on you"
  if(!tab.exited&&!tab.closedByUser&&!watchingTab(s,tab)) setWaiting(s,tab,true,tab.approval);
  notifyToast(kind,icon,title,"\""+s.name+"\": "+note,6000,()=>revealTab(s,tab),{s,tab,note});
}
function startLoop(s,tab,{prompt,max,wait}){
  tab.loop={prompt,max,wait,n:0,state:"waiting",why:"",ready:true,due:true,used:0};
  loopTry(s,tab);
}
// Your confirmation that the input box is empty and no prompt is open.
function resumeLoop(s,tab){
  const L=tab.loop; if(!L)return;
  loopStop(tab); tab.typed=false; tab.openReqs?.clear();
  L.ready=L.due=true; L.state="waiting";
  loopTry(s,tab);
}
function loopEvent(s,tab,ev){
  const L=tab.loop; if(!L)return false;
  if(L.n&&ev.tokens>0){ L.used+=ev.session===L.sid?Math.max(0,ev.tokens-L.tok):ev.tokens; L.tok=ev.tokens; L.sid=ev.session; drawLoop(s,tab); }
  if(ev.sub) return false;
  if(ev.type==="prompt_submit"){   // ours, yours, or a turn the CLI started itself: the next `stop` starts a new wait
    if(L.state!=="paused"||!L.ready){ loopStop(tab); L.ready=true; if(L.state!=="paused") loopSet(s,tab,L.n?"running":"waiting",L.n?"":BLOCK_TEXT.busy); }
    return false;
  }
  if(ev.type!=="stop"||tab.subs?.length) return false;
  if(!L.ready) return !!L.sendT;      // just sent: this is the turn before it, replayed
  if(L.n>=L.max){ loopEnd(s,tab,"Loop finished",L.n+" of "+L.max+" runs done"); return true; }
  if(L.state==="paused") return false;
  if(L.due) loopTry(s,tab);           // replayed after a reconnect: the wait is over already
  else if(!L.timer){
    L.timer=setTimeout(()=>{L.timer=null; L.due=true; loopTry(s,tab);},L.wait*1000);
    loopSet(s,tab,"waiting","next run at "+new Date(Date.now()+L.wait*1000).toLocaleTimeString());
  }
  return true;                        // held back for a reason you can act on: loopTry says so
}
// The server's word on what is in the foreground. It sends it on change, and always after a `cwd` message.
function setForeground(s,tab,shell){
  tab.atShell=typeof shell==="boolean"?shell:undefined;
  const L=tab.loop; if(!L||L.state==="paused")return;
  if(L.due) loopTry(s,tab,true); else if(tab.atShell) loopPause(s,tab,BLOCK_TEXT["cli-gone"]);
}
// Send the next run if nothing speaks against it. fresh: the foreground was looked up just now; what the last poll said can be
// 1.5 s old, and a prompt typed after the agent exited would run as a shell command.
function loopTry(s,tab,fresh){
  const L=tab.loop, why=promptBlock(s,tab);
  if(why==="cli-gone") return loopPause(s,tab,BLOCK_TEXT[why]);
  if(why==="busy"){ L.due=false; return loopSet(s,tab,L.n?"running":"waiting",L.n?"":BLOCK_TEXT.busy); }
  if(!why&&L.n>=L.max) return loopEnd(s,tab,"Loop finished",L.n+" of "+L.max+" runs sent");
  if(!why&&!fresh){ tab.atShell=undefined; tab.conn.cwd(); return loopSet(s,tab,"waiting","checking the terminal"); }
  if(why){ loopSet(s,tab,"waiting",BLOCK_TEXT[why]); if(why!=="cli-unknown"&&why!=="off") agentWaiting(s,tab); return; }
  const bp=!!tab.term.modes?.bracketedPasteMode;
  if(!bp&&L.prompt.includes("\n")) return loopPause(s,tab,"the agent takes no pasted line breaks, use a prompt of one line");
  L.due=L.ready=false; L.boxed=true; loopSet(s,tab,"running");
  tab.conn.send(bp?"\x1b[200~"+L.prompt+"\x1b[201~":L.prompt,true);
  L.sendT=setTimeout(()=>{            // Enter on its own: inside the paste some CLIs take it for a line break
    if(promptBlock(s,tab)) return loopPause(s,tab,"the prompt is in the input box but was not sent, something changed meanwhile");
    L.boxed=false; tab.conn.send("\r",true);
    if(!L.n++){ const e=tab.hookEvt; L.sid=e.session; L.tok=e.tokens||usage.tabs[s.id+"-"+tab.id]?.t||0; }
    L.sendT=setTimeout(()=>loopPause(s,tab,"the agent did not take the prompt"),LOOP_TAKEN_MS);
    loopSet(s,tab,"running");
  },LOOP_ENTER_MS);
}

// ── Badge, menu, dialog ─────────────────────────────────────────────────────
const loopText=(L)=>L.state==="running"?(L.n?"run "+L.n+" of "+L.max+", the agent is working":"sending the first run"):(L.state==="paused"?"Paused: ":"Waiting: ")+L.why;
function loopBadge(s,tab){   // the prompt itself is never on it: nothing to hide under the privacy shield
  const L=tab.loop, b=el("button","loop-badge "+L.state); b.type="button"; b.innerHTML=ICON.repeat;
  const n=el("span"); n.textContent=L.n+"/"+L.max; b.append(n);
  b.title="Loop \u00b7 "+loopText(L)+(L.used?"\n"+fmtTok(L.used)+" tokens since it started (main conversation)":"");
  b.setAttribute("aria-label","Loop "+n.textContent+", "+loopText(L)); b.setAttribute("aria-haspopup","menu");
  b.addEventListener("click",(e)=>{
    e.stopPropagation(); if(!tab.loop)return;
    const r=b.getBoundingClientRect(); showCtxMenu(r.left,r.bottom+4,[{label:loopText(tab.loop),disabled:true},{sep:true},...loopMenu(s,tab)],b);
  });
  return b;
}
function drawLoop(s,tab){
  const held=tab.wt.querySelector(".loop-badge"), focused=held===document.activeElement;
  if(!tab.loop) held?.remove();
  else{ const b=loopBadge(s,tab); if(held) held.replaceWith(b); else tab.pick.after(b); if(focused&&held) b.focus(); }
  updTabEdges(s.wtabsTrack); updateAgentOverview();
}
function loopMenu(s,tab){      // also in the terminal's right-click menu
  const L=tab.loop;
  if(!L) return tab.agent&&!s.isLog&&LIVE?[{label:"Add loop\u2026",run:()=>addLoop(s,tab)}]:[];
  const held=L.state==="paused"||L.due;
  return [...(held?[{label:"Resume loop",run:()=>resumeLoop(s,tab)}]:[]),
    ...(L.state==="paused"?[]:[{label:"Pause loop",run:()=>{if(tab.loop) loopPause(s,tab,"by you",true);}}]),
    {label:"Stop loop",run:()=>loopEnd(s,tab)}];
}
function parseWait(t){         // "30", "30s", "5 min" → seconds, or null
  const m=/^(\d+)\s*(s|sec|seconds?|m|min|minutes?)?$/i.exec(t||""); if(!m)return null;
  const n=+m[1]*(/^m/i.test(m[2]||"")?60:1); return n>=LOOP_WAIT_MIN&&n<=LOOP_WAIT_MAX?n:null;
}
async function addLoop(s,tab){
  if(!LIVE){toast(ICON.warn,"Demo mode","Loops need a backend \u2014 run termdeck locally",5000);return;}
  if(!tab||s.isLog||tab.exited||!tab.agent){toast(ICON.warn,"No agent here","Focus a terminal with an agent in it first",4000);return;}
  if(tab.loop){toast(ICON.repeat,"This tab has a loop","Click its badge on the tab to pause or stop it",4000);return;}
  if(!tab.hookEvt){
    await inputModal("This terminal can't have a loop yet",[{type:"note",label:"A loop needs the agent's hooks: they say when a turn is really over.\n\nRun this once: termdeck hooks install\n\nThen open a new terminal, start the agent there and send it one prompt."}],"OK");
    return;
  }
  const v=await inputModal("Add loop",[
    {type:"note",label:"Sends this prompt, exactly as written here, each time the agent finishes a turn."},
    {key:"prompt",label:"Prompt",type:"textarea",placeholder:"Run the tests and fix what fails. When all pass, run: termdeck notify \"done\""},
    {key:"max",label:"Max runs (1 to "+LOOP_MAX+")",value:String(LOOP_RUNS)},
    {key:"wait",label:"Wait before each run (10 seconds to 60 minutes, e.g. 30s or 5m)",value:LOOP_WAIT_MIN+"s"},
    {type:"note",label:"It ends after the last run, when the terminal runs termdeck notify, or when this page closes or reloads. It never answers a permission prompt, and waits while there may be unsent text in the terminal.\n\nEvery run uses tokens. With a wait over 5 minutes the computer may go to sleep, even with Keep awake on."},
  ],"Start",async(x)=>{
    if(!x.prompt) return "Write the prompt to repeat";
    if(x.prompt.length>SEND_MAX) return "The prompt is too long";
    if(cleanSel(x.prompt)!==x.prompt) return "The prompt has control characters in it: type it instead of pasting it";
    if(!/^\d+$/.test(x.max)||+x.max<1||+x.max>LOOP_MAX) return "Max runs must be a number from 1 to "+LOOP_MAX;
    if(parseWait(x.wait)===null) return "The wait must be between 10 seconds and 60 minutes, e.g. 30s or 5m";
    if(tab.atShell===true) return "The agent is no longer running in this terminal";
    if(tab.atShell===undefined) return "TermDeck can't tell whether the agent is still running here. Try again in a few seconds; on Windows it never can, so there are no loops there.";
  });
  if(!v||tab.exited||tab.closedByUser||tab.loop)return;
  startLoop(s,tab,{prompt:v.prompt,max:+v.max,wait:parseWait(v.wait)});
}
