// 問題の点検用：全23種類×3レベルの問題を大量に作り、「正解がちょうど1つ」になっているかを、出題側とは別に書いたきまりで確かめる。シール ずかんの表と出かた、読み上げの録音（voice/）がすべてそろっているかも点検する
// つかい方： node asobi/check.js asobi/index.html   （最後に ALL OK と出ればよい。公開ページでは使わない）
const fs=require('fs');
const html=fs.readFileSync(process.argv[2],'utf8');
new Function(html.match(/<script id="logic">([\s\S]*?)<\/script>/)[1])();
const K=globalThis.KK, N=+process.argv[3]||8000;
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const byE={}; K.W.forEach(x=>byE[x.e]=x);
// --- かなのきまり（check 用に独立して実装）---
const unDaku=c=>({が:'か',ぎ:'き',ぐ:'く',げ:'け',ご:'こ',ざ:'さ',じ:'し',ず:'す',ぜ:'せ',ぞ:'そ',だ:'た',ぢ:'ち',づ:'つ',で:'て',ど:'と',ば:'は',び:'ひ',ぶ:'ふ',べ:'へ',ぼ:'ほ',ぱ:'は',ぴ:'ひ',ぷ:'ふ',ぺ:'へ',ぽ:'ほ'}[c]||c);
const small='ぁぃぅぇぉゃゅょゎ';
const allNames=x=>[x.w,...(K.ALT[x.e]||[])];
const couldStart=(x,ch)=>allNames(x).some(n=>unDaku(n[0])===unDaku(ch));
const vow=c=>{const r={a:'あかさたなはまやらわがざだばぱ',i:'いきしちにひみりぎじぢびぴ',u:'うくすつぬふむゆるぐずづぶぷ',e:'えけせてねへめれげぜでべぺ',o:'おこそとのほもよろをごぞどぼぽ'};for(const k in r)if(r[k].includes(c))return k;return '';};
const moraOK=w=>{ if(/[ぁぃぅぇぉゃゅょゎっー]/.test(w))return false; for(let i=1;i<w.length;i++){const a=vow(w[i-1]),b=w[i]; if((a==='o'||a==='u')&&b==='う')return false; if(a==='e'&&b==='い')return false; if('あいうえお'.includes(b)&&vow(b)===a)return false;} return true; };
let bad=0; const stats={};
function fail(t,lv,q,why){ if(bad<12) console.log('NG',t,lv,why,JSON.stringify(q).slice(0,400)); bad++; }
for(const t of K.TYPES) for(const lv of [1,2,3]){
  const S=stats[t+lv]={opts:new Set(),pos:{},uniq:new Set(),retry:0};
  for(let n=0;n<N;n++){
    let q=K.GEN[t](lv); while(!q){S.retry++; q=K.GEN[t](lv);}
    S.opts.add(q.opts.length); S.pos[q.ans]=(S.pos[q.ans]||0)+1; S.uniq.add(JSON.stringify([q.stage,q.opts]));
    const o=q.opts, a=o[q.ans];
    if(!(Number.isInteger(q.ans)&&q.ans>=0&&q.ans<o.length)){fail(t,lv,q,'ans range');continue;}
    if(!q.say||!q.layout||!q.stage||!['row','grid','col'].includes(q.layout)) fail(t,lv,q,'field');
    if(typeof q.say==='string'&&!K.SPOKEN[q.say]) fail(t,lv,q,'no spoken form');
    if(typeof q.say!=='string'&&(!q.cap||/\s{2,}/.test(q.say[0][1]))) fail(t,lv,q,'caption/speech');
    if(q.layout==='grid'&&o.length!==4) fail(t,lv,q,'grid needs 4');
    if(q.layout==='row'&&o.length>4) fail(t,lv,q,'row too many');
    for(let i=0;i<o.length;i++)for(let j=i+1;j<o.length;j++) if(t!=='odd'&&eq(o[i],o[j])) fail(t,lv,q,'identical options');
    const words=o.map(x=>x.i!=null?K.W[x.i]:null);
    switch(t){
    case 'count': case 'same': { const ns=o.map(x=>x.n);
      if(ns.filter(x=>x===q.stage.n).length!==1||a.n!==q.stage.n||q.num!==q.stage.n) fail(t,lv,q,'answer');
      if(ns.some(x=>x<1||x>10)||(t==='same'&&ns.some(x=>x>9))) fail(t,lv,q,'range'); break; }
    case 'compare': { const ns=o.map(x=>x.n), less=q.stage.cue==='less';
      if(new Set(ns).size!==ns.length) fail(t,lv,q,'tie');
      if(a.n!==(less?Math.min(...ns):Math.max(...ns))||less!==/すくない/.test(q.say)) fail(t,lv,q,'answer'); break; }
    case 'shape': { const ss=o.map(x=>x.s);
      if(new Set(ss).size!==ss.length||a.s!==q.stage.s) fail(t,lv,q,'answer');
      if(lv>1&&(a.c===q.stage.c||o.filter(x=>x.c===q.stage.c).length!==1)) fail(t,lv,q,'colour'); break; }
    case 'size': case 'esize': { const vs=o.map(x=>x.k==='bar'?x.len:x.z);
      const small_=t==='size'?/ちいさい|みじかい/.test(q.say):/small|short/.test(q.say[0][1]);
      if(new Set(vs).size!==vs.length||vs[q.ans]!==(small_?Math.min(...vs):Math.max(...vs))) fail(t,lv,q,'answer');
      if(t==='esize'){const len=o[0].k==='bar'; if(len!==/long|short/.test(q.say[0][1])) fail(t,lv,q,'word/pic mismatch'); if(!o.every(x=>x.k===o[0].k)) fail(t,lv,q,'mixed kinds');}
      const s=[...vs].sort((x,y)=>x-y); for(let j=1;j<s.length;j++) if(s[j]/s[j-1]<1.15) fail(t,lv,q,'too close'); break; }
    case 'odd': { const rest=o.filter((_,j)=>j!==q.ans); if(!rest.every(x=>eq(x,rest[0]))||eq(a,rest[0])) fail(t,lv,q,'answer'); break; }
    case 'pattern': { const seq=q.stage.seq,u=q.unit;
      if(!seq.every((e,j)=>e===u[j%u.length])||seq.length<2*u.length||a.e!==u[seq.length%u.length]||seq.length+1>8) fail(t,lv,q,'answer'); break; }
    case 'shadow': if(a.e!==q.stage.e) fail(t,lv,q,'answer'); break;
    case 'kword': case 'eword': {
      if(words.some(x=>!x)) {fail(t,lv,q,'no word');break;}
      const tw=K.W[q.tid]; if(words[q.ans]!==tw) fail(t,lv,q,'answer');
      if(q.stage.t!==(t==='eword'?tw.en:tw.w)) fail(t,lv,q,'stage word');
      if(!q.say[0][1].includes(t==='eword'?tw.en:tw.sp)) fail(t,lv,q,'spoken word');
      if(new Set(words.map(x=>x.conf)).size!==words.length) fail(t,lv,q,'look-alike pair');
      if(new Set(words.map(x=>x.ec)).size!==words.length) fail(t,lv,q,'sound-alike pair');
      if(new Set(words.map(x=>t==='eword'?x.en:x.w)).size!==words.length) fail(t,lv,q,'same name');
      const ds=new Set(words.map(x=>x.d)); if(lv===1?ds.size!==3:ds.size!==1) fail(t,lv,q,'domain'); break; }
    case 'ksound': { const ch=q.sound;
      if(words.some(x=>!x||!x.s)) {fail(t,lv,q,'word not self-naming');break;}
      const hit=words.filter(x=>couldStart(x,ch));
      if(hit.length!==1||hit[0]!==words[q.ans]) fail(t,lv,q,'not exactly one picture starts with the sound');
      const aw=words[q.ans].w; if(aw[0]!==ch||(aw.length>1&&small.includes(aw[1]))||ch==='お') fail(t,lv,q,'answer sound');
      if(q.stage.t!==ch) fail(t,lv,q,'stage'); break; }
    case 'kshiri': { const p=q.pw, last=p[p.length-1];
      if('んーっ'.includes(last)||small.includes(last)) fail(t,lv,q,'prompt ending');
      if(words.some(x=>!x||!x.s)) {fail(t,lv,q,'word not self-naming');break;}
      const hit=words.filter(x=>couldStart(x,last));
      if(hit.length!==1||hit[0]!==words[q.ans]) fail(t,lv,q,'not exactly one picture continues');
      const aw=words[q.ans].w; if(aw[0]!==last||(aw.length>1&&small.includes(aw[1]))||aw.endsWith('ん')||aw===p) fail(t,lv,q,'answer word');
      if(words.some(x=>x.w===p)) fail(t,lv,q,'prompt among options'); break; }
    case 'kopp': { const find=w=>K.OPP.find(p=>p.a.w===w||p.b.w===w), pr=find(q.from);
      const B=pr.a.w===q.from?pr.b:pr.a; if(B.w!==q.to||!eq(a,B.o)) fail(t,lv,q,'answer');
      if((pr.lv||1)>lv) fail(t,lv,q,'level');
      const gs=o.map(x=>{const p=K.OPP.filter(p=>eq(p.a.o,x)||eq(p.b.o,x)); return p.map(z=>z.g);});
      const flat=gs.map(g=>g[0]); if(gs.some(g=>!g.length)||new Set(flat).size!==o.length) fail(t,lv,q,'options from same group');
      gs.forEach((g,i)=>{ if(i!==q.ans&&g.includes(pr.g)) fail(t,lv,q,'distractor in target group'); }); break; }
    case 'kcat': { const c=q.cat, dom=K.DOM[c];
      if(words.some(x=>!x)) {fail(t,lv,q,'no word');break;}
      if(words[q.ans].c!==c||words.filter(x=>x.c===c).length!==1) fail(t,lv,q,'answer');
      words.forEach((x,i)=>{ if(i===q.ans)return; const sameDom=x.d===dom;
        if(sameDom&&!(lv===3&&(c==='bird'||c==='bug')&&x.c==='animal')) fail(t,lv,q,'distractor could belong'); });
      q.stage.ex.forEach(e=>{ if(byE[e].c!==c||o.some(x=>x.e===e)) fail(t,lv,q,'example'); });
      if(new Set(words.map(x=>x.conf)).size!==words.length) fail(t,lv,q,'look-alike'); break; }
    case 'kmora': { const w=q.word; if(!moraOK(w)) fail(t,lv,q,'word not countable');
      if(a.n!==[...w].length||o.filter(x=>x.n===[...w].length).length!==1) fail(t,lv,q,'answer');
      if(q.split.split('・').length!==a.n) fail(t,lv,q,'split'); break; }
    case 'kstory': { const s=K.SEQS.find(z=>eq(z.s,q.stage.seq)), m=q.stage.miss;
      if(!s||a.e!==s.s[m]||(s.lv||1)>lv) fail(t,lv,q,'answer');
      const tagsOf=e=>K.SEQS.filter(z=>z.s.includes(e)).flatMap(z=>z.g);
      o.forEach((x,i)=>{ if(i===q.ans)return; if(s.s.includes(x.e)) fail(t,lv,q,'distractor from same story');
        if(tagsOf(x.e).some(g=>s.g.includes(g))) fail(t,lv,q,'distractor from related story'); });
      const want=m===s.s.length-1?['つぎ','次']:m===0?['はじめ','はじめ']:['あいだ','間']; if(!q.cap.includes(want[0])||!q.say[0][1].includes(want[1])) fail(t,lv,q,'wording'); break; }
    case 'kact': case 'eact': { const acts=o.map(x=>K.ACTS.find(z=>z.e===x.e));
      if(acts.some(z=>!z||(z.lv||1)>lv)) fail(t,lv,q,'level');
      if(new Set(acts.map(z=>z.g||z.e)).size!==o.length) fail(t,lv,q,'similar actions');
      const ta=acts[q.ans]; if(!q.say[0][1].includes(t==='eact'?ta.en:ta.v)) fail(t,lv,q,'answer'); break; }
    case 'ecolor': { const cs=o.map(x=>x.c); if(new Set(cs.map(c=>K.COLG[c]||c)).size!==cs.length) fail(t,lv,q,'similar colours');
      if(q.say[0][1]!==a.c) fail(t,lv,q,'answer'); break; }
    case 'ecount': { const ns=o.map(x=>x.n); if(new Set(ns).size!==ns.length||K.NUMEN[a.n-1]!==q.say[0][1]) fail(t,lv,q,'answer'); break; }
    case 'eshape': { const ss=o.map(x=>x.s); if(new Set(ss).size!==ss.length||K.SHEN[a.s][0]!==q.say[0][1]) fail(t,lv,q,'answer'); break; }
    case 'eabc': { const ls=o.map(x=>x.t);
      if(new Set(ls).size!==ls.length) fail(t,lv,q,'dup');
      if(lv===1){ if(a.t!==q.stage.t||new Set(ls.map(c=>K.LOOK[c])).size!==3) fail(t,lv,q,'answer'); }
      else if(lv===2){ if(a.t!==q.say[0][1]||new Set(ls.map(c=>K.SOUND[c])).size!==3) fail(t,lv,q,'answer'); }
      else { if(a.t!==q.stage.t.toLowerCase()||ls.some(c=>c!==c.toLowerCase())||(q.stage.t==='I'&&ls.includes('l'))) fail(t,lv,q,'answer'); }
      break; }
    default: fail(t,lv,q,'no validator');
    }
  }
}
// ---- シール ずかん ----
{
  const T=K.STK, ids=T.map(c=>c.id), OLD=['🦁','🐼','🐨','🦊','🐯','🐰','🐧','🐳','🦄','🐝','🦖','🐙','🐶','🐱','🐘','🐬','🦉','🐢'];
  const sf=(why,x)=>{ if(bad<12) console.log('NG sticker',why,JSON.stringify(x||'')); bad++; };
  if(T.length!==30) sf('count',T.length);
  if(new Set(ids).size!==T.length) sf('duplicate picture');
  if(new Set(T.map(c=>c.name)).size!==T.length) sf('duplicate name');
  const tiers=T.reduce((a,c)=>(a[c.r]=(a[c.r]||0)+1,a),{}); if(tiers.n!==18||tiers.r!==8||tiers.s!==4) sf('tiers',tiers);
  OLD.forEach(e=>{ if(!K.STK_BY[e]) sf('old sticker missing',e); });
  const evoPics=T.filter(c=>!c.evo.crown).map(c=>c.evo.e), evoNames=T.map(c=>c.evo.name);
  if(new Set(evoPics).size!==evoPics.length) sf('duplicate evolved picture');
  evoPics.forEach(e=>{ if(ids.includes(e)) sf('evolved picture is also a base sticker',e); });
  if(new Set(evoNames).size!==evoNames.length) sf('duplicate evolved name');
  evoNames.forEach(n=>{ if(T.some(c=>c.name===n)) sf('evolved name equals a base name',n); });
  T.forEach(c=>{ if(!c.name||!c.en||!c.sp||!c.evo.name||!c.evo.en||!c.evo.sp||!'nrs'.includes(c.r)) sf('empty field',c.id);
    if(c.evo.crown!==(c.evo.e===c.id)) sf('crown flag',c.id); if(/\s/.test(c.sp)||/\s/.test(c.evo.sp)) sf('spoken form has a space',c.id); });
  // 出かた：レア度の割合
  const M=300000, cnt={n:0,r:0,s:0}; for(let i=0;i<M;i++){ const id=K.pickSticker({},[],[]); if(!K.STK_BY[id]){sf('unknown id',id);break;} cnt[K.STK_BY[id].r]++; }
  const pr=k=>cnt[k]/M; if(Math.abs(pr('s')-.03)>.004||Math.abs(pr('r')-.17)>.006||Math.abs(pr('n')-.80)>.006) sf('tier rates',cnt);
  // 直前の2まいとは重ならない（全部持っているとき）
  const all={}; ids.forEach(id=>all[id]=5); let rep=0; for(let i=0;i<60000;i++){ const rec=[T[i%18].id,T[(i+7)%18].id]; const id=K.pickSticker(all,rec,[]); if(rec.includes(id)) rep++; } if(rep) sf('repeats a recent sticker',rep);
  // 2まい同時にもらうとき、同じものにならない
  let same=0; for(let i=0;i<60000;i++){ const a=K.pickSticker(all,[],[]), b=K.pickSticker(all,[],[a]); if(a===b) same++; } if(same) sf('same sticker twice in one batch',same);
  // 集まるまでの回数の目安（1回1まい）
  const runs=[]; for(let t=0;t<400;t++){ const c={}; let last=[], n=0, own=0; while(own<30&&n<5000){ const id=K.pickSticker(c,last,[]); if(!c[id]) own++; c[id]=(c[id]||0)+1; last=last.concat(id).slice(-2); n++; } runs.push(n); }
  runs.sort((a,b)=>a-b);
  const half=[]; for(let t=0;t<400;t++){ const c={}; let last=[], n=0, own=0; while(own<15){ const id=K.pickSticker(c,last,[]); if(!c[id]) own++; c[id]=(c[id]||0)+1; last=last.concat(id).slice(-2); n++; } half.push(n); } half.sort((a,b)=>a-b);
  console.log('シール: 30種類 / 出かた n '+(pr('n')*100).toFixed(1)+'% r '+(pr('r')*100).toFixed(1)+'% s '+(pr('s')*100).toFixed(1)+'% / 半分(15種類)まで 中央値 '+half[200]+'まい / 全部まで 中央値 '+runs[200]+'まい（多い場合 '+runs[360]+'まい）');
}
// ---- 読み上げの録音（voice/）----
{
  const path=require('path'), dir=path.join(path.dirname(process.argv[2]),'voice'), vf=(why,x)=>{ if(bad<12) console.log('NG voice',why,JSON.stringify(x||'')); bad++; };
  const name=(html.match(/var VOICE='(index-[0-9a-f]{8}\.json)'/)||[])[1];
  if(!name||!fs.existsSync(path.join(dir,name))) vf('index not found',name||'(no name in page)');
  else{
    const ix=JSON.parse(fs.readFileSync(path.join(dir,name),'utf8')), key=l=>l[0]+':'+l[1], lines=K.allLines(), known=new Set(lines.map(key));
    // 一覧の文すべてに録音がある・いらない録音がない・束のファイルと位置が合っている
    lines.forEach(l=>{ if(!ix.clips[key(l)]) vf('no recording',l); }); Object.keys(ix.clips).forEach(k=>{ if(!known.has(k)) vf('unused recording',k); });
    const size={}, end={}; for(const n in ix.packs){ const f=path.join(dir,ix.packs[n]); if(!fs.existsSync(f)){vf('pack not found',ix.packs[n]);continue;} size[n]=fs.statSync(f).size; end[n]=0; }
    const buf={}; for(const n in size) buf[n]=fs.readFileSync(path.join(dir,ix.packs[n]));
    for(const k in ix.clips){ const [n,o,len,ms]=ix.clips[k]; if(o!==end[n]) vf('gap in pack',k); end[n]=o+len;
      if(!buf[n]||buf[n][o]!==0xFF||(buf[n][o+1]&0xE0)!==0xE0) vf('not an mp3 frame',k); if(!(ms>=150&&ms<=5000)) vf('odd length',[k,ms]); }
    for(const n in size) if(end[n]!==size[n]) vf('pack size',[n,end[n],size[n]]);
    // おしすぎの注意の声（ずかんで同じシールを5回つづけて押したとき。束とは別の1ファイル。../koe/make.py seal が作る）
    const chui=(html.match(/^var CHUI='(chui-[0-9a-f]{8}\.mp3)';/m)||[])[1];
    if(!chui||!fs.existsSync(path.join(dir,chui))) vf('warning voice not found',chui||'(no name in page)');
    else{ const cb=fs.readFileSync(path.join(dir,chui)); const id3=cb.slice(0,3).toString('latin1')==='ID3', sync=cb[0]===0xFF&&(cb[1]&0xE0)===0xE0; if(!(id3||sync)||cb.length<8000) vf('warning voice is not an mp3',chui);
      if(chui!=='chui-'+require('crypto').createHash('sha256').update(cb).digest('hex').slice(0,8)+'.mp3') vf('warning voice name does not match its content',chui); }
    const extra=fs.readdirSync(dir).filter(f=>/\.(mp3|json)$/.test(f)&&f!==name&&f!==chui&&!Object.values(ix.packs).includes(f)); if(extra.length) vf('left-over file',extra);
    // 出題を実際に作って、読み上げる文がすべて一覧にあるかも確かめる
    const has=(t,ls)=>ls.forEach(l=>{ if(!known.has(key(l))) vf('line not in list ('+t+')',l); });
    for(const t of K.TYPES) for(const lv of [1,2,3]) for(let i=0;i<Math.min(N,3000);i++){ const q=K.make(t,lv); has(t,typeof q.say==='string'?[['ja',K.SPOKEN[q.say]]]:q.say); if(q.after) has(t,q.after); if(q.num) has(t,K.SAY.num(q.num)); if(!Array.isArray(q.after)&&q.after) vf('after is not a list',t); }
    K.STK.forEach(a=>K.STK.forEach(b=>{ if(a!==b) [a,a.evo].forEach(x=>[b,b.evo].forEach(y=>has('finish',K.SAY.finish([x,y])))); }));
    console.log('録音: '+lines.length+'文 / 束 '+Object.keys(size).map(n=>n+' '+(size[n]/1048576).toFixed(1)+'MB').join('、'));
  }
}
for(const k in stats){const s=stats[k]; console.log(k.padEnd(10),'選択肢',[...s.opts].join('/'),' 正解位置',Object.values(s.pos).map(v=>Math.round(v/N*100)+'%').join(' '),' 種類',String(s.uniq.size).padStart(5),s.retry?(' 作り直し '+s.retry):'');}
console.log(bad?('FAILED '+bad):'ALL OK  ('+(N*K.TYPES.length*3)+' 問)');
