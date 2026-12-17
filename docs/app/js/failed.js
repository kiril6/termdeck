// TermDeck frontend: marks a terminal whose command failed while you were not looking (#48).
// One of the classic scripts in public/js/, loaded in order by index.html and sharing one global scope.
"use strict";

// Two sources. The exit code, when the shell sends it (OSC 133;D;<code>, see docs/shell-integration.md), is the last word.
// Without it, the command's last lines on screen are compared with the few messages below. Both only change a mark and a
// toast: any program can print either. Agent tabs are left out, an agent runs into failing commands all the time and handles them.
const EXIT_RE=/\x1b\]133;D;(\d{1,3})(?=[;\x07\x1b])/g;
const NOT_FAILED=new Set([0,130,141,146,148]);   // fine, ^C, the reader of a pipe left (`… | head`), ^Z on macOS and Linux
const FAIL_QUIET_MS=300, FAIL_TOAST_MS=30000, FAIL_ROWS=60;
const FAIL_LINES=[                               // whole lines, from their start: "error" somewhere in a sentence is not a failure
  /^-?\S+: .*command not found(?:: .+)?$/,       // bash, zsh
  /^-?\S*sh: \d+: .+: not found$/,               // dash
  /^fish: Unknown command\b/,
  /^.+ : The term '.+' is not recognized as |^'.+' is not recognized as an internal or external command/,   // PowerShell, cmd
  /^[^\s:]+: .+: (?:No such file or directory|Permission denied)$/,
  /^(?:\S+: )?(?:no such file or directory|permission denied): /,   // zsh
  /^(?:\S+: )?(?:fatal error|fatal|panic): /,
  /^Uncaught /, /^Node\.js v\d/,                 // the line Node ends with after an uncaught error
  /^thread '.*' (?:\(\d+\) )?panicked at /,
];
const isFailLine=(l)=>FAIL_LINES.some((re)=>re.test(l));

function commandStarted(s,tab){                  // Enter: remember the row it was typed on, so an earlier command's error is never read again
  const b=tab.term.buffer.active;
  clearTimeout(tab.failTimer); setFailed(s,tab,false);
  tab.cmd={row:b.getLine(b.baseY+b.cursorY)?.translateToString(false,0,b.cursorX)||"",typed:(tab.line||"").trim(),code:null,failed:false};
}
// The command's output above the prompt, oldest first, wrapped rows as one line. It ends at the row the command was typed on:
// the one Enter saw, or one that ends with the typed text (a prompt that shortens itself).
function commandOutput(tab){
  const b=tab.term.buffer.active, {row,typed}=tab.cmd, at=b.baseY+b.cursorY, out=[];
  for(let y=at-1;y>=0&&y>=at-FAIL_ROWS;y--){
    const text=b.getLine(y).translateToString(false), t=text.trimEnd();
    if(row.trim()&&text.startsWith(row)||typed&&t.endsWith(" "+typed)&&!isFailLine(t)) break;
    // tmux doesn't mark a wrapped row: there a full row goes on in the next one
    if(out.length&&(b.getLine(y+1).isWrapped||t.length>=tab.term.cols)) out[0]=text+out[0]; else out.unshift(t);
  }
  return out.filter((l)=>l.trim());
}
function failedOnScreen(tab){
  if(fullScreen(tab)||!tab.term.buffer.active.cursorX) return false;   // no prompt is drawn yet
  const lines=commandOutput(tab), LAST=3;        // the last line, and up to two rows of the prompt's own (folder, git)
  if(lines.slice(-LAST).some(isFailLine)) return true;
  const py=lines.lastIndexOf("Traceback (most recent call last):"), end=py<0?-1:lines.findIndex((l,i)=>i>py&&/^\S/.test(l));
  if(end>0&&lines.length-end<=LAST) return !/^KeyboardInterrupt\b/.test(lines[end]);
  const go=lines.findIndex((l)=>/^(?:panic|fatal error): /.test(l));   // Go prints its stack after the message
  return go>=0&&lines.slice(go).some((l)=>/^goroutine \d+ /.test(l));
}
function setFailed(s,tab,on){
  if(!!tab.failed===on) return;
  tab.failed=on; tab.wt.classList.toggle("failed",on);
  s.chip.classList.toggle("failed",s.tabs.some((t)=>t.failed));
}
// Did the last command fail? The first yes sets the mark and tells you, unless you are looking at it.
function checkFailed(s,tab){
  const c=tab.cmd;
  if(!c||tab.agent||tab.closedByUser||c.failed) return !!c?.failed;
  if(c.code===null?!failedOnScreen(tab):NOT_FAILED.has(c.code)) return false;
  c.failed=true;
  if(watchingTab(s,tab)) return true;
  setFailed(s,tab,true);
  if(Date.now()-(tab.failAt||0)>=FAIL_TOAST_MS){
    tab.failAt=Date.now();
    const code=c.code===null?"":"exit code "+c.code;
    notifyToast("failed",ICON.warn,"Failed","\""+s.name+"\": the last command failed"+(code&&" ("+code+")"),6000,()=>revealTab(s,tab),{s,tab,note:code});
  }
  return true;
}
function noteCommandOutput(s,tab,data){          // live output only, never a replayed buffer: it holds the codes of older commands
  const c=tab.cmd; if(!c||c.failed||c.code!==null||tab.agent) return;
  clearTimeout(tab.failTimer);
  const codes=data.includes("\x1b]133;D;")?[...data.matchAll(EXIT_RE)]:[];
  if(codes.length){c.code=+codes[codes.length-1][1]; checkFailed(s,tab);}
  else tab.failTimer=setTimeout(()=>checkFailed(s,tab),FAIL_QUIET_MS);   // once it is quiet the prompt is back, whatever it looks like
}
