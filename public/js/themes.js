// Theme files are parsed locally. Both file import and settings restore go through the same
// colour and key checks before any value reaches xterm, a swatch, or a CSS property.
"use strict";

const CUSTOM_THEME_STORE="td.themes.v1", THEME_BYTES=65536;
const ANSI_KEYS=["black","red","green","yellow","blue","magenta","cyan","white"];
const brightKey=(k)=>"bright"+k[0].toUpperCase()+k.slice(1);
function themeCheck(ok,message="Invalid theme file."){if(!ok) throw new Error(message);}
function themeColour(c){
  themeCheck(typeof c==="string"&&/^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(c),"Expected a colour like #abc or #aabbcc.");
  return c.length===4?c.replace(/[\da-f]/gi,(s)=>s+s):c;
}
function themeFields(obj,keys){
  themeCheck(obj&&typeof obj==="object"&&!Array.isArray(obj)&&Object.keys(obj).every((k)=>keys.includes(k)),"Unexpected theme fields.");
}
function normaliseTheme(t){
  themeFields(t,["name","xterm","ui","dots"]);
  themeCheck(typeof t.name==="string"&&t.name.trim()&&t.name.length<=64&&!/[<>\x00-\x1f]/.test(t.name),"Use a short, plain-text theme name.");
  themeFields(t.xterm,Object.keys(THEMES.console.xterm));
  const x={};
  for(const [k,v] of Object.entries(t.xterm)){
    // The two GitHub presets have translucent selections. Only their exact built-in
    // values may round-trip here; no transparency is allowed in CSS variables.
    const selection=k==="selectionBackground"&&[THEMES.github,THEMES.githubLight].some((a)=>a.xterm[k]===v);
    x[k]=selection?v:themeColour(v);
  }
  themeCheck(x.background&&x.foreground,"The theme needs a background and foreground.");
  const base=lum(x.background)<.18?THEMES.console:THEMES.githubLight;
  for(const k of ANSI_KEYS){x[k]??=base.xterm[k];x[brightKey(k)]??=x[k];}
  x.cursor??=x.foreground; x.cursorAccent??=x.background;
  x.selectionBackground??=themeMix(x.background,x.foreground,.25);
  const ui=deriveUI(x);
  if(t.ui!==undefined){
    themeFields(t.ui,Object.keys(THEMES.console.ui));
    for(const [k,v] of Object.entries(t.ui)) ui[k]=themeColour(v);
    const pole=lum(ui["--panel"])<.18?"#ffffff":"#000000";
    themeCheck(TEXT_SURFACES.every((k)=>contrast(ui[k],pole)>=4.5),"These interface colours do not allow readable text.");
  }
  let dots=[x.background,x.cursor,x.green,x.blue];
  if(t.dots!==undefined){
    themeCheck(Array.isArray(t.dots)&&t.dots.length===4);
    dots=t.dots.map(themeColour);
  }
  return mkT(t.name.trim(),ui,x,dots);
}
function alacrittyColours(text){
  const x={}, fields={
    primary:{background:"background",foreground:"foreground"},
    cursor:{cursor:"cursor",text:"cursorAccent"},selection:{background:"selectionBackground"}
  };
  let section="";
  for(const line of text.split(/\r?\n/)){
    // Every table ends the previous one, including nested tables and [[colors.indexed_colors]].
    if(/^\s*\[/.test(line)){
      section=line.match(/^\s*\[colors\.([\w-]+)\]\s*(?:#.*)?$/)?.[1]||"";
      continue;
    }
    const m=line.match(/^\s*(\w+)\s*=\s*(["'])(#(?:[\da-f]{3}|[\da-f]{6}))\2\s*(?:#.*)?$/i);
    if(!m)continue;   // e.g. CellBackground uses the normal fallback
    const key=m[1];
    let target;
    if(section==="normal"||section==="bright"){
      if(ANSI_KEYS.includes(key))target=section==="normal"?key:brightKey(key);
    }else if(Object.hasOwn(fields,section)&&Object.hasOwn(fields[section],key)){
      target=fields[section][key];
    }
    if(!target)continue;
    themeCheck(!Object.hasOwn(x,target),"Repeated Alacritty colour.");
    x[target]=themeColour(m[3]);
  }
  return x;
}
function itermColours(text){
  function container(node,tag){
    return node?.tagName===tag&&Array.from(node.childNodes).every((n)=>n.nodeType!==3||!n.textContent.trim());
  }
  function dict(node){
    themeCheck(container(node,"dict")&&node.children.length%2===0,"Invalid iTerm2 colour dictionary.");
    const parts=Array.from(node.children), map=new Map();
    for(let i=0;i<parts.length;i+=2){
      themeCheck(parts[i].tagName==="key"&&!parts[i].childElementCount&&!map.has(parts[i].textContent));
      map.set(parts[i].textContent,parts[i+1]);
    }
    return map;
  }
  const doc=new DOMParser().parseFromString(text,"application/xml");
  themeCheck(container(doc.documentElement,"plist")&&doc.documentElement.childElementCount===1&&!doc.querySelector("parsererror"));
  const palette=dict(doc.documentElement.firstElementChild), x={};
  const keys=["background","foreground","cursor","cursorAccent","selectionBackground",...ANSI_KEYS,...ANSI_KEYS.map(brightKey)];
  ["Background","Foreground","Cursor","Cursor Text","Selection",...Array.from({length:16},(_,i)=>"Ansi "+i)].forEach((name,i)=>{
    const key=name+" Color"; if(!palette.has(key))return;
    const parts=dict(palette.get(key));
    x[keys[i]]="#"+["Red","Green","Blue"].map((c)=>{
      const value=parts.get(c+" Component"), n=Number(value?.textContent);
      themeCheck(value?.tagName==="real"&&!value.childElementCount&&n>=0&&n<=1&&
        /^(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value.textContent.trim()),"Expected iTerm2 RGB components from 0 to 1.");
      return Math.round(n*255).toString(16).padStart(2,"0");
    }).join("");
  });
  return x;
}
function parseTheme(text,name){
  text=text.trim();
  if(text.startsWith("{"))return normaliseTheme(JSON.parse(text));
  return normaliseTheme({name,xterm:text.startsWith("<")?itermColours(text):alacrittyColours(text)});
}
function customThemes(text,{skipInvalid=false}={}){
  const data=JSON.parse(text);
  themeCheck(data&&typeof data==="object"&&!Array.isArray(data));
  const custom={};
  for(const [id,t] of Object.entries(data)){
    try{
      themeCheck(/^custom:[a-z0-9-]{1,80}$/.test(id));
      custom[id]=normaliseTheme(t);
    }catch(e){if(!skipInvalid)throw e;}
  }
  return custom;
}
function saveThemes(custom){
  try{localStorage.setItem(CUSTOM_THEME_STORE,JSON.stringify(custom));}
  catch{throw new Error("This browser could not save the themes.");}
}
function themeError(message){
  openThemePop(null,themeBtn);
  document.getElementById("theme-error").textContent=message;
}
function exportTheme(){
  const t=THEMES[defaultThemeId];
  downloadFile("termdeck-theme.json",JSON.stringify(t,null,2)+"\n","application/json");
}
function importTheme(){
  const input=el("input"); input.type="file";
  input.addEventListener("change",async()=>{
    const file=input.files[0]; if(!file)return;
    try{
      themeCheck(file.size<=THEME_BYTES,"Choose a theme file no larger than 64 KiB.");
      // Clean only the filename fallback. Keep JSON names strict and avoid half a surrogate pair.
      const name=file.name.replace(/\.[^.]+$/,"").replace(/[<>\x00-\x1f]/g,"").trim().slice(0,64).replace(/[\uD800-\uDBFF]$/,"")||"Imported theme";
      const t=parseTheme(await file.text(),name);
      const base="custom:"+(t.name.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"")||"theme");
      let id=base;
      for(let n=2;THEMES[id];n++)id=base+"-"+n;
      const next={...installedThemes,[id]:t};
      saveThemes(next);
      installedThemes=next; THEMES[id]=t; THEME_ORDER.unshift(id);
      setGlobalTheme(id); openThemePop(null,themeBtn);
      themeGrid.scrollTop=0;
    }catch(e){themeError(e instanceof SyntaxError?"Invalid theme JSON.":e.message);}
  });
  input.click();
}
async function deleteTheme(id){
  if(!installedThemes[id]||!await confirmModal("Delete theme “"+THEMES[id].name+"”?","Delete",true))return;
  const next={...installedThemes}; delete next[id];
  try{saveThemes(next);}catch(e){themeError(e.message);return;}
  if(defaultThemeId===id)setGlobalTheme("console");
  sessions.forEach((s)=>{if(s.themeId===id)setSessionTheme(s,null);});
  installedThemes=next; delete THEMES[id]; THEME_ORDER.splice(THEME_ORDER.indexOf(id),1);
  renderThemeGrid(themeSearch.value.trim());
  if(themePop.classList.contains("open"))themeSearch.focus();else themeBtn.focus();
}
