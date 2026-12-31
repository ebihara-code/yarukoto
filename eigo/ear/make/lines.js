// 会話の中身（../../index.html の talk-logic）から、こどもが言う答えを ぜんぶ集める。kiku.py と test.js が使う
// つかい方： node lines.js index.html   → {model:[[文,型]…], sets:[[しつもん,[型…]]…]} を JSON で書き出す
const fs=require('fs');
function load(file){ const h=fs.readFileSync(file,'utf8'); for(const id of ['logic','talk-logic']) new Function(h.match(new RegExp('<script id="'+id+'">([\\s\\S]*?)</script>'))[1])(); return globalThis.EG; }
function turns(K,n,f){ for(const t of K.TALKS.concat('mix')) for(const lv of [1,2,3]) for(let i=0;i<n;i++) for(const q of K.talk.make(t,lv,new Date(Date.UTC(2026,0,1)+i*9.7*3600e3)).turns) if(!q.free) f(q,q.opts.concat(q.more||[]),t+lv); }
module.exports={load,turns};
if(require.main===module){
  const K=load(process.argv[2]), model=new Map(), sets=new Map();
  turns(K,3000,(q,all,k)=>{ k+='|'+q.q; if(!sets.has(k)) sets.set(k,new Set()); for(const o of all){ model.set(o.s+'|'+o.h,[o.s,o.h]); sets.get(k).add(o.h); } });
  process.stdout.write(JSON.stringify({model:[...model.values()].sort(),sets:[...sets].map(([k,v])=>[k,[...v]])}));
}
