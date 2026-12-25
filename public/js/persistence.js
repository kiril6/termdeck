// TermDeck frontend: saving and restoring state, settings export / import, named layouts, the demo shell.
// One of the classic scripts in public/js/, loaded in order by index.html and sharing one global scope.
"use strict";

/* ════════════════════════════════════════════════
   PERSISTENCE
   ════════════════════════════════════════════════ */
function scheduleSave(){updateGlueUI();clearTimeout(saveTimer);saveTimer=setTimeout(saveState,300);}
function serializeSession(s){const st=s.win.style;
        return{id:s.id,project:s.project,name:s.name,cwd:s.cwd,themeId:s.themeId||null,fx:typeof s.fx==="boolean"?s.fx:null,isLog:s.isLog||false,
               left:st.left,top:st.top,width:st.width,height:st.height,
               activeTabId:s.activeTabId,minimized:s.minimized,maximized:s.maximized,prevRect:s.prevRect,glue:s.glue||null,
               // agent tag + resume command persist (resume only fires on a fresh shell, see agentRun); the launch cmd deliberately does NOT, so it can't re-fire
               tabs:s.tabs.map((t)=>({id:t.id,name:t.name,cwd:t.cwd||"",agent:!!t.agent,shell:t.shell||"",resume:t.resume||"",rtpl:t.rtpl||"",shield:!!t.shield,noVeil:!!t.noVeil}))};
}
function serializeState(){
    return {activeProject,
      projects:projectOrder.map((pid)=>({id:pid,name:projects.get(pid).name,root:projects.get(pid).root||null,repo:projects.get(pid).repo||null,base:projects.get(pid).base||null,baseBranch:projects.get(pid).baseBranch||null,launchedAt:projects.get(pid).launchedAt||null,lastCwd:projects.get(pid).lastCwd||null,shield:!!projects.get(pid).shield})),
      sessions:order.map((id)=>sessions.get(id)).filter(Boolean).map(serializeSession)};
}
let saveFailed=false;
function saveState(){
  if(!instanceActive) return;   // passive tab: never write — would clobber the active tab's layout
  try{ localStorage.setItem(STORE,JSON.stringify(serializeState())); saveFailed=false; }
  catch(e){   // full or blocked storage: the layout would be lost on reload — say so once (again only after a save worked)
    if(!saveFailed) toast(ICON.warn,"Layout not saved","This browser refused to store it ("+(e.name||"error")+"). Free some site storage or leave private mode.",0);
    saveFailed=true;
  }
}
// Saved state can be valid JSON of the wrong shape (a hand edit, another app on this port, a damaged layouts.json).
// Checked up front, not try/catch around applyState: undoing a half-built workspace would mean ending its shells (#305).
// Bad entries and non-text fields are dropped; null = nothing usable.
function cleanState(d){
  if(!d||!Array.isArray(d.sessions))return null;
  let dropped=false;
  const objects=(a)=>{if(a==null)return []; const ok=Array.isArray(a)?a.filter((x)=>x&&typeof x==="object"):[]; if(ok.length!==a.length)dropped=true; return ok;};
  const text=(o,keys)=>{const c={...o}; keys.forEach((k)=>{if(c[k]!=null&&typeof c[k]!=="string"){delete c[k];dropped=true;}}); return c;};
  const state={...d,
    projects:objects(d.projects).map((p)=>text(p,["id","name","root","repo","base","baseBranch","lastCwd"])),
    sessions:objects(d.sessions).map((s)=>({...text(s,["id","project","name","cwd","left","top","width","height","glue"]),tabs:objects(s.tabs).map((t)=>text(t,["id","name","cwd","shell","resume","rtpl"]))}))};
  return {state,dropped};
}
function restoreState(){
  let raw=null;try{raw=localStorage.getItem(STORE);}catch{}
  if(!raw||raw==="null")return false;
  let c=null;try{c=cleanState(JSON.parse(raw));}catch{}
  if(!c||c.dropped){   // the next save overwrites it, so keep a copy
    try{localStorage.setItem(STORE+".bad",raw);}catch{}
    toast(ICON.warn,"Saved layout was damaged",(c?"Unreadable parts were skipped.":"Starting fresh.")+" A copy is in this browser's storage as "+STORE+".bad",0);
  }
  if(!c)return false;
  applyState(c.state);
  return true;
}
function applyState(data){
  if(data.projects?.length) data.projects.forEach((p)=>{addProject(p.name,p.id,true); const pr=projects.get(p.id); if(pr){if(p.root)pr.root=p.root; if(p.repo)pr.repo=p.repo; if(p.base)pr.base=p.base; if(p.baseBranch)pr.baseBranch=p.baseBranch; if(p.launchedAt)pr.launchedAt=p.launchedAt; if(p.shield)pr.shield=true; if(p.lastCwd)pr.lastCwd=p.lastCwd;}});
  else addProject("default",null,true);
  activeProject=projects.has(data.activeProject)?data.activeProject:projectOrder[0];
  syncProjectSelection();
  if(data.sessions?.length) data.sessions.forEach((d)=>createSession(d));
  updateProjCounts(); updateProjectAttention(); updateAgentOverview(); updateGlueUI();
  hint.style.display=[...sessions.values()].some((s)=>s.project===activeProject&&!s.minimized)?"none":"";
}

/* ── Settings export / import: one JSON file with the preferences kept in this browser — theme, terminal font,
   scrollback, snippets, SSH hosts, AI CLI presets, pets, Matrix rain / privacy shield, and the tree / overview toggles. Not the window layout (that is
   Save layout as…) and nothing per-tab (lock, caches, usage, the tour). Import merges key by key, then reloads; the
   terminals reconnect. ── */
const settingsKeys=()=>[THEME_STORE,CUSTOM_THEME_STORE,FONT_STORE,SCROLLBACK_STORE,SNIP_STORE,SSH_STORE,AICLI_STORE,PETS_STORE,MX_STORE,TREE_HIDDEN_STORE,TREE_FOLLOW_STORE,OV_FILTER_STORE];
function exportSettings(){
  const settings={};
  for(const k of settingsKeys()){
    try{
      const v=localStorage.getItem(k); if(v===null)continue;
      // Leave storage untouched, but don't copy a discarded theme into a backup that can't be imported.
      settings[k]=k===CUSTOM_THEME_STORE?JSON.stringify(customThemes(v,{skipInvalid:true})):v;
    }catch{}
  }
  downloadFile("termdeck-settings.json",JSON.stringify({termdeck:"settings",version:1,exportedAt:new Date().toISOString(),settings},null,2)+"\n","application/json");
  toast(ICON.check,"Settings exported",Object.keys(settings).length+" setting"+(Object.keys(settings).length===1?"":"s")+" \u00b7 termdeck-settings.json");
}
// Only known keys with string values are taken from the file; each store re-validates its own value when it is read.
function parseSettingsFile(text){
  const j=JSON.parse(text);
  if(!j||j.termdeck!=="settings"||!j.settings||typeof j.settings!=="object") throw new Error("not a termdeck settings file");
  if(j.version!==1) throw new Error("made by a newer termdeck \u2014 update this one first");
  const allowed=new Set(settingsKeys());
  const entries=Object.entries(j.settings).filter(([k,v])=>allowed.has(k)&&typeof v==="string");
  if(!entries.length) throw new Error("it holds no settings");
  for(const entry of entries)if(entry[0]===CUSTOM_THEME_STORE)entry[1]=JSON.stringify(customThemes(entry[1]));
  return entries;
}
function importSettings(){
  const inp=el("input"); inp.type="file"; inp.accept=".json,application/json";
  inp.addEventListener("change",async()=>{
    const f=inp.files&&inp.files[0]; if(!f) return;
    let entries;
    try{ if(f.size>2e6) throw new Error("larger than 2 MB"); entries=parseSettingsFile(await f.text()); }
    catch(e){ toast(ICON.warn,"Settings not imported",f.name+": "+(e instanceof SyntaxError?"not valid JSON":e.message),5000); return; }
    const ok=await confirmModal("Import "+entries.length+" setting"+(entries.length===1?"":"s")+" from \u201c"+f.name+"\u201d, replacing the same ones in this browser? Snippets and AI CLI presets run commands when you use them \u2014 import only a file you trust. The page then reloads; your terminals reconnect.","Import");
    if(!ok) return;
    const undo=[];
    try{
      for(const [k,v] of entries){
        const old=localStorage.getItem(k);
        localStorage.setItem(k,v);
        undo.push([k,old]);
      }
      localStorage.removeItem("td.themevars.v1");   // the colour cache belongs to the old theme
    }catch(e){
      // Undo successful writes in reverse so each previous value fits the same storage quota.
      let restored=true;
      for(const [k,old] of undo.reverse()){
        try{ if(old===null)localStorage.removeItem(k); else localStorage.setItem(k,old); }
        catch{restored=false;}
      }
      toast(ICON.warn,restored?"Settings not imported":"Some settings may have changed","This browser refused to store them ("+(e.name||"error")+").",5000);
      return;
    }
    selfReload=true; location.reload();
  });
  inp.click();
}

/* ── Named layouts (#17): save the whole workspace under a name, restore it later. Live: ~/.termdeck/layouts.json via
   /api/layouts; demo: localStorage. A snapshot is layout only (projects, windows, tabs, roots, cwds) — never running
   processes — and carries no agent/resume commands, so restoring can never launch an agent by itself. ── */
const LAYOUTS_LS="td.layouts.v1";
const lsLayouts=()=>{try{const a=JSON.parse(localStorage.getItem(LAYOUTS_LS));return Array.isArray(a)?a:[];}catch{return [];}};
const layoutMeta=(l)=>({id:l.id,name:l.name,savedAt:l.savedAt,projects:l.data.projects?.length||0,windows:l.data.sessions?.length||0});
async function layoutFetch(url,opt){
  const r=await fetch(url,opt); const j=await r.json().catch(()=>({}));
  if(!r.ok) throw new Error(j.error||("HTTP "+r.status)); return j;
}
const layoutsApi={
  list:async()=>LIVE?layoutFetch("/api/layouts"):lsLayouts().map(layoutMeta).sort((a,b)=>b.savedAt-a.savedAt),
  get:async(id)=>LIVE?layoutFetch("/api/layouts/"+encodeURIComponent(id)):lsLayouts().find((l)=>l.id===id),
  del:async(id)=>LIVE?layoutFetch("/api/layouts/"+encodeURIComponent(id),{method:"DELETE"}):localStorage.setItem(LAYOUTS_LS,JSON.stringify(lsLayouts().filter((l)=>l.id!==id))),
  save:async(name,data)=>{
    if(LIVE) return layoutFetch("/api/layouts",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({name,data})});
    const all=lsLayouts(), key=name.toLowerCase(); let l=all.find((x)=>x.name.toLowerCase()===key);
    if(!l){l={id:newId("l")};all.push(l);} Object.assign(l,{name:name.slice(0,60),savedAt:Date.now(),data});
    localStorage.setItem(LAYOUTS_LS,JSON.stringify(all)); return layoutMeta(l);
  },
};
const plainTab=(t)=>({...t,agent:false,resume:"",rtpl:""});   // a shell only: opening it runs nothing
function layoutSnapshot(){
  const d=serializeState();
  d.sessions.forEach((s)=>{s.tabs=s.tabs.map(plainTab);});
  return d;
}
/* ── Reopen closed window (#384): the last windows you closed, layout only, with new shells. In memory, so a reload forgets them. ── */
const CLOSED_MAX=10, closedWindows=[];
function rememberClosed(s){closedWindows.push(serializeSession(s)); if(closedWindows.length>CLOSED_MAX) closedWindows.shift();}
function reopenClosedWindow(){
  const d=closedWindows.at(-1);
  if(!d){toast(ICON.log,"No closed window to reopen","Only windows you closed since this page loaded can be reopened.",3500);return;}
  const project=projects.has(d.project)?d.project:activeProject;
  if([...sessions.values()].filter((x)=>x.project===project).length>=MAX_TERMS){toast(ICON.warn,"Limit reached","Max "+MAX_TERMS+" terminals per project");return;}
  closedWindows.pop();
  if(project!==activeProject) switchProject(project);
  const s=createSession({...d,id:newId("s"),project,minimized:false,glue:null,tabs:d.tabs.map(plainTab)});   // a fresh id = fresh shells
  const agents=LIVE?s.tabs.map((tab,i)=>({tab,was:d.tabs[i]})).filter(({was})=>was.agent&&was.resume):[];
  if(agents.length) offerResume(s,agents);
  else toast(ICON.check,"Window reopened","\u201c"+s.name+"\u201d has the same place and folders, with new shells.",3500);
}
// The resume command is typed only on a click, and only at an untouched prompt: never into a program you started meanwhile.
function offerResume(s,agents){
  const many=agents.length>1;
  toast(ICON.terminal,"Window reopened with new shells","Click to resume the agent"+(many?"s":"")+" in \u201c"+s.name+"\u201d.",15000,()=>{
    const later=agents.filter(({tab,was})=>{
      if(!sessions.has(s.id)||!s.tabs.includes(tab)||tab.agent) return false;
      if(tab.status!=="live"||tab.line||running.has(s.id+tab.id)||fullScreen(tab)) return true;
      Object.assign(tab,{agent:true,resume:was.resume,rtpl:was.rtpl}); tab.conn.send(was.resume+"\r");
      return false;
    });
    updateAgentOverview(); scheduleSave();
    if(later.length) offerResume(s,later); else revealWindow(s);
  });
}
async function saveLayoutAs(){
  const v=await inputModal("Save layout",[{key:"name",label:"Name (saving under an existing name replaces it)",placeholder:"e.g. review day"}],"Save");
  if(!v||!v.name) return;
  try{
    const dup=(await layoutsApi.list()).find((l)=>l.name.toLowerCase()===v.name.toLowerCase());
    if(dup&&!(await confirmModal("Replace the saved layout “"+dup.name+"”?","Replace",true))) return;
    const m=await layoutsApi.save(v.name,layoutSnapshot());
    toast(ICON.check,"Layout saved",m.name+" · "+m.windows+" window"+(m.windows===1?"":"s")+(LIVE?"":" (this browser only)"),2600);
  }catch(e){toast(ICON.warn,"Couldn't save layout",e.message,3500);}
}
async function restoreLayout(id){
  let l; try{l=await layoutsApi.get(id);}catch(e){toast(ICON.warn,"Couldn't load layout",e.message,3500);return;}
  const c=l&&cleanState(l.data);
  if(!c){toast(ICON.warn,"Couldn't restore layout","The saved layout is damaged. Nothing was changed.",3500);return;}   // before any window is closed
  const n=sessions.size;
  if(n&&!(await confirmModal("Restore “"+l.name+"”? The "+n+" open window"+(n===1?"":"s")+" will be closed and replaced by new shells in the saved folders.","Restore",true))) return;
  const data=JSON.parse(JSON.stringify(c.state)), ids=new Map();
  data.sessions.forEach((d)=>{const nid=newId(); ids.set(d.id,nid); d.id=nid;});   // fresh ids → fresh tmux sessions, never a clash with a live one
  data.sessions.forEach((d)=>{d.glue=d.glue&&ids.get(d.glue)||null;});
  [...sessions.values()].forEach((s)=>closeSession(s,true));
  projectOrder.forEach((pid)=>{const p=projects.get(pid); if(p&&p.tab)p.tab.remove(); projects.delete(pid);}); projectOrder=[];
  applyState(data); syncMoveBtns(); treeRoot=null; treeLastRoot=null; refreshTree(); scheduleSave();
  toast(ICON.check,"Layout restored",l.name,2400);
}
async function openLayouts(){
  let list; try{list=await layoutsApi.list();}catch(e){toast(ICON.warn,"Couldn't load layouts",e.message,3500);return;}
  if(!list.length){toast(ICON.log,"No saved layouts","Palette → Save layout as…",2800);return;}
  closeModals("layouts");
  const o=el("div"); o.style.cssText="position:fixed;inset:0;z-index:9998;display:flex;align-items:center;justify-content:center;background:rgba(4,7,11,.6);backdrop-filter:blur(3px);padding:24px";
  const card=el("div"); card.style.cssText="max-width:480px;width:100%;max-height:70vh;overflow:auto;background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:18px 20px;color:var(--text);font:13px/1.5 system-ui,sans-serif;box-shadow:0 18px 50px rgba(0,0,0,.5)";
  const h=el("div"); h.textContent="Restore layout"; h.style.cssText="font-weight:600;margin-bottom:10px"; card.append(h);
  const close=()=>{o.remove();document.removeEventListener("keydown",onKey);};
  const onKey=(e)=>{if(e.key==="Escape"){e.stopPropagation();close();}};
  list.forEach((m)=>{
    const row=el("div","lay-row");
    const t=el("span","lay-name"); t.textContent=m.name;
    const meta=el("span","lay-meta"); meta.textContent=m.projects+" project"+(m.projects===1?"":"s")+" · "+m.windows+" window"+(m.windows===1?"":"s")+" · "+new Date(m.savedAt).toLocaleString([],{dateStyle:"medium",timeStyle:"short"});
    const del=el("button","lay-del"); del.innerHTML=ICON.x; del.title="Delete layout"; del.setAttribute("aria-label","Delete layout "+m.name);
    del.addEventListener("click",async(e)=>{e.stopPropagation(); if(!(await confirmModal("Delete the saved layout “"+m.name+"”?","Delete",true)))return;
      try{await layoutsApi.del(m.id);}catch(err){toast(ICON.warn,"Couldn't delete",err.message,3000);return;}
      // A slow reply can arrive after the confirmation has already returned focus to this row.
      const held=row.contains(document.activeElement);
      row.remove();
      if(!card.querySelector(".lay-row")) close();
      else if(held){o.tabIndex=-1; o.focus();}   // match dialogClosed: Enter must not restore a different layout
    });
    row.addEventListener("click",()=>{close(); restoreLayout(m.id);});
    row.tabIndex=0; row.setAttribute("role","button");   // keyboard: Tab to a layout, Enter/Space restores it
    row.addEventListener("keydown",(e)=>{if((e.key==="Enter"||e.key===" ")&&e.target===row){e.preventDefault(); row.click();}});
    row.append(t,meta,del); card.append(row);
  });
  o.addEventListener("mousedown",(e)=>{if(e.target===o)close();});
  o.append(card); asDialog(o,"Restore layout"); document.body.append(o); document.addEventListener("keydown",onKey);
}

/* ════════════════════════════════════════════════
   DEMO SHELL
   ════════════════════════════════════════════════ */
function demoShell(tab, term, isLog){
  const prompt="\x1b[38;2;79;214;190m\u27a1\x1b[0m \x1b[38;2;90;169;230m~\x1b[0m ";
  if(isLog){
    term.write("\x1b[2mLog panel \u2014 demo mode\x1b[0m\r\n\x1b[2mStreaming output would appear here in live mode.\x1b[0m\r\n\r\n");
    let i=0;
    const iv=setInterval(()=>{
      if(!tab||tab.closedByUser){clearInterval(iv);return;}
      term.write("\x1b[2m["+new Date().toLocaleTimeString()+"] log entry "+(++i)+"\x1b[0m\r\n");
    },2000);
    return{send:()=>{},resize:()=>{},close:()=>clearInterval(iv),kill:()=>clearInterval(iv)};
  }
  let line="";
  ["\x1b[2mTermDeck \u2014 demo shell\x1b[0m","\x1b[2mRun the Node server for real shells.\x1b[0m","\x1b[2mCommands: help, echo, date, whoami, ls, pwd, clear\x1b[0m",""].forEach((l)=>term.write(l+"\r\n"));
  term.write(prompt);
  function run(cmd){
    const[c,...rest]=cmd.trim().split(/\s+/);const arg=rest.join(" ");
    switch(c){case"":break;case"help":term.write("commands: help, echo, date, whoami, ls, pwd, clear\r\n");break;case"echo":term.write(arg+"\r\n");break;case"date":term.write(new Date().toString()+"\r\n");break;case"whoami":term.write("guest\r\n");break;case"pwd":term.write("/home/guest\r\n");break;case"ls":term.write("\x1b[38;2;79;214;190msrc  public  node_modules\x1b[0m  package.json  .env\r\n");break;case"clear":term.write("\x1b[2J\x1b[H");return;default:term.write("\x1b[38;2;224;101;95m"+c+": command not found\x1b[0m\r\n");}
  }
  return{
    send:(d)=>{for(const ch of d){if(ch==="\r"){term.write("\r\n");run(line);line="";term.write(prompt);}else if(ch==="\x7f"){if(line){line=line.slice(0,-1);term.write("\b \b");}}else if(ch==="\x03"){term.write("^C\r\n");line="";term.write(prompt);}else if(ch>=" "){line+=ch;term.write(ch);}}},
    resize:()=>{},close:()=>{},kill:()=>{},
  };
}
