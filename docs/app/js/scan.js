// TermDeck frontend: line matching for "Search all output" (#228).
// One of the classic scripts in public/js/, and also the Web Worker that output-search.js starts for regular expressions:
// a pattern can run for hours on one line, and only a worker can be stopped without freezing the page.
"use strict";

// One hit per line, newest first: {total, hits:[[line, start, length], …]} with at most `max` hits. `re` needs the g flag.
function scanLines(lines,re,max){
  const hits=[]; let total=0;
  for(let i=lines.length-1;i>=0;i--){
    let m; re.lastIndex=0;
    while((m=re.exec(lines[i]))&&!m[0]) re.lastIndex++;   // an empty match (`x*`) finds nothing anyone can see
    if(m){total++; if(hits.length<max) hits.push([i,m.index,m[0].length]);}
  }
  return {total,hits};
}
if(typeof document==="undefined") self.onmessage=(e)=>self.postMessage(scanLines(e.data.lines,e.data.re,e.data.max));
