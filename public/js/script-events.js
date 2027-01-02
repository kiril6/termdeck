// TermDeck frontend: what a script inside a terminal sends with `termdeck status | notify | ask` (#224), and the
// notifications any program asks its terminal for with an escape sequence (#353), and the session name an agent puts in the title (#285).
// One of the classic scripts in public/js/, loaded in order by index.html and sharing one global scope.
"use strict";

// None of this marks the tab as an agent: a plain shell stays a plain shell. All text is the script's own: textContent only.
const tabLabel=(tab)=>[tab.labels?.label,tab.labels?.phase].filter(Boolean).join(" · ");
const scriptAsking=(tab)=>!!tab.asks?.some((a)=>a.script);
function setLabels(s,tab,labels){
  tab.labels=labels; updateCmdBadges(s); updateAgentOverview();
}
function scriptNotify(s,tab,m){
  const [kind,icon,title]=m.level==="done"?["done",ICON.check,"Done"]:["waiting",ICON.bell,m.level==="failed"?"Failed":"Waiting on you"];   // the snooze summary counts a failure as waiting on you
  const ends=m.level==="done"&&tab.loop; if(ends) loopEnd(s,tab);   // #233
  notifyToast(kind,icon,ends?"Done, loop ended":title,"\""+s.name+"\""+(tabShielded(s,tab)?"":": "+m.message),6000,()=>revealTab(s,tab),{s,tab,note:m.message});
}
// The terminal shows no prompt for it, so unlike an agent's request it is announced even while you watch the tab, it stays
// red when you look at the tab (clearTabAttn), and the toast leads to the queue, where the buttons are.
function scriptAsk(s,tab,ev){
  (tab.asks||(tab.asks=[])).push({script:true,reqId:ev.reqId,text:ev.detail,cmd:"",risk:"",cwd:"",canRule:false,ask:null});
  syncAsk(tab); setWaiting(s,tab,true,true); updateAgentOverview();
  notifyToast("approval",'<span class="t-appr">'+ICON.bot+"</span>","Needs approval","\""+s.name+"\" asks"+(tabShielded(s,tab)?"":": "+ev.detail),0,()=>openAgentPop(),{s,tab,note:ev.detail});
}

// ── OSC 9 / 99 / 777 (#353) ─────────────────────────────────────────────────
// Printed text can contain these, a `cat`'d file too: the toast's title and icon are ours, its text is cleaned, cut and
// shown as text, and it never changes a tab's state. Under tmux only sequences wrapped for tmux arrive.
const OSC_NOTE_MS=5000, OSC_NOTE_MAX=200;
const OSC_NOTE_RE=/\x1b\](?:9|99|777);[^\x07\x1b]*\x07/g;   // the BEL that ends one is not a bell: the command isn't done
function oscNotify(s,tab,title,body){
  const text=[title,body].map((x)=>(x||"").slice(0,2000).replace(/[\p{Cc}\p{Cf}\s]+/gu," ").trim()).filter(Boolean).join(": ").slice(0,OSC_NOTE_MAX);
  // muteReplies: this is the replayed buffer. evt: the agent's hooks already tell us, with more detail.
  if(!text||tab.muteReplies||tab.evt||Date.now()-(tab.noteAt||0)<OSC_NOTE_MS) return;
  tab.noteAt=Date.now();
  const src={s,tab,note:text};
  if(watchingTab(s,tab)) recordNotice("note","Notification",src);   // in the history, already read
  else notifyToast("note",ICON.bell,"Notification","\""+s.name+"\""+(tabShielded(s,tab)?"":": "+text),6000,()=>revealTab(s,tab),src);
}
// ── An agent's session name on its tab (#285) ───────────────────────────────
// Claude Code's terminal title is "✳ <session name>" (a braille spinner may stand in for the star while it works) and is
// emptied when it exits. Other CLIs put a status or the folder there, so only this form counts. A name you gave the tab wins.
const tabName=(tab)=>tab.title&&/^tab \d+$/.test(tab.name)?tab.title:tab.name||"tab";
function agentTitle(s,tab,title){
  if(/^[\u2800-\u28ff] /.test(title)) return;
  const name=/^\u2733\ufe0f? (.+)$/su.exec(title)?.[1].replace(/[\p{Cc}\p{Cf}\s]+/gu," ").trim()||"";
  setTabTitle(s,tab,name==="Claude Code"?"":[...name].slice(0,60).join(""));   // the title before the session has a name
}
function setTabTitle(s,tab,name){
  if(name===(tab.title||"")) return;
  tab.title=name; showTabName(s,tab);
}
function showTabName(s,tab){
  const n=tabName(tab);
  if(!tab.wtName.isContentEditable) tab.wtName.textContent=n;
  setTabTip(s,tab);
  updTabEdges(s.wtabsTrack); showChipName(s); updateAgentOverview();
}
// A tab's tooltip: how to rename it, and the sub-agents running in it (#230). What they do is content: not under the shield.
function setTabTip(s,tab){
  const n=tabName(tab), subs=subsText(tab);
  tab.wtName.title=(n===tab.name?"Double-click to rename":n+" \u00b7 named by the agent \u00b7 double-click to rename")+(subs?"\n"+subs+(tabShielded(s,tab)?"":"\n"+subsTip(tab)):"");
}
function showChipName(s){
  const t=activeTab(s), auto=!!t?.title&&tabName(t)===t.title;
  s.cname.textContent=s.name+(auto?" \u00b7 "+t.title:""); s.cname.title=auto?s.cname.textContent:"";
}
function wireOscNotify(s,tab){
  const on=(code,fn)=>tab.term.parser.registerOscHandler(code,(d)=>{fn(d); return true;});
  on(9,(d)=>{if(!/^\d+(?:;|$)/.test(d)) oscNotify(s,tab,"",d);});   // 9;<number> is something else: 9;4 progress, 9;9 folder
  on(777,(d)=>{const [cmd,title,...body]=d.split(";"); if(cmd==="notify") oscNotify(s,tab,title,body.join(";"));});
  // 99 (kitty) is `key=value:… ; text` and may come in parts: d=0 means more follows, p says which part, e=1 is base64.
  let part={};
  on(99,(d)=>{
    const at=d.indexOf(";"); if(at<0) return;
    const k=Object.fromEntries(d.slice(0,at).split(":").map((x)=>[x.slice(0,x.indexOf("=")),x.slice(x.indexOf("=")+1)]));
    const id=k.i||"", p=k.p||"title"; let text=d.slice(at+1);
    if(part.id!==id) part={id,title:"",body:""};
    if(p==="title"||p==="body"){
      if(k.e==="1") try{text=new TextDecoder().decode(Uint8Array.from(atob(text),(c)=>c.charCodeAt(0)));}catch{text="";}
      part[p]=(part[p]+text).slice(0,2000);
    }
    if(k.d!=="0"){const {title,body}=part; part={}; oscNotify(s,tab,title,body);}
  });
}
