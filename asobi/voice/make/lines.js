// アプリの中の「読み上げる文」と、そのもとになる語の表を書き出す（make.py が使う）。使い方： node lines.js <index.html>
// lines の1つ＝[束の名前, 'ja'|'en', 文]。束は、いっしょに読みこむまとまり。
const s=require('fs').readFileSync(process.argv[2],'utf8'); new Function(s.match(/<script id="logic">([\s\S]*?)<\/script>/)[1])();
const K=globalThis.KK,S=K.SAY,G=new Map(); const add=(g,ls)=>ls.forEach(l=>{const k=l.join(':'); if(!G.has(k)) G.set(k,[g,...l]);});
// base：どのタブでも使う文
Object.values(K.SPOKEN).forEach(t=>add('base',[['ja',t]])); ['end','top','mid'].forEach(p=>add('base',S.story(p)));
add('base',K.PRAISE); add('base',K.PRAISE_EN); for(let n=1;n<=10;n++) add('base',S.num(n));
add('base',[['ja','よくできました！'],['ja','進化！'],['ja','しりとり。']]); for(let n=1;n<=5;n++) add('base',[['ja',n+'つ！']]);
// koto1：ことばあてと、ことばの名前　en：えいご　seal：シール（ずかん）だけで使う文　koto2：そのほか
K.W.forEach(x=>{add('koto1',S.which(x));add('koto1',S.name(x));});
K.W.forEach(x=>add('en',[['en',x.en]])); K.ACTS.forEach(a=>add('en',[['en',a.en]]));
const st=new Set(); K.STK.forEach(c=>[c,c.evo].forEach(f=>S.evolved(f).concat(S.finish([f]),S.finish([f,f])).forEach(l=>st.add(l.join(':')))));
K.allLines().forEach(l=>{const k=l.join(':'); if(!G.has(k)) add(st.has(k)?'seal':l[0]==='en'?'en':'koto2',[l]);});
process.stdout.write(JSON.stringify({lines:[...G.values()],W:K.W.map(x=>({w:x.w,sp:x.sp,s:x.s,plain:K.plain(x.w)})),STK:K.STK.map(c=>({name:c.name,sp:c.sp,evo:c.evo})),
  OPP:K.OPP.flatMap(p=>[p.a,p.b]).map(x=>({w:x.w,v:x.v})),ACTS:K.ACTS.map(a=>a.v),CATJ:Object.values(K.CATJ).map(c=>c[1]),SHIRI:K.SHIRI.map(x=>x.p.w)}));
