// TermDeck frontend: drop files on a terminal, or paste an image into it, to get their paths typed there (#283).
// One of the classic scripts in public/js/, loaded in order by index.html and sharing one global scope.
"use strict";

// A row of the file tree is on the host already, so its path is typed as it is. The browser hides the real path of a file
// from anywhere else, so that one is uploaded and the path of the copy is typed. Never followed by Enter.
const DROP_PATH="application/x-termdeck-path", DROP_FILE_MAX=25*1024*1024, DROP_TOTAL_MAX=100*1024*1024;   // per file (the server checks it too) and per drop
let dropWin=null;
function setDropWin(w){ if(w===dropWin) return; dropWin?.classList.remove("drop-on"); dropWin=w; w?.classList.add("drop-on"); }
function dropTarget(e){   // the window under the pointer, if it takes input
  const w=e.target.closest?.(".win"), s=w&&[...sessions.values()].find((x)=>x.win===w);
  return s&&!s.isLog?s:null;
}
// A file name can hold anything, so it is quoted for the shell in this tab: sh rules would let a name with ' and $( ) in it
// run code in PowerShell (where ' is doubled, and curly quotes count as quotes) or fish (where \ escapes inside quotes).
function quotePath(tab,p){
  const sh=tab.shellName||"";
  if(/^(powershell|pwsh)/i.test(sh)) return "'"+p.replace(/['\u2018-\u201b]/g,"$&$&")+"'";
  if(/^fish/i.test(sh)) return "'"+p.replace(/[\\']/g,"\\$&")+"'";
  return shQuote(p);
}
// Typed into this one terminal only: like Send to agent it skips onData, so Cast doesn't repeat it in other shells.
function typePaths(tab,paths){
  const bad=paths.find((p)=>cleanSel(p)!==p||/[\n\t]/.test(p));
  if(bad!==undefined){ toast(ICON.warn,"Path not pasted","The name has control characters in it: "+cleanSel(bad),5000); return; }
  if(!tab.conn?.send||tab.exited){ toast(ICON.warn,"Path not pasted","This terminal is not running",4000); return; }
  const text=paths.map((p)=>quotePath(tab,p)).join(" ");
  tab.conn.send((tab.term?.modes?.bracketedPasteMode?"\x1b[200~"+text+"\x1b[201~":text)+" ");
  tab.lineBad=true;   // the footer's last command would miss this part
}
async function dropFiles(s,tab,files){
  if(!LIVE){ toast(ICON.warn,"Demo mode","Dropping files needs a backend — run termdeck locally",5000); return; }
  const big=files.find((f)=>f.size>DROP_FILE_MAX);
  if(big){ toast(ICON.warn,"File too large","\""+big.name+"\" is over 25 MB",5000); return; }
  if(files.reduce((n,f)=>n+f.size,0)>DROP_TOTAL_MAX){ toast(ICON.warn,"Too much at once","The limit is 100 MB per drop",5000); return; }
  const slow=setTimeout(()=>toast(ICON.hourglass,"Uploading",files.length===1?files[0].name:files.length+" files",3000),700);
  const paths=[]; let failed="";
  for(const f of files) try{
    const r=await fetch("/api/drop?"+new URLSearchParams({id:s.id+"-"+tab.id,name:f.name}),{method:"POST",headers:{"Content-Type":"application/octet-stream"},body:f});
    const j=await r.json().catch(()=>({}));
    if(r.ok) paths.push(j.path); else failed="\""+f.name+"\": "+(j.error||"HTTP "+r.status);
  }catch{ failed="\""+f.name+"\": the upload failed"; }
  clearTimeout(slow);
  if(failed) toast(ICON.warn,"Not uploaded",failed,6000);
  if(paths.length) typePaths(tab,paths);
}
const hasFiles=(e)=>!!e.dataTransfer?.types.includes("Files");
const hasPath=(e)=>!!e.dataTransfer?.types.includes(DROP_PATH);

document.addEventListener("dragstart",(e)=>{
  const p=e.target.closest?.(".tn[data-path]")?.dataset.path; if(!p) return;
  e.dataTransfer.setData(DROP_PATH,p); e.dataTransfer.setData("text/plain",p); e.dataTransfer.effectAllowed="copy";
});
document.addEventListener("dragover",(e)=>{
  if(!hasFiles(e)&&!hasPath(e)) return;                     // dropped text stays the browser's business
  const s=dropTarget(e); setDropWin(s?.win||null);
  if(!s&&!hasFiles(e)) return;
  e.preventDefault(); e.dataTransfer.dropEffect=s?"copy":"none";   // a file let go beside a terminal would otherwise replace the whole page
});
document.addEventListener("dragleave",(e)=>{ if(!e.relatedTarget) setDropWin(null); });
document.addEventListener("dragend",()=>setDropWin(null));
document.addEventListener("drop",(e)=>{
  setDropWin(null);
  if(!hasFiles(e)&&!hasPath(e)) return;
  const s=dropTarget(e); if(s||hasFiles(e)) e.preventDefault();
  if(!s) return;
  const tab=activeTab(s); focusWindow(s);      // now, not after the upload: by then you may be typing somewhere else
  if(hasPath(e)) return typePaths(tab,[e.dataTransfer.getData(DROP_PATH)]);
  const items=[...e.dataTransfer.items].filter((i)=>i.kind==="file");
  if(items.some((i)=>i.webkitGetAsEntry?.()?.isDirectory)){ toast(ICON.warn,"Folders can't be dropped","Drag a folder from the file tree, or drop the files in it",5000); return; }
  dropFiles(s,tab,[...e.dataTransfer.files]);
});
// An image on the clipboard. Text wins when there is both (a spreadsheet adds a picture of the cells). Capture: before xterm.
document.addEventListener("paste",(e)=>{
  const s=dropTarget(e), files=[...(e.clipboardData?.files||[])];
  if(!s||!files.length||!e.target.closest(".xterm")||!files.every((f)=>f.type.startsWith("image/"))) return;
  const text=e.clipboardData.getData("text/plain").trim();
  if(text&&text!==files.map((f)=>f.name).join("\n")) return;   // copying an image file also puts its name there
  e.preventDefault(); e.stopPropagation();
  dropFiles(s,activeTab(s),files);
},true);
// Right-click → Paste. (Ctrl+V sends ^V to the shell outside macOS, so there it is the way to paste an image.)
async function pasteClipboard(s,tab){
  let text="", image=null;
  try{
    for(const it of await navigator.clipboard.read()){        // one call for both: some browsers ask you each time
      if(it.types.includes("text/plain")) text+=await (await it.getType("text/plain")).text();
      const type=it.types.find((t)=>t.startsWith("image/")); if(type&&!image) image=await it.getType(type);
    }
  }catch{ try{ text=await navigator.clipboard.readText(); }catch{} }   // no read() here, or something in it that can't be read
  if(text) return safePaste(s,tab,text);
  if(image) return dropFiles(s,tab,[new File([image],"image."+image.type.slice(6).replace(/\W.*/,""),{type:image.type})]);
}
