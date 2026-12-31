// 会話の しつもんごとに、聞き取りが どのくらい当たるか。kiku.py test が書き出した「音の確からしさ」を、アプリと同じ計算（../ear.js の点数、talk.decide）に通す
// つかい方： node test.js index.html 声の名前(.bin/.json) [はずれを見せる数]
const fs=require('fs'), {load,turns}=require('./lines.js'), K=load(process.argv[2]), ear=require('../ear.js'); ear.setLex(JSON.parse(fs.readFileSync(__dirname+'/../ear.json','utf8')));
let seed=7; Math.random=()=>{ seed=(seed*1103515245+12345)&0x7fffffff; return seed/0x7fffffff; }; const pick=a=>a[Math.floor(Math.random()*a.length)];
const f=process.argv[3], I=JSON.parse(fs.readFileSync(f+'.json','utf8')), b=fs.readFileSync(f+'.bin'), L=new Float32Array(b.buffer,b.byteOffset,b.length/4), by={};
turns(K,1500,(q,all,k)=>all.forEach((o,i)=>{ const A=by[o.s]=by[o.s]||{}, l=A[q.q]=A[q.q]||[]; if(l.length<6) l.push([q,all,i]); }));
const T={}, W=[], add=(g,k)=>{ (T[g]=T[g]||{})[k]=(T[g][k]||0)+1; };
for(const u of I){
  const lp=L.subarray(u.o,u.o+u.T*40), go=(q,all)=>[ear.score(u.T,lp,all.map(o=>o.h))].map(r=>[K.talk.decide(r,q),r])[0];
  if(!u.w){ for(let i=0;i<6;i++){ const [q,all]=pick(Object.values(by[pick(Object.keys(by))]))[0]; add('答えでない ことば',go(q,all)[0][0]); } continue; }
  for(const k of Object.keys(by[u.s]||{}).slice(0,4)){
    const [q,all,i]=pick(by[u.s][k]), [d,r]=go(q,all), fix=typeof q.ans==='number', g=q.say?'まねして いう':fix?(q.ans===i?'答えが1つ':'答えが1つ（ちがう答えを言った）'):i<q.opts.length?'どれでもよい':'どれでもよい（カードにない答え）';
    const res=fix&&!q.say&&q.ans!==i?(d[0]==='wrong'?'ちがうと わかる':d[0]==='ok'?'まちがって通す':d[0]):d[0]==='ok'?(d[1]===i?'当たり':'ちがう答え'):d[0];
    add(g,res); if(!/当たり|ちがうと/.test(res)) W.push([g,res,u.v,u.w.join(' '),'→',d[1]===undefined?'':all[d[1]].s,'q',((r.s[i]-r.free)/r.n[i]).toFixed(1)].join(' '));
  }
}
for(const g in T){ const n=Object.values(T[g]).reduce((a,b)=>a+b,0); console.log(g.padEnd(16,'　'),String(n).padStart(5),Object.entries(T[g]).sort((a,b)=>b[1]-a[1]).map(([k,v])=>k+' '+(100*v/n).toFixed(1)+'%').join('  ')); }
console.log(W.slice(0,+process.argv[4]||0).join('\n'));
