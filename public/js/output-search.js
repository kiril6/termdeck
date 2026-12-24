// TermDeck frontend: search the history of every open terminal, in all projects (#228).
// One of the classic scripts in public/js/, loaded in order by index.html and sharing one global scope.
"use strict";

const OS_MAX=20, OS_AROUND=100, OS_BUDGET=2000;   // hits shown per terminal, lines shown around one, ms a regular expression may take in all
let outSearch=null;                               // the open dialog

// Runs between slices of work: gives the page a turn once 12 ms have passed, so typing and terminals stay smooth.
function breather(){
  let t=performance.now();
  return async()=>{if(performance.now()-t<12) return; await new Promise((r)=>setTimeout(r,0)); t=performance.now();};
}
// Rows of a buffer as lines: a wrapped line is one line again.
async function bufferLines(term,pause){
  const out=[], b=term.buffer;
  for(const buf of b.active.type==="alternate"?[b.normal,b.active]:[b.active]){
    for(let y=0;y<buf.length;y++){
      const row=buf.getLine(y); if(!row) break;                  // cleared while this ran
      const text=row.translateToString(!buf.getLine(y+1)?.isWrapped);
      if(row.isWrapped&&y) out[out.length-1]+=text; else out.push(text);
      if(y%200===199) await pause();
    }
  }
  return out;
}
// Under tmux the browser holds only the rows on screen, so the server asks tmux. undefined = no tmux there, null = no answer.
async function tmuxHistory(s,tab){
  try{
    const r=await fetch("/api/history?id="+encodeURIComponent(s.id+"-"+tab.id),{cache:"no-store"});
    return r.status===200?await r.text():r.status===204?undefined:null;
  }catch{return null;}
}
async function tabLines(s,tab,pause){
  const text=LIVE?await tmuxHistory(s,tab):undefined;
  return text===undefined?bufferLines(tab.term,pause):text===null?null:text.split("\n");
}
// Everything is read once, when the dialog opens. A shielded tab is not read at all.
async function readOutput(pause,only){
  const all=only?[only]:projectOrder.flatMap((pid)=>order.map((id)=>sessions.get(id)).filter((s)=>s?.project===pid).flatMap((s)=>s.tabs.map((tab)=>({s,tab}))));
  const open=all.filter((t)=>!tabShielded(t.s,t.tab)), todo=[...open];
  await Promise.all([1,2,3,4].map(async()=>{for(let t;(t=todo.shift());) t.lines=await tabLines(t.s,t.tab,pause);}));   // four at a time: each may start a tmux process
  return {tabs:open.filter((t)=>t.lines),hidden:all.length-open.length,failed:open.filter((t)=>!t.lines).length};
}
function scanSlowly(worker,lines,re,ms){
  return new Promise((ok,no)=>{
    const timer=setTimeout(()=>no(new Error("slow")),ms);
    worker.onmessage=(e)=>{clearTimeout(timer); ok(e.data);};
    worker.onerror=()=>{clearTimeout(timer); no(new Error("worker"));};
    worker.postMessage({lines,re,max:OS_MAX});
  });
}

// Where a line of the search is in the browser's copy right now: the row it starts on, or null. Counted from the end, because old
// rows are dropped at the top. shortcut: if the same text was printed again since the search, this lands on a later copy of it.
function rowOfLine(term,lines,i){
  const text=lines[i].trimEnd(), b=term.buffer.active;
  let later=0, rest="";
  for(let j=i+1;j<lines.length;j++) if(lines[j].trimEnd()===text) later++;
  for(let y=b.length-1;y>=0;y--){
    const row=b.getLine(y), t=row.translateToString(!b.getLine(y+1)?.isWrapped)+rest;
    if(row.isWrapped&&y){rest=t; continue;}
    rest="";
    if(t.trimEnd()===text&&!later--) return y;
  }
  return null;
}
// Text position → cells from the start of `row`: wide characters take two cells, emoji several characters.
function cellsTo(term,row,chars){
  const b=term.buffer.active; let n=0;
  for(let y=row,line;(line=b.getLine(y));y++) for(let x=0;x<term.cols;x++,n++){
    const c=line.getCell(x); if(!c||!c.getWidth()) continue;
    if(chars<=0) return n;
    chars-=c.getChars().length||1;
  }
  return n;
}
function selectLine(term,lines,[i,start,len]){
  const row=rowOfLine(term,lines,i); if(row===null) return;
  const from=cellsTo(term,row,start), to=cellsTo(term,row,start+len), y=row+Math.floor(from/term.cols);
  term.scrollToLine(Math.max(0,y-Math.floor(term.rows/2)));
  term.select(from%term.cols,y,to-from);
}

function openOutputSearch(only){   // only = {s,tab}: one terminal (⌘F under tmux)
  if(outSearch){outSearch.input.focus(); return;}
  closeModals("output");
  const pause=breather();
  const o=el("div","lim-overlay"), card=el("div","os-card"), head=el("div","os-head"), input=el("input","os-input"), x=el("button","lay-del");
  const note=el("div","lim-note"), list=el("div","os-list"), around=el("div","os-around"), foot=el("div","lim-note");
  let seq=0, timer=0, worker=null, read=null, back=null;
  const toggle=(text)=>{const b=el("button","btn"); b.type="button"; b.textContent=text; b.setAttribute("aria-pressed","false");
    b.addEventListener("click",()=>{const on=b.getAttribute("aria-pressed")!=="true"; b.setAttribute("aria-pressed",on); b.classList.toggle("active",on); run();}); return b;};
  const cased=toggle("Match case"), regex=toggle("Regex"), isOn=(b)=>b.getAttribute("aria-pressed")==="true";
  const label=only?"Find in this terminal":"Search all output";
  input.type="text"; input.placeholder=label; input.spellcheck=false; input.autocomplete="off"; input.setAttribute("aria-label",label);
  x.type="button"; x.innerHTML=ICON.x; x.setAttribute("aria-label","Close");
  note.setAttribute("role","status"); around.hidden=true;
  foot.textContent="Searches what the open terminal"+(only?"":"s")+" held when this window opened.";
  const say=(t)=>{note.textContent=t;};
  const stop=()=>{worker?.terminate(); worker=null;};
  const close=()=>{seq++; stop(); clearTimeout(timer); o.remove(); outSearch=null; document.removeEventListener("keydown",onKey);};
  const showList=()=>{around.hidden=true; list.hidden=false; back?.focus(); back=null;};
  const onKey=(e)=>{
    if(e.key==="Escape"){if(around.hidden) close(); else showList(); return;}
    if((e.key!=="ArrowDown"&&e.key!=="ArrowUp")||!around.hidden) return;
    const rows=[...list.querySelectorAll(".os-hit")].filter(shown), at=rows.indexOf(document.activeElement);
    if(at<0&&document.activeElement!==input) return;
    e.preventDefault(); (rows[at+(e.key==="ArrowDown"?1:-1)]||(at<=0?input:rows[at])).focus();
  };
  const group=(cls,t)=>{const n=el("div",cls+(tabShielded(t.s,t.tab)?" shielded":"")); n.dataset.term=t.s.id+"-"+t.tab.id; return n;};   // mxShieldSync() keeps the class current
  const title=(t)=>{const n=el("span","ov-name"); n.textContent=(t.s.name||"session")+" · "+tabName(t.tab); return n;};
  const isOpen=(t)=>sessions.get(t.s.id)===t.s&&t.s.tabs.includes(t.tab);
  const goTo=(t,hit)=>{
    close(); if(!isOpen(t)) return;
    revealTab(t.s,t.tab);
    if(hit) setTimeout(()=>{if(isOpen(t)) selectLine(t.tab.term,t.lines,hit);},150);   // after the window got its size: that can move every row
  };
  // textContent only, here and below: output is untrusted
  const marked=(cls,line,start,len,from=0,to=line.length)=>{const n=el("span",cls), m=el("mark"); m.textContent=line.slice(start,Math.min(start+len,to)); n.append((from?"…":"")+line.slice(from,start),m,line.slice(start+len,to)); return n;};
  const showAround=(t,[i,start,len])=>{
    const box=group("os-tab",t), bar=el("div","os-bar"), b=el("button","btn"), go=el("button","btn"), pre=el("pre","os-pre"); pre.tabIndex=0; pre.setAttribute("aria-label","Lines around the match");
    b.type=go.type="button"; b.textContent="Back to results"; go.textContent="Go to terminal"; go.hidden=!isOpen(t);
    b.addEventListener("click",showList); go.addEventListener("click",()=>goTo(t));
    const hitLine=marked("os-at",t.lines[i],start,len);
    pre.append(t.lines.slice(Math.max(0,i-OS_AROUND),i).map((l)=>l+"\n").join(""),hitLine,"\n"+t.lines.slice(i+1,i+1+OS_AROUND).join("\n"));
    bar.append(b,title(t),go); box.append(bar,pre); around.replaceChildren(box);
    back=document.activeElement; list.hidden=true; around.hidden=false; hitLine.scrollIntoView({block:"center"}); b.focus();
  };
  const draw=(found,data)=>{
    const total=found.reduce((n,f)=>n+f.total,0);
    say((total?total+(total===1?" matching line in ":" matching lines in ")+found.length+(found.length===1?" terminal":" terminals"):"No match")
      +(data.hidden?" · not searched, hidden by the privacy shield: "+data.hidden:"")+(data.failed?" · could not be read: "+data.failed:""));
    let pid=null; const out=document.createDocumentFragment();
    found.forEach(({t,total,hits})=>{
      if(t.s.project!==pid){pid=t.s.project; const p=el("div","ov-proj"); p.textContent=projects.get(pid)?.name||"project"; out.append(p);}
      const box=group("os-tab",t), h=el("div","os-name"); h.append(title(t)); box.append(h);
      hits.forEach((hit)=>{
        const [i,start,len]=hit, row=el("button","os-hit"), next=el("span","os-next"), from=start>60?start-40:0;   // a long line is cut around the match
        row.type="button"; next.textContent=(t.lines[i+1]||"").slice(0,300); row.append(marked("os-line",t.lines[i],start,len,from,from+300),next);
        row.addEventListener("click",()=>{if(isOpen(t)&&rowOfLine(t.tab.term,t.lines,i)!==null) goTo(t,hit); else showAround(t,hit);});
        box.append(row);
      });
      if(total>hits.length){const more=el("div","lim-note"); more.textContent=(total-hits.length)+" older not shown. A longer search text narrows it down."; box.append(more);}
      out.append(box);
    });
    list.replaceChildren(out); list.scrollTop=0;
  };
  function run(defer=false){
    const my=++seq, q=input.value; stop(); clearTimeout(timer); back=null; around.hidden=true; list.hidden=false;
    // Drop the old hits before the delay: ArrowDown could focus one just as the next search removes it.
    list.replaceChildren();
    if(q.trim().length<2){say("Type at least 2 characters."); return;}
    say("Searching…");
    if(defer) timer=setTimeout(()=>scan(my,q),150); else scan(my,q);
  }
  async function scan(my,q){
    let re; try{re=new RegExp(isOn(regex)?q:q.replace(/[.*+?^${}()|[\]\\]/g,"\\$&"),isOn(cased)?"g":"gi");}catch{say("This is not a valid regular expression."); return;}
    const data=await read; if(my!==seq) return;
    const found=[], until=performance.now()+OS_BUDGET;
    try{
      if(isOn(regex)) worker=new Worker("js/scan.js");
      for(const t of data.tabs){
        const r=worker?await scanSlowly(worker,t.lines,re,Math.max(0,until-performance.now())):scanLines(t.lines,re,OS_MAX);
        if(my!==seq) return;
        if(r.total) found.push({t,...r});
        await pause(); if(my!==seq) return;
      }
    }catch(e){
      if(my!==seq) return;
      stop(); say(e.message==="slow"?"Stopped: this expression takes too long. Try a simpler one.":"Regex search needs the termdeck server."); return;   // a page opened from a file can't start a worker
    }
    stop(); draw(found,data);
  }
  input.addEventListener("input",()=>run(true));
  input.addEventListener("keydown",(e)=>{if(e.key==="Enter"&&!e.isComposing){e.preventDefault(); run();}});
  x.addEventListener("click",close); o.addEventListener("mousedown",(e)=>{if(e.target===o)close();});
  head.append(input,cased,regex,x); card.append(head,note,list,around,foot); o.append(card); asDialog(o,label); document.body.append(o); document.addEventListener("keydown",onKey);
  outSearch={input}; say("Type at least 2 characters."); input.focus();
  read=readOutput(pause,only);
  const sel=only?.tab.term.getSelection(); if(sel&&sel.length<80&&!sel.includes("\n")){input.value=sel; input.select(); run();}   // as the find bar does
}
