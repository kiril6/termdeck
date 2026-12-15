// TermDeck frontend: what a script inside a terminal sends with `termdeck status | notify | ask` (#224).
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
  notifyToast(kind,icon,title,"\""+s.name+"\""+(tabShielded(s,tab)?"":": "+m.message),6000,()=>revealTab(s,tab),{s,tab,note:m.message});
}
// The terminal shows no prompt for it, so unlike an agent's request it is announced even while you watch the tab, it stays
// red when you look at the tab (clearTabAttn), and the toast leads to the queue, where the buttons are.
function scriptAsk(s,tab,ev){
  (tab.asks||(tab.asks=[])).push({script:true,reqId:ev.reqId,text:ev.detail,cmd:"",risk:"",cwd:"",canRule:false,ask:null});
  syncAsk(tab); setWaiting(s,tab,true,true); updateAgentOverview();
  notifyToast("approval",'<span class="t-appr">'+ICON.bot+"</span>","Needs approval","\""+s.name+"\" asks"+(tabShielded(s,tab)?"":": "+ev.detail),0,()=>openAgentPop(),{s,tab,note:ev.detail});
}
