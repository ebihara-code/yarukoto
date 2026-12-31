// アプリが読み上げる文を、もれなく集める。check.js（声がそろっているかの点検）と make.py（足りない声を作る）が使う。公開ページでは使わない。
// つかい方： node eigo/voice/list.js eigo/index.html   → {文:[組,種類]} を JSON で書き出す
//   組：voice/ のファイル名。種類：声の作り方（make.py の MAKE）
const fs=require('fs');
function load(file){
  const html=fs.readFileSync(file,'utf8');
  new Function(html.match(/<script id="logic">([\s\S]*?)<\/script>/)[1])();
  new Function(html.match(/<script id="talk-logic">([\s\S]*?)<\/script>/)[1])();
  return {K:globalThis.EG,html};
}
function list(K,html,N){
  const out={}, add=(t,pack,kind)=>{ if(!out[t]) out[t]=[pack,kind]; };
  const words=K.W.map(x=>x.en), isWord=t=>words.includes(t);
  // 出題は手で並べず、アプリの出題のきまりで たくさん作って集める（計算は、50＋40＝90 のようにめったに出ない組があるので、多めに作る）
  const said={}; for(const t of K.TYPES){ said[t]=new Set(); for(const lv of [1,2,3]) for(let i=0;i<(N||(t==='math'?300000:20000));i++){ const q=K.GEN[t](lv); if(q){ q.say.forEach(p=>said[t].add(p[0]+':'+p[1])); said[t].add('en:'+q.after); } } }
  const each=(ts,f)=>ts.forEach(t=>said[t].forEach(s=>f(s.slice(3),s.slice(0,2))));
  // ほめことば など（画面のスクリプトから取る）
  const praise=JSON.parse(html.match(/var PRAISE=(\[[^\]]*\]);/)[1].replace(/'/g,'"'));
  const fixed=[...html.matchAll(/speak\(\[\['en','([^']+)'\]\]\)/g)].map(m=>m[1]);
  praise.concat(fixed).forEach(t=>add(t,'common','praise'));
  each(K.TYPES,(t,lg)=>{ if(lg==='ja') add(t,'ja','ja'); });
  for(const c of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') add(c,'abc','letter');
  each(['next'],(t,lg)=>{ if(lg==='en') add(t,'abc','seq'); });
  each(['spell'],t=>{ if(/^[A-Z],/.test(t)) add(t,'abc','spell'); });
  each(['num'],t=>add(t,'num','word'));
  words.forEach(t=>add(t,'word','word'));
  K.STK.forEach(k=>{ add(k.en,'sticker','word'); add(k.en2,'sticker','word'); });
  each(['math'],t=>{   // 計算の文は3つに分けて持つ（index.html の clipsOf とおなじ分け方）
    const m=/^(\S+) (plus|minus|times) (\S+)(?: is (\S+))?$/.exec(t);
    add(m[1]+' …','math','math'); add(m[2]+' '+m[3],'math','math'); if(m[4]) add('is '+m[4],'math','math');
  });
  each(['phrase'],t=>add(t,'phrase','sent'));
  each(['clock','nextnum'],t=>add(t,'num',/ /.test(t)?'sent':'word'));
  each(K.TYPES.filter(t=>t!=='math'),(t,lg)=>{ if(lg==='en') add(t,'talk',/ /.test(t)&&!isWord(t)?'sent':'word'); });
  // はなす（会話）：ふくろうの ことば・へんじ（line）、答えの お手本（sent）、聞きかえす ことば（画面のスクリプトの say(['…'）から取る）
  const chat=(t,kind)=>{ if(!K.clipsOf(t,out)) add(t,'chat',kind); }, t0=new Date(2026,0,1);
  const own=new Set(), owl=new Set([...html.matchAll(/\bsay\(\['([^']+)'\]/g)].map(m=>m[1]));
  for(const ty of K.TALKS.concat('mix')) for(const lv of [1,2,3]) for(let i=0;i<4000;i++)
    for(const q of K.talk.make(ty,lv,new Date(t0.getTime()+i*7.3*3600e3)).turns){ owl.add(q.q); for(const o of q.opts.concat(q.more||[])){ own.add(o.m||o.s); o.r.forEach(r=>owl.add(r)); } }
  [...own].sort().forEach(t=>chat(t,'sent')); [...owl].sort().forEach(t=>chat(t,'line'));
  return out;
}
module.exports={load,list};
if(require.main===module){ const a=load(process.argv[2]); process.stdout.write(JSON.stringify(list(a.K,a.html,+process.argv[3]||0))); }
