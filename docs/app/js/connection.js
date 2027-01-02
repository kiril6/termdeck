// TermDeck frontend: one WebSocket per tab, long-run tracking, the agent "waiting on you" watch, token usage.
// One of the classic scripts in public/js/, loaded in order by index.html and sharing one global scope.
"use strict";

/* ════════════════════════════════════════════════
   WS PER TAB
   ════════════════════════════════════════════════ */
const doneCooldown=new Map();
const PROMPT_END_RE=/[$#%>]\s*$/;
const TRAIL_ESC_RE=/(?:\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\))+$/;   // trailing CSI / OSC sequences
// ── long-run tracking: Enter starts a per-tab timer, done-heuristic clears it ──
// Ceiling: heuristic. Interactive programs (vim, less, REPL, ssh) look "running" forever;
// mitigated by nudging once per command and only for a tab you're not watching.
const NUDGE_MS=20000;                 // how long a command runs before we offer a game
const running=new Map();              // s.id+tab.id -> {start, timer, nudged}
function markRunning(s,tab){
  commandStarted(s,tab);
  const k=s.id+tab.id, cur=running.get(k); if(cur)clearTimeout(cur.timer);
  running.set(k,{start:Date.now(),timer:setTimeout(()=>maybeNudge(s,tab),NUDGE_MS),nudged:false});
}
function clearRunning(s,tab){          // returns elapsed ms, or null if not tracked
  setBusy(s,tab,false);
  const k=s.id+tab.id, r=running.get(k); if(!r)return null;
  clearTimeout(r.timer); running.delete(k); return Date.now()-r.start;
}
// Shell "running" glyph (#28): a command is tracked (Enter → prompt) AND output is streaming. Quiet for
// BUSY_QUIET_MS (vim, ssh, idle dev server) → idle again; first BUSY_MIN_MS and keystroke echoes are
// ignored so `ls` and typing don't flicker. Heuristic, same ceiling as the long-run timer.
const BUSY_MIN_MS=1000, BUSY_QUIET_MS=3000, ECHO_MS=300;
function setBusy(s,tab,on){
  clearTimeout(tab.busyTimer);
  if(on) tab.busyTimer=setTimeout(()=>setBusy(s,tab,false),BUSY_QUIET_MS);
  if(!!tab.busy===on)return;
  tab.busy=on; updateAgentOverview();
}
function noteShellOutput(s,tab){
  const r=running.get(s.id+tab.id), now=Date.now();
  if(r&&now-r.start>BUSY_MIN_MS&&now-(tab.lastIn||0)>ECHO_MS) setBusy(s,tab,true);
}
function maybeNudge(s,tab){
  const r=running.get(s.id+tab.id); if(!r||r.nudged)return; r.nudged=true;
  if(tab.agent||fullScreen(tab))return;   // #309: an agent CLI / vim / less is meant to run; the offer is for plain shell commands
  if(gameOv.classList.contains("open"))return;   // already playing — no offer needed
  // Note: fire even while you're watching the tab — waiting on a slow command IS the moment to offer a game.
  notifyToast("running",ICON.hourglass,"Still working…","\""+s.name+"\" running "+Math.round(NUDGE_MS/1000)+"s — play a game? "+kbd("⌘","⌥","G"),6000,
    ()=>{revealTab(s,tab);openGame();},{s,tab});   // toast() mirrors to an OS notification itself
}
function fmtDur(ms){const s=Math.round(ms/1000);return s<60?s+"s":s<3600?Math.floor(s/60)+"m"+String(s%60).padStart(2,"0")+"s":Math.floor(s/3600)+"h"+String(Math.floor(s%3600/60)).padStart(2,"0")+"m";}
// cwd badge text is ~-collapsed and CSS-truncated, so keep the full path in the hover title.
// Last command + detected port (#22). Deliberately conservative: a typed line is only recorded when it was typed
// plainly (no history recall / tab-complete / cursor keys), not in a full-screen app or agent, and not answering a
// password-style prompt. Better to show nothing than a wrong or secret command.
const ANSI_RE=/\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g;
const PORT_RE=/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):(\d{2,5})\b/;
const SECRET_PROMPT_RE=/(?:password|passphrase|token|secret|pin)[^\n]{0,40}:\s*$/i;
// tmux draws on the alternate screen itself, so the browser can't tell a full-screen program from the shell: under tmux the
// server says so (`alt`, every poll, tab.tmuxAlt). Until its first word, treat a tmux tab as full-screen (quiet, never wrong).
const fullScreen=(tab)=>tab.tmuxAlt===undefined?tab.term.buffer.active.type==="alternate":tab.tmuxAlt;
// A pager that stays on the normal screen (`git log`) waits behind ":" or "(END)". Only asked while the typed line is empty: `scp host:` ends like that too.
const pagerOpen=(tab)=>{const b=tab.term.buffer.active; return /(?::|\(END\))$/.test(b.getLine(b.baseY+b.cursorY)?.translateToString(false,0,b.cursorX)||"");};
// What the terminal itself answers (TERM_REPLY_RE below, focus in/out) is not typing: tmux queries it at attach, and counting it
// made the first command of a tmux tab "unreliable" and dropped.
function trackInput(tab,d){
  if(TERM_REPLY_RE.test(d)||d==="\x1b[I"||d==="\x1b[O")return;
  const ask=()=>{if(!tab.agent&&tab.tmuxAlt!==undefined)tab.conn?.cwd?.();};   // the server's word can be 1.5 s old: a poll now answers in ~60 ms, before a typed Enter
  if(fullScreen(tab)||!tab.line&&pagerOpen(tab)){
    // Keys for that program, not a command. Until we hear that it closed, a key may already be the shell's: then the line is incomplete, so it isn't recorded.
    const closes=/[\r\n\x03\x04\x18\x1aqQZ]$/.test(d);
    const asks=tab.pagerKey||!fullScreen(tab)&&/^[/?&:!-]/.test(d);   // the pager reads a line of its own ("/word") until Enter
    tab.line=""; tab.lineBad=!closes||asks; tab.pagerKey=asks&&!/[\r\n\x03]$/.test(d); if(closes)ask();
    return;
  }
  if(d.includes("\x1b")||/[\x01-\x08\x0b-\x0c\x0e-\x1a]/.test(d)&&d!=="\x03"){tab.lineBad=true;return;}   // escape seq / other control key → line unreliable
  if(!tab.line&&d>=" "||d==="\r")ask();   // a line starts (is it vim's?) or ends (did it open vim?)
  for(const ch of d){
    if(ch==="\r"||ch==="\n"){
      const cmd=tab.line.trim();
      if(cmd&&!tab.lineBad&&!tab.agent&&!fullScreen(tab)&&!SECRET_PROMPT_RE.test(tab.outTail||"")) tab.lastCmd=redactSecrets(cmd).slice(0,200);   // #313: `export API_KEY=…` must not sit in the footer
      tab.line="";tab.lineBad=!!tab.pagerKey;tab.pagerKey=false;   // Enter after "/word" in a pager: it may not show ":" again yet when "q" comes
    }else if(ch==="\x7f")tab.line=tab.line.slice(0,-1);
    else if(ch==="\x03"){tab.line="";tab.lineBad=tab.pagerKey=false;}
    else if(ch>=" ")tab.line+=ch;
  }
}
const LOCAL_PAGE=/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
function updateCmdBadges(s){
  const t=activeTab(s); if(!t)return;
  s.badgeCmd.textContent=t.lastCmd?"$ "+t.lastCmd:""; s.badgeCmd.title=t.lastCmd?"Last command: "+t.lastCmd:"";
  s.badgeLabel.textContent=s.badgeLabel.title=tabLabel(t);
  s.badgePort.hidden=!t.port; s.badgePort.title=t.port?(LOCAL_PAGE?"Open localhost:"+t.port:"Port "+t.port+" on the termdeck host")+" · right-click for more":"";
  s.badgePort.style.cursor=LOCAL_PAGE?"":"default";
}
async function stopPort(id,port){
  try{
    const r=await fetch("/api/stop-port",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id,port})});
    const j=await r.json().catch(()=>({}));
    if(r.ok) toast(ICON.check,"Stopping server","Sent SIGTERM to :"+port);
    else toast(ICON.warn,"Couldn't stop server",j.error||"HTTP "+r.status);
  }catch(e){toast(ICON.warn,"Couldn't stop server",String(e.message||e));}
}
function setCwdBadge(s,cwd){s.badgeCwd.textContent=tildePath(cwd); s.badgeCwd.title=cwd||"";}
// Branch and uncommitted changes of the tab's folder (#34), read by the server. A branch name is the repository's: textContent only.
function fillGit(node,git){
  node.replaceChildren(); node.title="";
  if(!git) return node;
  node.innerHTML=ICON.branch;
  const name=el("span","git-name"); name.textContent=git.branch; node.append(name);
  if(git.dirty){const m=el("span","git-dirty"); m.textContent="*"; node.append(m);}
  node.title="Git: "+git.branch+(git.dirty?" \u00b7 uncommitted changes":"");
  return node;
}
// Collapse the home dir to ~ for the cwd badge (Linux /home/<user>, macOS /Users/<user>).
function tildePath(p){return (p||"~").replace(/^\/(?:home|Users)\/[^/]+/,"~");}

// ── Agent "waiting on you" watch (agent tabs only) ──────────────────────────
// An AI CLI streams output while working, then goes quiet when it wants input. So:
// output stops for AGENT_IDLE_MS on an unwatched agent tab → notify once. New output
// re-arms the timer and ends the waiting state (agent resumed). Only agent-tagged tabs
// are watched, so normal shells never trip it. Heuristic by design — the point is a
// glanceable "who needs me" queue, not perfect turn detection.
const AGENT_IDLE_MS=8000;
const EVT_STALE_MS=120000;   // tabs fed by hook events (#40): idle is only a safety net (e.g. Esc-interrupt fires no Stop hook)
const agentIdle=new Map();   // s.id+tab.id -> {timer, notified}
function armAgentIdle(s,tab,keepState){
  const k=s.id+tab.id, cur=agentIdle.get(k); if(cur)clearTimeout(cur.timer);
  if(!keepState&&tab.waiting&&!tab.approval) setWaiting(s,tab,false);   // fresh output = working again — but a pending approval stays flagged (repaint ≠ progress) until you look at it
  agentIdle.set(k,{notified:false,timer:setTimeout(()=>agentWaiting(s,tab),tab.evt?EVT_STALE_MS:AGENT_IDLE_MS)});
}
// Hook events (server → m.type "agent") are the source of truth for a tab once any arrive; the output
// heuristics (idle timer, APPROVAL_RE) then stand down for that tab. Receiving one also tags the tab as an agent.
function agentEvent(s,tab,ev){
  if(tab.exited||!ev||typeof ev!=="object")return;
  tab.agent=true;
  tab.evt=ev;
  if(tab.rtpl&&typeof ev.session==="string"&&/^[0-9a-f-]{36}$/i.test(ev.session)){   // the CLI's own session id (via hooks): resume exactly this one
    const r=tab.rtpl.replace("{id}",ev.session); if(r!==tab.resume){tab.resume=r; scheduleSave();}
  }
  recordUsage(s,tab,ev);
  armAgentIdle(s,tab,true);
  const looped=ev.trusted===true&&hookEvent(s,tab,ev);   // loops.js: what the page knows about the input box, and the tab's loop (#233)
  if(ev.type==="stop"&&tab.subs?.length){ if(!tab.approval) setWaiting(s,tab,false); }   // #230: its sub-agents still run and will wake it; a prompt one of them waits on stays red
  else if(ev.type==="stop"||ev.type==="error"){ if(!looped) agentWaiting(s,tab); }
  else if(ev.type==="permission_request"){
    // reqId = the hook is held open for a click (#44): the queue row offers Approve / Deny. No reqId = display-only.
    // Several requests can wait at once (parallel sub-agents, #286): tab.asks holds them all, tab.ask is the one shown.
    if(ev.reqId){
      const a={reqId:ev.reqId,text:(ev.sub?(ev.subType?ev.subType+" ":"")+"sub-agent \u00b7 ":"")+[ev.tool,ev.files?.[0]||ev.detail].filter(Boolean).join(" "),cmd:ev.detail||"",risk:ev.risk||"",cwd:ev.cwd||"",canRule:ev.tool==="Bash"&&!ev.risk&&!!ev.cwd&&!!ev.detail,ask:ev.ask||null};
      const asks=tab.asks||(tab.asks=[]), i=asks.findIndex((x)=>x.reqId===a.reqId);
      if(i<0) asks.push(a); else{ a.ui=asks[i].ui; asks[i]=a; }   // a replay keeps the half-made answer
    }
    syncAsk(tab);
    agentApproval(s,tab);
  }
  else if(!tab.asks?.length) setWaiting(s,tab,false);   // prompt/tool activity = working (also clears a red approval once you answered); a request still waiting keeps it red
  updateAgentOverview();
}
// ── Running sub-agents (#230) ───────────────────────────────────────────────
// The server's list (agent-api.js), from Claude Code's hooks: [{id,type,desc,tool}]. No list = nothing is shown, never "0".
// type, desc and tool are the agent's own text: textContent and title only.
function setSubs(s,tab,list){
  tab.subs=Array.isArray(list)?list:[]; setTabTip(s,tab); updateAgentOverview();
}
const subsText=(tab)=>{const n=tab.subs?.length||0; return n?n+" sub-agent"+(n===1?"":"s")+" running":"";};
const subsTip=(tab)=>(tab.subs||[]).map((a)=>[a.type||"sub-agent",a.desc,a.tool].filter(Boolean).join(" \u00b7 ")).join("\n");
// tab.ask = the request shown in the queue row: tab.asks[tab.askIdx] (#286).
function syncAsk(tab){
  const n=tab.asks?.length||0;
  tab.askIdx=n?Math.min(tab.askIdx||0,n-1):0;
  tab.ask=n?tab.asks[tab.askIdx]:null;
}
// ── Token usage (#85): what the agent itself reported, never estimated ────────────────────────────
// The hook helper reads it from the CLI's transcript on `stop` (Claude Code, Codex): `tokens` = new input +
// cache writes + output, `cache` = cache reads (shown separately — they dominate and are repeats). Each report
// is the CONVERSATION total, so a tab's entry is replaced, not added to. Kept per tab in localStorage so a
// reload keeps the totals (7-day prune); a project total is the sum of its tabs, closed ones included — they
// still cost money. Claude sub-agents (#230) are counted apart, `st` / `sc`, and added for display. No $ — neither
// transcript carries one and termdeck ships no price table.
const USAGE_STORE="td.usage.v1", USAGE_TTL=7*864e5;
let usage=(()=>{try{const u=JSON.parse(localStorage.getItem(USAGE_STORE)||"{}"),now=Date.now(),t={};
  for(const k in (u.tabs||{})){const e=u.tabs[k]; if(e&&Number.isFinite(e.t)&&now-e.ts<USAGE_TTL) t[k]=e;} return {tabs:t};}catch{return {tabs:{}};}})();
function saveUsage(){try{localStorage.setItem(USAGE_STORE,JSON.stringify(usage));}catch{}}
const fmtTok=(n)=>n>=1e6?(n/1e6).toFixed(1)+"M":n>=1e3?(n/1e3).toFixed(n>=1e5?0:1)+"k":String(n);
function usageSum(pid){   // pid omitted = every existing project
  const sum={tokens:0,cache:0,sub:0,tabs:0};
  for(const k in usage.tabs){const e=usage.tabs[k]; if(!projects.has(e.p)||(pid&&e.p!==pid))continue; const u=usageOf(e); sum.tokens+=u.tokens; sum.cache+=u.cache; sum.sub+=u.sub; sum.tabs++;}
  return sum;
}
const usageOf=(e)=>({tokens:e.t+(e.st||0),cache:(e.c||0)+(e.sc||0),sub:e.st||0});   // one tab's entry, sub-agents included
const usageTip=(u)=>fmtTok(u.tokens)+" tokens (new input + cache writes + output)"+(u.sub?" · main "+fmtTok(u.tokens-u.sub)+" · sub-agents "+fmtTok(u.sub):"")+(u.cache?" · "+fmtTok(u.cache)+" cache reads":"")+" — as reported by the agent";
function recordUsage(s,tab,ev){
  if(!(ev.tokens>0||ev.subTokens>0))return;
  // A report can lack one half (the main total is still 0, or the sub-agent files were too big to read): keep what the same
  // conversation said before. Another conversation starts from nothing.
  const k=s.id+"-"+tab.id, was=ev.session&&usage.tabs[k]?.i===ev.session?usage.tabs[k]:{t:0};
  const e=usage.tabs[k]={t:was.t,c:was.c||0,st:was.st||0,sc:was.sc||0,ts:Date.now(),p:s.project,i:ev.session};
  if(ev.tokens>0){e.t=ev.tokens; e.c=ev.cache||0;}
  if(Number.isFinite(ev.subTokens)){e.st=ev.subTokens; e.sc=ev.subCache||0;}
  saveUsage(); updateUsageViews();
}
function updateUsageViews(){
  projects.forEach((p)=>{
    const nm=p.tab&&p.tab.querySelector(".pname"); if(!nm)return;
    const u=usageSum(p.id);
    nm.title="Double-click to rename"+(u.tokens?"\n"+u.tabs+" agent"+(u.tabs===1?"":"s")+" \u00b7 "+usageTip(u):"");
  });
  if(agentPop&&agentPop.classList.contains("open")) renderAgentList();
}
function moveUsage(sid,pid){   // #313: a window's totals follow it to its new project, closed tabs included
  for(const k in usage.tabs) if(k.startsWith(sid+"-")) usage.tabs[k].p=pid;
  saveUsage(); updateUsageViews();
}
function resetUsage(){usage={tabs:{}};saveUsage();updateUsageViews();toast(ICON.bot,"Usage reset","Token totals cleared",2200);}
function evtSummary(tab){
  const e=tab.evt; if(!e)return "";
  const bits=[];
  if(e.type==="tool_start"||e.type==="permission_request"){
    bits.push([e.tool,e.files?.[0]?e.files[0].split(/[\\/]/).pop():e.detail].filter(Boolean).join(" "));
  }
  if(Number.isFinite(e.cost)) bits.push("$"+e.cost.toFixed(2));
  return bits.filter(Boolean).join(" · ").slice(0,80);
}
function stopAgentIdle(s,tab){const k=s.id+tab.id,cur=agentIdle.get(k);if(cur){clearTimeout(cur.timer);agentIdle.delete(k);}}
function agentWaiting(s,tab){
  const cur=agentIdle.get(s.id+tab.id); if(!cur||cur.notified)return;
  if(tab.exited||tab.status!=="live"||tab.loop?.timer)return;   // a loop waiting for its next run needs nobody (#233)
  cur.notified=true;
  const watching=watchingTab(s,tab);
  setWaiting(s,tab,true,tab.approval);   // dock/tab pulse marks the queue even while you watch; preserve a red approval flag, never downgrade it
  if(watching||Date.now()-(tab.noteAt||0)<AGENT_IDLE_MS*2)return;   // looking right at it → the pulse is enough, skip the toast; or its own notification (#353) just said so
  notifyToast("waiting",ICON.bot,"Waiting on you","\""+s.name+"\" is waiting for input",6000,()=>revealTab(s,tab),{s,tab});
}
// #3 approval-prompt routing: a tool-approval prompt blocks ALL progress, so it fires a
// louder, STICKY toast (ms=0) distinct from the plain idle "waiting", and flags the tab/chip
// red at once — no 8s wait. Cheap per-chunk regex across CLIs. NEVER auto-answers: surface + jump only.
const REPLAY_SCAN=2000;   // bytes of a replayed buffer treated as "current screen"
// xterm's automatic answers to terminal queries: device attributes (ESC[c → ESC[?1;2c, ESC[>c → ESC[>0;276;0c), status
// and cursor reports, mode reports, window reports, OSC colour and DCS replies. A replayed buffer still holds the old
// queries; answering them again would type the answers into the shell (the stray "1;2c0;276;0c" after a reload).
// Keys never look like this: arrows/function keys end in A-D, H, F, ~ or P-S.
const TERM_REPLY_RE=/^\x1b(?:\[[?>=]?[\d;]*(?:\$y|[cRnt])|\][^\x07\x1b]*(?:\x07|\x1b\\)|P[^\x1b]*\x1b\\)$/;
const APPROVAL_RE=/allow this (tool|command|action|edit)|do you want to (proceed|allow|continue|run|make this|create|edit)|approve this|grant (access|permission)|\b(y\s*\/\s*n|yes\s*\/\s*no|\[y\/n\])\b|press\s+y\s+to|❯\s*1\.?\s*yes/i;
function agentApproval(s,tab){
  if(tab.approval||tab.exited||tab.status!=="live")return;   // fire only on the transition into "blocked" — repaints of the prompt are ignored
  setWaiting(s,tab,true,true);
  const watching=watchingTab(s,tab);
  if(watching)return;
  notifyToast("approval",'<span class="t-appr">'+ICON.bot+"</span>","Needs approval","\""+s.name+"\" is blocked on a permission prompt",0,()=>revealTab(s,tab),{s,tab});
}
function setWaiting(s,tab,on,approval){
  const ap=on&&!!approval;
  if(tab.waiting===on&&!!tab.approval===ap)return;
  tab.waiting=on; tab.approval=ap;
  tab.wt.classList.toggle("waiting",on);
  tab.wt.classList.toggle("approval",ap);
  s.chip.classList.toggle("waiting",s.tabs.some((t)=>t.waiting));   // chip lit while ANY tab waits
  s.chip.classList.toggle("approval",s.tabs.some((t)=>t.approval)); // red chip while ANY tab is blocked on approval
  updateProjectAttention(s.project);
  updateAgentOverview();
}
