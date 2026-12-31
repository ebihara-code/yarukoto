// 問題の点検用：全18種類×3レベルの問題を大量に作り、「正解がちょうど1つ」になっているかを、出題側とは別に書いたきまりで確かめる
// 「かく」の4種類は、書かせる字・文がレベルのきまりどおりか と、手書きの判定（HW）が 正しい字を通し・ちがう字を通さないか を確かめる
// 「はなす」は、会話の形（5つの やりとり・答えのカード・日本語の訳）と、聞き取りの型の ことばに 読みがあるか（ear/ear.json）を確かめる
// 読み上げる文に、ぜんぶ音声（voice/）があるかも確かめる
// つかい方： node eigo/check.js eigo/index.html   （最後に ALL OK と出ればよい。公開ページでは使わない）
const fs=require('fs');
const html=fs.readFileSync(process.argv[2],'utf8');
new Function(html.match(/<script id="logic">([\s\S]*?)<\/script>/)[1])();
new Function(html.match(/<script id="talk-logic">([\s\S]*?)<\/script>/)[1])();
const K=globalThis.EG, N=+process.argv[3]||6000, SAID={};
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const uniq=a=>new Set(a).size===a.length;
let bad=0; const stats={};
function fail(t,lv,q,why){ if(bad<15) console.log('NG',t,lv,why,JSON.stringify(q).slice(0,600)); bad++; }

// ---- 点検用に、出題側とは別に書いた きまり ----
const UNIT={zero:0,one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,eleven:11,twelve:12,thirteen:13,fourteen:14,fifteen:15,sixteen:16,seventeen:17,eighteen:18,nineteen:19};
const TEN={twenty:20,thirty:30,forty:40,fifty:50,sixty:60,seventy:70,eighty:80,ninety:90};
function val(s){
  if(s==='one hundred')return 100;
  if(s in UNIT)return UNIT[s];
  const m=s.split('-');
  if(m.length===1&&m[0] in TEN)return TEN[m[0]];
  if(m.length===2&&m[0] in TEN&&UNIT[m[1]]>=1&&UNIT[m[1]]<=9)return TEN[m[0]]+UNIT[m[1]];
  return NaN;
}
const WARM=['red','orange','pink','brown'], COOL=['blue','purple'];
const colClash=(a,b)=>a!==b&&((WARM.includes(a)&&WARM.includes(b))||(COOL.includes(a)&&COOL.includes(b)));
const COLORS=['red','blue','yellow','green','orange','purple','pink','black','brown'];
const SHAPES=['circle','triangle','square','star','heart','diamond'];
const PET={'🐱':'cat','🐶':'dog','🐰':'rabbit','🐻':'bear','🐷':'pig','🐸':'frog','🐵':'monkey','🐭':'mouse','🦊':'fox','🐯':'tiger','🦁':'lion','🐼':'panda'};
const SPOT={box:['in','on','next'],table:['on','under','next']};
// 形がそっくりな文字（いっしょに並べない）
const LOWLOOK=['bdpq','nhmu','ijl','vwy','ceoa','sz','ft','gq'];
const UPLOOK=['OQCGD','EF','MWN','PRB','ILTJ','UVY','KX','SZ'];
const NAMESOUND=['BCDEGPTVZ','FLMNSX','AHJK','IY','QUW'];
const grp=(sets,c)=>{const i=sets.findIndex(s=>s.includes(c));return i<0?c:i;};
// おなじ音を書くことがある文字
const PLAUS={c:'ckq',k:'ckq',q:'ckq',s:'scz',z:'zs',j:'jg',g:'gj',x:'xksc'};
const NEAR_ALWAYS=['bv','lr'], NEAR_EASY=['mn','bp','dt','gk','cg','fh','fv','jz'];
const nearIn=(pairs,a,b)=>pairs.some(p=>p.includes(a)&&p.includes(b)&&a!==b);
const STOP='bdgkptcx', VOW='aeiou';
const NOT_FIRST=/^(sh|ch|th|wh|ph|kn|wr|tr|dr|gi|ge|ci|ce|cy|sc|squ|x|q|y|i|ow|ea|ey|ai|on)/;   // はじめの文字の音が わかりにくい ことば
// つづりで ？にしてよい位置（別実装）
function canBlank(w,i){
  const c=w[i],p=w[i-1]||'',n=w[i+1]||'';
  if(VOW.includes(c)||c==='y')return false;
  if(c===p||c===n)return false;
  for(const d of ['sh','ch','th','ck','ng','wh','ph','kn']) if(c+n===d||p+c===d)return false;
  if('wr'.includes(c)&&p&&VOW.includes(p))return false;
  if('td'.includes(c)&&n==='r')return false;
  if(p==='s'&&'tpkc'.includes(c))return false;
  return true;
}
const isWeak=(w,i)=>i>0&&(i===w.length-1||(i===w.length-2&&w[i+1]==='e')||!VOW.includes(w[i+1]));

// ---- ことばの表の点検 ----
{
  const W=K.W;
  if(!uniq(W.map(x=>x.en)))console.log('NG table: en dup'),bad++;
  if(!uniq(W.map(x=>x.e)))console.log('NG table: emoji dup'),bad++;
  W.forEach(x=>{
    if(!/^[a-z]+( [a-z]+)?$/.test(x.en)){console.log('NG table: en form',x.en);bad++;}
    if(x.r===1&&!(/^[a-z]{3}$/.test(x.en)&&[...x.en].filter(c=>VOW.includes(c)).length===1)){console.log('NG table: r1',x.en);bad++;}
    if(x.r===2&&!/^[a-z]{3,5}$/.test(x.en)){console.log('NG table: r2',x.en);bad++;}
    if(x.p&&NOT_FIRST.test(x.en)){console.log('NG table: first letter unclear',x.en);bad++;}
    W.forEach(y=>{ if(x.i<y.i&&x.ja===y.ja&&x.conf!==y.conf){console.log('NG table: same ja, different group',x.en,y.en);bad++;} });
  });
  if(!uniq(K.FEEL.map(x=>x.e))||!uniq(K.FEEL.map(x=>x.s)))console.log('NG table: FEEL dup'),bad++;
  if(!eq(K.COLS,COLORS)||!eq(K.SHP,SHAPES))console.log('NG table: colours/shapes differ from checker'),bad++;
  K.PETS.forEach(p=>{ if(PET[p[0]]!==p[1]){console.log('NG table: pet',p);bad++;} });
}

// ---- シール：表と、出かたのきまり ----
{
  const sb=m=>{console.log('NG sticker:',m);bad++;};
  const T=K.STK, by=K.STK_BY;
  if(T.length!==43)sb('count '+T.length);
  if(!uniq(T.map(c=>c.id)))sb('id dup');
  T.forEach(c=>{
    if(!/^[abc]\d\d$/.test(c.id)||by[c.id]!==c)sb('id '+c.id);
    if(!['n','r','s'].includes(c.r)||c.id[0]!=={n:'a',r:'b',s:'c'}[c.r])sb('rarity '+c.id);
    [[c.e,c.en,c.ja],[c.e2,c.en2,c.ja2]].forEach(([e,en,ja])=>{
      if(!e||/[A-Za-z0-9ぁ-んァ-ヶ]/.test(e)||[...e.replace(/\ufe0f/g,'')].length!==1)sb('picture '+c.id+' '+e);
      if(!/^([a-z]+( [a-z]+)?|UFO|Ferris wheel)$/.test(en)||en.length>13)sb('english '+c.id+' '+en);
      if(!/^[ぁ-んァ-ヶー]+$/.test(ja)||ja.length>8)sb('japanese '+c.id+' '+ja);
    });
    if(!['hop','jelly','sway','slide','rumble','twirl','float','zoom'].includes(c.mv))sb('move '+c.id);
  });
  if(!uniq(T.flatMap(c=>[c.e,c.e2])))sb('picture dup');       // おなじ絵が 2つの シールに 出ない
  if(!uniq(T.flatMap(c=>[c.en,c.en2])))sb('english dup');     // おなじ ことばも 出ない
  const nR={n:0,r:0,s:0}; T.forEach(c=>nR[c.r]++);
  if(nR.n!==27||nR.r!==12||nR.s!==4)sb('rarity counts '+JSON.stringify(nR));
  if(K.EVO_N!==3||K.PAGE!==10)sb('EVO_N / PAGE');
  // 出かた：たくさん引いて、割合・ページの さいごは レア以上・まだ もっていない シールが 出やすい・つづけて同じが出にくい を確かめる
  let sd=2026; const rnd=()=>{sd=(sd*1664525+1013904223)>>>0;return sd/4294967296;};
  const tier={n:0,r:0,s:0}, lastTier={n:0,r:0,s:0}; let draws=0, rep2=0, firstAll=[], firstEvoAll=[];
  for(let run=0;run<300;run++){
    const ids=[]; let all=0, evoAll=0;
    for(let nth=1;nth<=600;nth++){
      const id=K.pickSticker(ids,nth,[],rnd);
      if(!by[id]){sb('unknown id '+id);break;}
      const t=by[id].r; draws++;
      if(nth%10===0){lastTier[t]++; if(t==='n')sb('page end is normal at '+nth);} else tier[t]++;
      if(ids.length&&ids[ids.length-1]===id)rep2++;
      ids.push(id);
      const c=K.stickerCounts(ids), kinds=Object.keys(c);
      if(!all&&kinds.length===T.length)all=nth;
      if(!evoAll&&kinds.length===T.length&&kinds.every(k=>c[k]>=3))evoAll=nth;
    }
    firstAll.push(all||601); firstEvoAll.push(evoAll||601);
  }
  const base=tier.n+tier.r+tier.s, pct=x=>(x/base*100).toFixed(1)+'%';
  if(Math.abs(tier.s/base-.03)>.006||Math.abs(tier.r/base-.17)>.012||Math.abs(tier.n/base-.80)>.012)sb('tier rates '+JSON.stringify(tier));
  if(rep2/draws>.01)sb('same sticker twice in a row too often '+rep2+'/'+draws);
  // おなじ回に 2まい出るとき、同じ シールに ならない（ほかに えらべるかぎり）
  let same2=0; for(let i=0;i<20000;i++){const a=K.pickSticker([],1,[],rnd),b=K.pickSticker([],2,[a],rnd); if(a===b)same2++;}
  if(same2)sb('two of the same in one round '+same2);
  // まだ もっていない シールが 出やすい：はじめの 20まいで 15種類より多い
  let kinds20=0; for(let i=0;i<400;i++){const ids=[];for(let n=1;n<=20;n++)ids.push(K.pickSticker(ids,n,[],rnd));kinds20+=Object.keys(K.stickerCounts(ids)).length;}
  if(kinds20/400<15)sb('new stickers do not come out fast enough '+(kinds20/400).toFixed(1));
  // 前の版の シール（18種類の絵）：どれも この表の どこかに 1回だけ出てきて（もとの絵か しんか後の絵）、ずかんに数えられる
  const nz=e=>e.replace(/\ufe0f/g,'');
  if(K.STICKERS.length!==18||!uniq(K.STICKERS))sb('old sticker list');
  K.STICKERS.forEach(e=>{
    const hits=T.filter(c=>nz(c.e)===nz(e)||nz(c.e2)===nz(e)), L=K.legacyOf('~'+e);
    if(hits.length!==1)sb('old sticker '+e+' appears '+hits.length+' times in the table');
    else if(!L||L.id!==hits[0].id||L.evo!==(nz(hits[0].e2)===nz(e)))sb('old sticker mapping '+e+' '+JSON.stringify(L));
  });
  if(K.legacyOf('~🐶')||K.legacyOf('🚀')||K.legacyOf('a01')||K.cardId('~x')!==null||K.cardId('zz')!==null||K.cardId('a01')!=='a01'||K.cardId('~🚀')!=='b04')sb('legacyOf / cardId');
  { const c=K.stickerCounts(['~🚀','b04','~⚽','~🏆','a01','~x','zz']); if(JSON.stringify(c)!=='{"b04":2,"b08":2,"a01":1}')sb('counts with old stickers '+JSON.stringify(c)); }
  // 前の版の シールを 持っていると、その シールは「まだ もっていない」あつかいに ならない（新しい シールが 出やすい）
  { const old=K.STICKERS.map(e=>'~'+e), ownedOld=new Set(old.map(K.cardId)); let hit=0,n=0;
    for(let i=0;i<4000;i++){const id=K.pickSticker(old,old.length+1,[],rnd); n++; if(ownedOld.has(id))hit++;}
    if(hit/n>.35)sb('old stickers are not treated as owned '+hit+'/'+n); }
  const med=a=>a.slice().sort((x,y)=>x-y)[a.length>>1];
  console.log('シールの出かた  ノーマル '+pct(tier.n)+'  レア '+pct(tier.r)+'  スーパーレア '+pct(tier.s)+'（ページの さいごは レア '+lastTier.r+'・スーパーレア '+lastTier.s+'・ノーマル '+lastTier.n+'）  はじめの20まいの種類 '+(kinds20/400).toFixed(1)+'  ずかんが そろうまで '+med(firstAll)+'まい前後  ぜんぶ しんかまで '+med(firstEvoAll)+'まい前後');
}

// ---- かく：文の表・字形・判定の点検 ----
const HW=K.HW, ABC26='abcdefghijklmnopqrstuvwxyz', UP26=ABC26.toUpperCase(), ALL52=[...UP26,...ABC26];
const tplInk=(ch,vi)=>HW.glyph(ch).v[vi||0].s.map(s=>s.dot?[[s.p[0][0],s.p[0][1]],[s.p[0][0]+.02,s.p[0][1]+.02]]:s.p.map(p=>[p[0],p[1]]));
{
  const hb=m=>{console.log('NG handwriting:',m);bad++;};
  // 文の表
  if(!uniq(K.SENT.map(x=>x.s)))hb('SENT dup');
  K.SENT.forEach(x=>{
    if(!/^[A-Z][a-z]*( [a-z]+)*\.$/.test(x.s)&&!/^(The|This|My|We|It|I)( [a-z]+)+\.$/.test(x.s))hb('sentence form '+x.s);
    if(![1,2,3].includes(x.lv)||!x.j||/[A-Za-z]/.test(x.j))hb('sentence fields '+x.s);
    const ws=x.s.replace('.','').split(' ');
    if(ws.some(w=>w.length>6))hb('word too long for one row '+x.s);
    if(x.lv===1&&(ws.length>4||x.s.length>12))hb('lv1 sentence too long '+x.s);
    if(x.lv===2&&(ws.length>5||x.s.length>16))hb('lv2 sentence too long '+x.s);
    if(x.s.length>22)hb('sentence too long '+x.s);
  });
  [1,2,3].forEach(l=>{ if(K.SENT.filter(x=>x.lv===l).length<8)hb('too few sentences at lv'+l); });
  // 字形：52文字と . がそろっていて、4本線のきまった高さにおさまっている（y：0＝いちばん上の線、2＝基線、3＝いちばん下の線）
  const DESC='gjpqy', ASC='bdfhklt';
  [...ALL52,'.'].forEach(ch=>{
    const g=HW.glyph(ch); if(!g||!g.v.length){hb('no glyph '+ch);return;}
    g.v.slice(0,1).forEach((v,vi)=>{   // 画面に出るのは 1つめの形だけ（2つめからは 別の書き方を通すためのもの）
      let x0=9,x1=-9,y0=9,y1=-9; v.s.forEach(s=>s.p.forEach(p=>{x0=Math.min(x0,p[0]);x1=Math.max(x1,p[0]);y0=Math.min(y0,p[1]);y1=Math.max(y1,p[1]);}));
      const tag=ch+' v'+vi;
      if(x0<-.02||x1>g.w+.02)hb('glyph wider than its box '+tag);
      if(ch==='.'){ if(y0<1.6||y1>2.2)hb('period height '+tag); return; }
      if(/[A-Z]/.test(ch)){ if(y0<-.05||y0>.15||y1>(ch==='Q'||ch==='J'?2.45:2.08)||y1<1.9)hb('capital height '+tag+' '+y0.toFixed(2)+'..'+y1.toFixed(2)); return; }
      const top=ASC.includes(ch)?[-.05,.55]:(ch==='i'||ch==='j')?[.2,.75]:[.85,1.15], bot=DESC.includes(ch)?[2.6,3.08]:[1.9,2.1];
      if(y0<top[0]||y0>top[1]||y1<bot[0]||y1>bot[1])hb('small letter height '+tag+' '+y0.toFixed(2)+'..'+y1.toFixed(2));
    });
  });
  // 判定：お手本どおりの字は どの形（別の書き方）でも合格し、なぞりも合格する
  ALL52.forEach(ch=>{
    HW.glyph(ch).v.forEach((v,vi)=>{ if(!HW.judge(tplInk(ch,vi),ch).ok)hb('own shape rejected '+ch+' v'+vi); });
    if(!HW.traceOK(tplInk(ch,0),ch,0))hb('own tracing rejected '+ch);
    if(!HW.traceOK(tplInk(ch,0).map(s=>s.map(p=>[p[0]+.1,p[1]-.08])),ch,0))hb('shifted tracing rejected '+ch);
  });
  // 判定：ちがう字は通さない（おなじ字の大文字・小文字と I/l は別あつかい）。お手本どおりに書いた ちがう字は 1組も通らないこと
  const passed=[];
  ALL52.forEach(w=>ALL52.forEach(t=>{ if(w===t||HW.same(w,t))return; if(HW.judge(tplInk(w,0),t).ok)passed.push(w+'>'+t); }));
  if(passed.length)hb('a different letter is accepted: '+passed.join(' '));
  [['b','d'],['d','b'],['p','q'],['q','p'],['n','u'],['u','n'],['m','w'],['w','m'],['M','W'],['W','M'],['a','e'],['s','z'],['S','Z'],['E','F'],['b','p'],['g','q'],['b','h'],['i','l'],['N','Z'],['A','H'],['R','P'],['R','B'],['c','e'],['v','u'],['X','K'],['x','y']]
    .forEach(([w,t])=>{ if(HW.judge(tplInk(w,0),t).ok)hb('look-alike accepted: wrote '+w+' for '+t); if(HW.traceOK(tplInk(w,0),t,(HW.glyph(w).w-HW.glyph(t).w)/-2))hb('look-alike accepted when tracing: wrote '+w+' over '+t); });
  // 判定：左右を うらがえした字（鏡文字）は通さない。左右対称の字（うらがえしても同じ形）だけは 通ってよい
  const SYMM='AHIMOTUVWXYilotvwx', flip=ch=>{const g=HW.glyph(ch);return tplInk(ch,0).map(s=>s.map(p=>[g.w-p[0],p[1]]));};
  ALL52.forEach(ch=>{
    const j=HW.judge(flip(ch),ch);
    if(SYMM.includes(ch)){ if(!j.ok)hb('symmetric letter rejected when flipped '+ch); }
    else { if(j.ok)hb('mirror writing accepted '+ch); if(!'mnu'.includes(ch)&&!'bdpq'.includes(ch)&&!j.mirror)hb('mirror writing not recognised as such '+ch); }
    if(HW.judge(tplInk(ch,0),ch).mirror)hb('correct letter reported as mirror writing '+ch);
  });
  // 判定：大文字と小文字の取りちがえは通さず、そうだと知らせる（T の所に t、c の所に C など）
  [...ABC26].forEach(c=>{ const C=c.toUpperCase();
    [[c,C],[C,c]].forEach(([w,t])=>{ const j=HW.judge(tplInk(w,0),t); if(j.ok)hb('other case accepted: wrote '+w+' for '+t); else if(!j.wrongCase)hb('other case not recognised as such: wrote '+w+' for '+t); });
    [c,C].forEach(x=>HW.glyph(x).v.forEach((v,vi)=>{ if(HW.judge(tplInk(x,vi),x).wrongCase)hb('correct letter reported as wrong case '+x+' v'+vi); }));
  });
  { const flagged=[]; ALL52.forEach(w=>ALL52.forEach(t=>{ if(w.toLowerCase()!==t.toLowerCase()&&HW.judge(tplInk(w,0),t).wrongCase)flagged.push(w+'>'+t); }));
    if(flagged.join()!=='l>i')hb('a different letter is reported as a case mix-up: '+flagged.join(' ')); }
  // 形が同じ字（c o s u v w x z）は、4本線に対する高さで見分ける。基線（y=2）を中心に 大きさを変えて確かめる
  const scaled=(ch,k)=>tplInk(ch,0).map(s=>s.map(p=>[p[0]*k,2-(2-p[1])*k]));
  [...'cosuvwxz'].forEach(c=>{ const C=c.toUpperCase();
    if(!HW.judge(scaled(c,1.4),c).ok)hb('a slightly large small letter is rejected '+c);
    if(HW.judge(scaled(c,2),c).ok)hb('capital-sized letter accepted as small '+c);
    if(!HW.judge(scaled(C,.75),C).ok)hb('a slightly small capital is rejected '+C);
    if(HW.judge(scaled(C,.5),C).ok)hb('small-sized letter accepted as capital '+C);
  });
  // 判定：なにも書かない・点だけ・ぐちゃぐちゃ は通さない
  let sd=12345; const rr=()=>{sd=(sd*1664525+1013904223)>>>0;return sd/4294967296;};
  let scr=0,scrT=0,nS=0;
  ALL52.forEach(ch=>{
    if(HW.judge([],ch).ok||HW.traceOK([],ch,0))hb('empty accepted '+ch);
    if(ch!=='i'&&ch!=='j'&&(HW.judge([[[.5,1.5],[.52,1.52]]],ch).ok||HW.traceOK([[[.5,1.5],[.52,1.52]]],ch,0)))hb('a dot accepted '+ch);
    for(let k=0;k<12;k++){ const g=HW.glyph(ch); let x=rr()*g.w,y=rr()*3; const st=[]; for(let i=0;i<60;i++){x+=(rr()-.5)*.5;y+=(rr()-.5)*.6;x=Math.max(0,Math.min(g.w,x));y=Math.max(0,Math.min(3,y));st.push([x,y]);}
      nS++; if(HW.judge([st],ch).ok)scr++; if(HW.traceOK([st],ch,0))scrT++; }
  });
  if(scr/nS>.02||scrT/nS>.03)hb('scribbles accepted too often: '+scr+' / '+scrT+' of '+nS);
  // 判定：ピリオドは 基線の近くの小さい点だけ
  if(!HW.judgeMark([[[.5,1.95],[.52,1.97]]],'.'))hb('period rejected');
  if(HW.judgeMark([[[.5,.6],[.52,.62]]],'.'))hb('high dot accepted as period');
  if(HW.judgeMark([[[.2,1],[.8,1.9]]],'.'))hb('a long line accepted as period');
  // 判定：くずした字（大きさ・かたむき・ゆれ）でも だいたい通る。ちがう字は ほとんど通らない
  const wob=(v,amt)=>{const sx=1+(rr()-.4)*.7*amt,sy=1+(rr()-.4)*.7*amt,sh=(rr()-.5)*.5*amt,rot=(rr()-.5)*18*amt*Math.PI/180,c=Math.cos(rot),sn=Math.sin(rot);
    return v.s.map(st=>{ if(st.dot){const x=st.p[0][0]+(rr()-.5)*.2*amt,y=st.p[0][1]+(rr()-.5)*.2*amt;return [[x,y],[x+.03,y+.02]];}
      const dx=(rr()-.5)*.16*amt,dy=(rr()-.5)*.16*amt,f1=1.5+rr()*2.5,f2=1.5+rr()*2.5,p1=rr()*6.3,p2=rr()*6.3,A=.045*amt;
      return st.p.map((q,i)=>{const t=i/Math.max(1,st.p.length-1);let x=q[0]+dx+A*Math.sin(f1*6.28*t+p1),y=q[1]+dy+A*Math.sin(f2*6.28*t+p2);x=x*sx+sh*y;y=y*sy;return [x*c-y*sn,x*sn+y*c];});});};
  let okN=0,totN=0,faN=0,faT=0;
  ALL52.forEach(ch=>{ const g=HW.glyph(ch); for(let k=0;k<8;k++){ const ink=wob(g.v[k%g.v.length],.8); totN++; if(HW.judge(ink,ch).ok)okN++;
      const o=ALL52[Math.floor(rr()*52)]; if(!HW.same(o,ch)){faT++; if(HW.judge(ink,o).ok)faN++;} } });
  console.log('手書きの判定  くずした正しい字が通る '+(okN/totN*100).toFixed(1)+'%（'+okN+'/'+totN+'）  ちがう字として通る '+(faN/faT*100).toFixed(2)+'%（'+faN+'/'+faT+'）  ぐちゃぐちゃ書きが通る '+scr+'/'+nS+'（なぞり '+scrT+'/'+nS+'）  そっくりで通る組 '+passed.length);
  if(okN/totN<.95)hb('distorted correct letters pass too rarely');
  if(faN/faT>.01)hb('distorted letters pass as another letter too often');
}
const WRITE=new Set(K.SUBJ.write||[]);
function checkWrite(t,lv,q,S){
  const w=q.write, st=q.stage, said=q.say&&q.say.length===1&&q.say[0][0]==='en'&&q.say[0][1];
  if(q.type!==t||!said||!q.cap||!q.after||typeof q.reveal!=='string'||!st||!w||typeof w.text!=='string'||q.opts||q.layout){fail(t,lv,q,'field');return;}
  S.uniq.add(w.text); S.mode.add(w.mode);
  const tx=w.text;
  if(!/^[A-Za-z]+( [A-Za-z]+)*\.?$/.test(tx)||[...tx].some(c=>c!==' '&&!HW.glyph(c))){fail(t,lv,q,'text form / glyph');return;}
  const one=/^[A-Za-z]$/.test(tx), word=K.W.find(x=>x.en===tx), sent=K.SENT.find(x=>x.s===tx);
  const letterQ=()=>{ if(said!==tx.toUpperCase()||q.after!==tx.toUpperCase()||st.k!=='say'||st.t!==tx||q.reveal!=='') fail(t,lv,q,'letter fields'); };
  const wordQ=(r,label)=>{ if(!word||word.r!==r||/[^a-z]/.test(tx)||said!==tx||q.after!==tx||q.tid!==word.i||st.k!=='pic'||st.e!==word.e||st.label!==label||q.reveal!==tx+' ＝ '+word.ja) fail(t,lv,q,'word fields'); };
  switch(t){
    case 'trace':
      if(w.mode!=='trace') fail(t,lv,q,'mode');
      if(lv===1){ if(!one||!/[A-Z]/.test(tx)) fail(t,lv,q,'level'); letterQ(); }
      else if(lv===2){ if(!one||!/[a-z]/.test(tx)) fail(t,lv,q,'level'); letterQ(); }
      else wordQ(1,tx);
      break;
    case 'copy':
      if(w.mode!=='copy') fail(t,lv,q,'mode');
      if(lv===1){ if(!one) fail(t,lv,q,'level'); letterQ(); }
      else wordQ(lv===2?1:2,tx);
      break;
    case 'wword':
      if(w.mode!=='free') fail(t,lv,q,'mode');
      wordQ(lv===3?2:1,lv===1?tx:'');           // やさしい だけ つづりが見える
      if(st.word!==tx) fail(t,lv,q,'word to reveal');
      break;
    case 'wsent':
      if(!sent||said!==tx||q.after!==tx||st.k!=='say'||st.t!==tx){fail(t,lv,q,'sentence fields');break;}
      if(w.mode!==(lv===3?'free':'copy')) fail(t,lv,q,'mode');
      if((lv===1&&sent.lv!==1)||(lv===2&&sent.lv>2)||(lv===3&&sent.lv<2)) fail(t,lv,q,'level');
      if((st.sub||'')!==(lv===1?sent.j:'')||q.reveal!==(lv===1?'':tx+' ＝ '+sent.j)) fail(t,lv,q,'hint');
      break;
    default: fail(t,lv,q,'no validator');
  }
}

for(const t of K.TYPES) for(const lv of [1,2,3]){
  const S=stats[t+lv]={opts:new Set(),pos:{},uniq:new Set(),retry:0,mode:new Set()};
  for(let n=0;n<N;n++){
    let q=K.GEN[t](lv); while(!q){S.retry++; q=K.GEN[t](lv);}
    q.say.forEach(p=>{SAID[p[1]]=1;}); SAID[q.after]=1;
    if(WRITE.has(t)){ checkWrite(t,lv,q,S); continue; }
    S.opts.add(q.opts.length); S.pos[q.ans]=(S.pos[q.ans]||0)+1; S.uniq.add(JSON.stringify([q.stage,q.opts]));
    const o=q.opts, a=o[q.ans], st=q.stage, said=q.say&&q.say[0]&&q.say[0][1], lang=q.say&&q.say[0]&&q.say[0][0];
    if(!(Number.isInteger(q.ans)&&q.ans>=0&&q.ans<o.length)){fail(t,lv,q,'ans range');continue;}
    if(q.type!==t||!said||!q.cap||!q.after||typeof q.reveal!=='string'||!st||!['row','grid'].includes(q.layout)){fail(t,lv,q,'field');continue;}
    if((q.layout==='grid')!==(o.length===4)||o.length<3) fail(t,lv,q,'layout');
    for(let i=0;i<o.length;i++)for(let j=i+1;j<o.length;j++) if(eq(o[i],o[j])) fail(t,lv,q,'identical options');
    if(!uniq(o.map(x=>x.k==='ltr'?x.t.toLowerCase().slice(-1)+'|'+(x.t===x.t.toUpperCase()):JSON.stringify(x)))) fail(t,lv,q,'dup');
    // ヒントの出しかた：やさしい＝日本語のヒントあり、ふつう＝英語の文字だけ、むずかしい＝音だけ
    if(st.k==='say'||st.k==='ask'){
      const listening=!(t==='abc'&&lv<3);
      if(listening){
        if(!!st.hide!==(lv===3)) fail(t,lv,q,'hide');
        if(lv>1&&(st.sub||st.dots)) fail(t,lv,q,'hint above easy');
        if(lv===1&&!(st.sub||st.dots)) fail(t,lv,q,'no hint at easy');
      }
      if(lang!=='en'||st.t!==said) fail(t,lv,q,'spoken text is not the stage text');
    }
    const words=o.map(x=>x.i!=null?K.W[x.i]:null);
    switch(t){
    case 'word': {
      if(words.some(x=>!x)){fail(t,lv,q,'no word');break;}
      const hit=words.filter(x=>x.en===said);
      if(hit.length!==1||hit[0]!==words[q.ans]||K.W[q.tid]!==hit[0]) fail(t,lv,q,'answer');
      if(!uniq(words.map(x=>x.conf))) fail(t,lv,q,'look-alike pair');
      if(!uniq(words.map(x=>x.ec))) fail(t,lv,q,'sound-alike pair');
      if(!uniq(words.map(x=>x.ja))) fail(t,lv,q,'same Japanese name');
      const ds=new Set(words.map(x=>x.d)); if(lv===1?ds.size!==3:ds.size!==1) fail(t,lv,q,'domain');
      if(lv===1&&st.sub!==hit[0].ja) fail(t,lv,q,'hint');
      break; }
    case 'phrase': {
      const m=/^(an?|one|two|three|four|five) ([a-z]+) ([a-z]+?)(s?)$/.exec(said);
      if(!m){fail(t,lv,q,'parse');break;}
      const art=m[1]==='a'||m[1]==='an', n=art?1:UNIT[m[1]], c=m[2], s=m[3];
      if(!COLORS.includes(c)||!SHAPES.includes(s)){fail(t,lv,q,'parse words');break;}
      if(art&&(m[1]==='an')!==VOW.includes(c[0])) fail(t,lv,q,'a/an');
      if((m[4]==='s')!==(n>1)) fail(t,lv,q,'plural');
      if(art!==(lv===1)) fail(t,lv,q,'article level');
      if(o.some(x=>x.k!=='shapes'||x.n<1||x.n>5||!COLORS.includes(x.c)||!SHAPES.includes(x.s))){fail(t,lv,q,'option kind');break;}
      const hit=o.filter(x=>x.n===n&&x.c===c&&x.s===s);
      if(hit.length!==1||hit[0]!==a) fail(t,lv,q,'answer');
      const cols=[...new Set(o.map(x=>x.c))]; cols.forEach(x=>cols.forEach(y=>{ if(colClash(x,y)) fail(t,lv,q,'similar colours'); }));
      const diff=x=>(x.n!==n)+(x.c!==c)+(x.s!==s);
      if(lv!==2&&o.some(x=>x!==a&&diff(x)!==1)) fail(t,lv,q,'distractor differs in more than one way');
      if(lv===2&&(new Set(o.map(x=>x.s)).size!==1||new Set(o.map(x=>x.n)).size!==2||new Set(o.map(x=>x.c)).size!==2)) fail(t,lv,q,'2x2');
      if(lv===3&&!eq(o.filter(x=>x!==a).map(x=>(x.n!==n?'n':'')+(x.c!==c?'c':'')+(x.s!==s?'s':'')).sort(),['c','n','s'])) fail(t,lv,q,'one of each');
      break; }
    case 'where': {
      const m=/^The ([a-z]+) is (in|on|under|next to) the (box|table)\.$/.exec(said);
      if(!m){fail(t,lv,q,'parse');break;}
      const p=m[2]==='next to'?'next':m[2];
      if(!SPOT[m[3]].includes(p)) fail(t,lv,q,'impossible place');
      if(o.some(x=>x.k!=='scene'||!PET[x.a]||!SPOT[x.f]||!SPOT[x.f].includes(x.p))){fail(t,lv,q,'option kind');break;}
      const hit=o.filter(x=>PET[x.a]===m[1]&&x.f===m[3]&&x.p===p);
      if(hit.length!==1||hit[0]!==a) fail(t,lv,q,'answer');
      if(lv<3&&new Set(o.map(x=>x.a)).size!==1) fail(t,lv,q,'animals');
      if(lv===3&&(new Set(o.map(x=>x.a)).size!==2||new Set(o.map(x=>x.p)).size!==2||new Set(o.map(x=>x.f)).size!==1)) fail(t,lv,q,'2x2');
      break; }
    case 'feel': {
      const items=o.map(x=>K.FEEL.find(z=>z.e===x.e));
      if(items.some(z=>!z)){fail(t,lv,q,'item');break;}
      const hit=items.filter(z=>(lv===1?z.w:z.s)===said);
      if(hit.length!==1||hit[0]!==items[q.ans]) fail(t,lv,q,'answer');
      if(!uniq(items.map(z=>z.g||z.e))) fail(t,lv,q,'similar pictures');
      if(lv===1&&items.some(z=>z.lv)) fail(t,lv,q,'level');
      if(lv>1&&new Set(items.map(z=>z.f)).size!==1) fail(t,lv,q,'mixed sentence kinds');
      if(lv===1&&st.sub!==hit[0].j) fail(t,lv,q,'hint');
      break; }
    case 'ask': {
      const kind={'How many?':'num','What color?':'swatch','What shape?':'shape'}[said], pic=st.pic;
      if(!kind||!pic||pic.k!=='shapes'||pic.n<1||pic.n>5||!COLORS.includes(pic.c)||!SHAPES.includes(pic.s)){fail(t,lv,q,'parse');break;}
      if(lv===1&&kind==='shape') fail(t,lv,q,'level');
      const right=x=>x.k==='num'?x.n===pic.n:x.k==='swatch'?x.c===pic.c:x.k==='shape'?(x.s===pic.s&&x.c==='white'):false;
      const asked=o.filter(x=>x.k===kind);
      if(a.k!==kind||!right(a)||asked.filter(right).length!==1) fail(t,lv,q,'answer');
      if(asked.length!==(lv===3?2:1)) fail(t,lv,q,'options of the asked kind');
      if(!eq([...new Set(o.map(x=>x.k))].sort(),['num','shape','swatch'])) fail(t,lv,q,'kinds');
      if(o.some(x=>x.k==='shape'&&x.c!=='white')||o.some(x=>x.k==='swatch'&&!COLORS.includes(x.c))) fail(t,lv,q,'colour of options');
      const sw=o.filter(x=>x.k==='swatch').map(x=>x.c); if(sw.length===2&&colClash(sw[0],sw[1])) fail(t,lv,q,'similar colours');
      break; }
    case 'abc': {
      const ls=o.map(x=>x.t), X=said;
      if(!/^[A-Z]$/.test(X)||ls.some(c=>!/^[A-Za-z]$/.test(c))){fail(t,lv,q,'form');break;}
      if(lv===2){
        if(st.t!==X.toLowerCase()||a.t!==X||ls.some(c=>c!==c.toUpperCase())) fail(t,lv,q,'answer');
        if(!uniq(ls.map(c=>grp(UPLOOK,c)))) fail(t,lv,q,'look-alike capitals');
      }else{
        if(a.t!==X.toLowerCase()||ls.some(c=>c!==c.toLowerCase())||ls.filter(c=>c===X.toLowerCase()).length!==1) fail(t,lv,q,'answer');
        if(lv===1){ if(st.k!=='ltr'||st.t!==X) fail(t,lv,q,'stage'); if(!uniq(ls.map(c=>grp(LOWLOOK,c)))) fail(t,lv,q,'look-alike small letters'); if(X==='I'&&ls.includes('l')) fail(t,lv,q,'I and l'); }
        else{ if(!st.hide||st.t!==X) fail(t,lv,q,'stage'); if(!uniq(ls.map(c=>grp(NAMESOUND,c.toUpperCase())))) fail(t,lv,q,'letter names sound alike'); }
      }
      break; }
    case 'next': {
      const cells=st.cells, miss=cells.indexOf(null), ABC='abcdefghijklmnopqrstuvwxyz';
      if(cells.length!==4||miss<0||cells.filter(c=>c===null).length!==1){fail(t,lv,q,'cells');break;}
      const up=lv===1, pos=cells.map(c=>c===null?null:ABC.indexOf(c.toLowerCase()));
      if(cells.some(c=>c!==null&&(c!==(up?c.toUpperCase():c.toLowerCase())||!/^[A-Za-z]$/.test(c)))) fail(t,lv,q,'case');
      const step=lv===3?2:1, known=pos.findIndex(v=>v!==null), start=pos[known]-known*step;
      if(!pos.every((v,i)=>v===null||v===start+i*step)) fail(t,lv,q,'not a sequence');
      const want=start+miss*step;
      if(want<0||want>25) fail(t,lv,q,'outside alphabet');
      const ls=o.map(x=>ABC.indexOf(x.t.toLowerCase()));
      if(ls[q.ans]!==want||ls.filter(v=>v===want).length!==1||q.fill.toLowerCase()!==ABC[want]) fail(t,lv,q,'answer');
      if(ls.some(v=>pos.includes(v))) fail(t,lv,q,'option already shown');
      if(o.some(x=>x.t!==(up?x.t.toUpperCase():x.t.toLowerCase()))) fail(t,lv,q,'option case');
      if(lv===1&&miss!==3) fail(t,lv,q,'easy asks the next letter');
      if(lv===1&&said!==cells.slice(0,3).join(', ')) fail(t,lv,q,'spoken');
      break; }
    case 'first': {
      const w=K.W[q.tid]; if(!w||!w.p||w.en!==said||st.e!==w.e||st.first!==w.en){fail(t,lv,q,'word');break;}
      if(NOT_FIRST.test(w.en)) fail(t,lv,q,'unclear first sound');
      const L=w.en[0], ls=o.map(x=>x.t.toLowerCase().slice(-1));
      if(ls[q.ans]!==L||ls.filter(c=>c===L).length!==1) fail(t,lv,q,'answer');
      ls.forEach((c,i)=>{ if(i===q.ans)return;
        if(VOW.includes(c)) fail(t,lv,q,'vowel distractor');
        if((PLAUS[L]||L).includes(c)) fail(t,lv,q,'distractor can spell the same sound');
        if(lv<=2&&nearIn(NEAR_ALWAYS,L,c)) fail(t,lv,q,'b/v or l/r below hard');
        if(lv===1&&nearIn(NEAR_EASY,L,c)) fail(t,lv,q,'near sound at easy'); });
      if(o.some(x=>lv===1?!/^[A-Z][a-z]$/.test(x.t)||x.t[0].toLowerCase()!==x.t[1]:!/^[a-z]$/.test(x.t))) fail(t,lv,q,'letter form');
      break; }
    case 'read': {
      if(words.some(x=>!x)){fail(t,lv,q,'no word');break;}
      const hit=words.filter(x=>x.en===st.t);
      if(st.k!=='word'||hit.length!==1||hit[0]!==words[q.ans]) fail(t,lv,q,'answer');
      if(!uniq(words.map(x=>x.conf))) fail(t,lv,q,'look-alike pair');
      if(hit[0]&&(hit[0].r<1||hit[0].r>lv)) fail(t,lv,q,'word level');
      if(lv===1&&(lang!=='en'||said!==st.t)) fail(t,lv,q,'easy reads the word aloud');
      if(lv>1&&lang!=='ja') fail(t,lv,q,'word must not be read aloud');
      if(lv===1&&!uniq(words.map(x=>x.en[0]))) fail(t,lv,q,'same first letter at easy');
      if(lv===3&&words.filter(x=>x.en[0]===st.t[0]).length===4) fail(t,lv,q,'all same first letter');
      break; }
    case 'spell': {
      const w=K.W[q.tid], cells=st.cells, pos=cells.indexOf(null);
      if(!w||w.en!==said||st.e!==w.e||cells.length!==w.en.length||cells.filter(c=>c===null).length!==1||pos!==q.pos){fail(t,lv,q,'word');break;}
      const ls=o.map(x=>x.t), made=ls.map(c=>cells.map(x=>x===null?c:x).join(''));
      if(made[q.ans]!==w.en||made.filter(x=>x===w.en).length!==1||q.fill!==w.en[pos]) fail(t,lv,q,'answer');
      if(ls.some(c=>!/^[a-z]$/.test(c))) fail(t,lv,q,'letter form');
      const L=w.en[pos];
      if(lv===2){
        if(w.r!==1||!VOW.includes(L)||ls.some(c=>!VOW.includes(c))) fail(t,lv,q,'vowel question');
        const g=c=>'aou'.includes(c)?1:2; if(ls.some((c,i)=>i!==q.ans&&g(c)===g(L))) fail(t,lv,q,'vowels that sound alike');
      }else{
        if(VOW.includes(L)||ls.some(c=>VOW.includes(c))) fail(t,lv,q,'consonant question');
        if(lv===1&&(w.r!==1||(pos!==0&&pos!==w.en.length-1))) fail(t,lv,q,'easy: first or last letter');
        if(lv===3&&(w.r!==2||!canBlank(w.en,pos))) fail(t,lv,q,'position cannot be heard');
        const weak=isWeak(w.en,pos);
        ls.forEach((c,i)=>{ if(i===q.ans)return;
          if((PLAUS[L]||L).includes(c)) fail(t,lv,q,'distractor can spell the same sound');
          if((lv===1||weak)&&(nearIn(NEAR_ALWAYS,L,c)||nearIn(NEAR_EASY,L,c))) fail(t,lv,q,'near sound');
          if(weak&&STOP.includes(L)&&STOP.includes(c)) fail(t,lv,q,'two stops at a weak position'); });
      }
      break; }
    case 'num': {
      const n=val(said), ns=o.map(x=>x.n);
      if(!Number.isInteger(n)||o.some(x=>x.k!=='num')){fail(t,lv,q,'parse');break;}
      if(a.n!==n||ns.filter(x=>x===n).length!==1||!uniq(ns)) fail(t,lv,q,'answer');
      if(/\d/.test(st.t)) fail(t,lv,q,'digits shown');
      if(!eq(ns,[...ns].sort((x,y)=>x-y))) fail(t,lv,q,'order');
      const ok=lv===1?(n>=1&&n<=12&&st.dots===n):lv===2?((n>=11&&n<=20)||(n%10===0&&n<=100)):(n>=21&&n<=99&&n%10!==0);
      if(!ok||ns.some(x=>x<1||x>100)) fail(t,lv,q,'range');
      if(lv===2&&n>=13&&n<=19&&!ns.includes((n-10)*10)) fail(t,lv,q,'teen without its -ty partner');
      if(lv===2&&n>=30&&n<=90&&!ns.includes(n/10+10)) fail(t,lv,q,'-ty without its teen partner');
      if(lv===3){const r=(n%10)*10+Math.floor(n/10); if(r!==n&&!ns.includes(r)) fail(t,lv,q,'no reversed number');}
      break; }
    case 'math': {
      const m=/^([a-z-]+) (plus|minus|times) ([a-z-]+)$/.exec(said);
      if(!m){fail(t,lv,q,'parse');break;}
      const x=val(m[1]), y=val(m[3]), r=m[2]==='plus'?x+y:m[2]==='minus'?x-y:x*y, ns=o.map(z=>z.n);
      if(!Number.isInteger(r)||a.n!==r||ns.filter(z=>z===r).length!==1||!uniq(ns)) fail(t,lv,q,'answer');
      if(/\d/.test(st.t)||/\d/.test(st.sub||'')) fail(t,lv,q,'digits shown');
      if(ns.some(z=>z<1)||r<1||!eq(ns,[...ns].sort((p,z)=>p-z))) fail(t,lv,q,'range/order');
      if(lv===1&&(m[2]!=='plus'||r>10)) fail(t,lv,q,'easy level');
      if(lv===2&&(m[2]==='times'||x>20||y>10||r>20)) fail(t,lv,q,'normal level');
      const af=q.after.split(' is '); if(af.length!==2||af[0]!==said||val(af[1])!==r) fail(t,lv,q,'after');
      if(lv===3&&m[2]!=='times'&&x<11) fail(t,lv,q,'hard level');
      if(!q.reveal.endsWith('= '+r)) fail(t,lv,q,'reveal');
      break; }
    case 'clock': {
      const m=/^It's ([a-z]+) (o'clock|fifteen|thirty|forty-five)\.$/.exec(said);
      if(!m){fail(t,lv,q,'parse');break;}
      const h=UNIT[m[1]], mi={"o'clock":0,fifteen:15,thirty:30,'forty-five':45}[m[2]];
      if(!(h>=1&&h<=12)||o.some(x=>x.k!=='clock'||!(x.h>=1&&x.h<=12)||![0,15,30,45].includes(x.m))){fail(t,lv,q,'form');break;}
      const hit=o.filter(x=>x.h===h&&x.m===mi);
      if(hit.length!==1||hit[0]!==a) fail(t,lv,q,'answer');
      if(lv===1&&o.some(x=>x.m!==0)) fail(t,lv,q,'easy: on the hour');
      if(lv===2&&o.some(x=>x.m!==0&&x.m!==30)) fail(t,lv,q,'normal: hour and half');
      if(lv>1&&(new Set(o.map(x=>x.h)).size!==2||new Set(o.map(x=>x.m)).size!==2)) fail(t,lv,q,'2x2');
      if(lv===1&&st.sub!==h+'じ') fail(t,lv,q,'hint');
      break; }
    case 'nextnum': {
      const ns=o.map(x=>x.n); let want;
      const m1=/^What comes (after|before) ([a-z-]+)\?$/.exec(said), m2=/^([a-z-]+), ([a-z-]+), ([a-z-]+)\. What comes next\?$/.exec(said);
      if(m1){ const n=val(m1[2]); want=m1[1]==='after'?n+1:n-1; if(lv===3||(lv===1&&m1[1]!=='after')) fail(t,lv,q,'level');
        if(lv===2&&!(ns.includes(n-1)&&ns.includes(n+1))) fail(t,lv,q,'both neighbours must be offered'); }
      else if(m2){ const v=[val(m2[1]),val(m2[2]),val(m2[3])], d=v[1]-v[0]; if(lv!==3||d<2||v[2]-v[1]!==d) fail(t,lv,q,'not a skip count'); want=v[2]+d; }
      else {fail(t,lv,q,'parse');break;}
      if(!Number.isInteger(want)||a.n!==want||ns.filter(x=>x===want).length!==1||!uniq(ns)) fail(t,lv,q,'answer');
      if(/\d/.test(st.t)) fail(t,lv,q,'digits shown');
      if(ns.some(x=>x<1||x>100)||!eq(ns,[...ns].sort((x,y)=>x-y))) fail(t,lv,q,'range/order');
      if(val(q.after)!==want) fail(t,lv,q,'after');
      break; }
    default: fail(t,lv,q,'no validator');
    }
  }
}
// かく：出る字・ことば・文に かたよりや ぬけがないか
{
  const U=k=>stats[k].uniq, need=(k,n)=>{ if(U(k).size<n){console.log('NG write variety',k,U(k).size,'<',n);bad++;} };
  if(WRITE.size){
    need('trace1',26);need('trace2',26);need('copy1',52);
    const r1=K.W.filter(x=>x.r===1).length,r2=K.W.filter(x=>x.r===2).length;
    need('trace3',r1);need('copy2',r1);need('copy3',r2);need('wword1',r1);need('wword2',r1);need('wword3',r2);
    need('wsent1',K.SENT.filter(x=>x.lv===1).length);need('wsent2',K.SENT.filter(x=>x.lv<=2).length);need('wsent3',K.SENT.filter(x=>x.lv>=2).length);
  }
}
for(const k in stats){const s=stats[k]; if(s.mode.size){console.log(k.padEnd(10),'書きかた',[...s.mode].join('/').padEnd(6),' 種類',String(s.uniq.size).padStart(5));continue;} console.log(k.padEnd(10),'選択肢',[...s.opts].join('/'),' 正解位置',Object.keys(s.pos).sort().map(p=>Math.round(s.pos[p]/N*100)+'%').join(' '),' 種類',String(s.uniq.size).padStart(5),s.retry?(' 作り直し '+s.retry):'');}
// はなす：会話の形と、聞き取り（ear/）の用意
{
  const path=require('path'), dir=path.join(path.dirname(path.resolve(process.argv[2])),'ear'), J=JSON.parse(fs.readFileSync(path.join(dir,'ear.json'),'utf8')), tb=(m,x)=>{ if(bad<15)console.log('NG talk:',m,x||''); bad++; };
  const ear=require(path.join(dir,'ear.js')); ear.setLex(J); const seen={}, lines=new Set(), W=new Set();
  const plain=t=>t.replace(/[.,!?]/g,'').toLowerCase();
  for(const ty of K.TALKS.concat('mix')) for(const lv of [1,2,3]) for(let i=0;i<3000;i++){
    const now=new Date(Date.UTC(2026,0,1)+i*9.7*3600e3), S=K.talk.make(ty,lv,now), k=ty+lv; if(S.turns.length!==5) tb('やりとりが5つでない',k);
    const qs=S.turns.map(q=>q.q+(typeof q.ans==='number'?q.opts[q.ans].s:'')); if(ty!=='shop'&&!uniq(qs)) tb('同じ しつもんが2回',k+' '+qs);
    for(const q of S.turns){
      (seen[k]=seen[k]||new Set()).add(q.q); if(!K.talk.ja(q.q)) tb('日本語がない',q.q); if(!(q.opts.length>=1&&q.opts.length<=3)) tb('カードの数',q.q);
      if(typeof q.ans==='number'&&!q.opts[q.ans]) tb('正しい答えがない',q.q); if(!q.say&&!q.free&&q.ans===undefined) tb('ans がない',q.q);
      const all=q.opts.concat(q.more||[]); if(!uniq(all.map(o=>o.s))) tb('同じ答え',q.q+all.map(o=>o.s));
      if(q.q==='What day is it today?'&&q.opts[q.ans].s!=="It's "+['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][now.getDay()]+'.') tb('曜日',String(now));
      if(q.q==='What month is it now?'&&q.opts[q.ans].s!=="It's "+['January','February','March','April','May','June','July','August','September','October','November','December'][now.getMonth()]+'.') tb('月',String(now));
      if(/^How many .+\?$/.test(q.q)&&q.pic&&q.pic.k==='rep'&&['','One.','Two.','Three.','Four.','Five.','Six.'][q.pic.n]!==q.opts[q.ans].s) tb('数',q.q);
      if(/^Is it an? .+, or an? .+\?$/.test(q.q)&&!(q.pic&&q.opts.every(o=>q.q.includes(plain(o.s).replace(/^it's /,''))))) tb('どっち',q.q);
      for(const o of all){
        if(!o.v||!o.j||!o.r) tb('答えの中身',o.s); o.r.forEach(r=>{ if(!K.talk.ja(r)) tb('へんじの日本語がない',r); }); if(q.free) continue;
        const h=o.h; if(!h) tb('型がない',o.s); let G; try{ G=ear.graph(h); }catch(e){ tb(e.message,h); continue; } if(!G.fin.length||G.n<1) tb('型がおかしい',h);
        // お手本の言いかたが、型の言いかたに ふくまれているか
        if(!lines.has(o.s+'|'+h)){ lines.add(o.s+'|'+h); const forms=[[]]; let F=['']; for(const t of h.toLowerCase().match(/\[[^\]]*\]|\S+/g)){ const b=t[0]==='[', a=(b?t.slice(1,-1):t).split('/').map(x=>x.replace(/_/g,' ')); F=F.flatMap(f=>(b?[f]:[]).concat(a.map(x=>(f+' '+x).trim()))); } if(!F.includes(plain(o.s))) tb('お手本が型に合わない',o.s+' ← '+h); }
      }
    }
  }
  console.log('はなす'.padEnd(7),'しつもん',new Set(Object.values(seen).flatMap(s=>[...s])).size,' 答え',lines.size);
}
// 声：読み上げる文にぜんぶ音声があるか、voice/index.json とファイルの中身が合っているか
{
  const path=require('path'), dir=path.join(path.dirname(path.resolve(process.argv[2])),'voice'), vb=m=>{console.log('NG voice:',m);bad++;};
  const ix=JSON.parse(fs.readFileSync(path.join(dir,'index.json'),'utf8')), need=require(path.join(dir,'list.js')).list(K,html), sha=b=>require('crypto').createHash('sha256').update(b).digest('hex').slice(0,8);
  const ver=(html.match(/^var VOICE_VER='([0-9a-f]{8})';/m)||[])[1];
  if(ver!==ix.ver) vb('index.html の VOICE_VER '+ver+' と index.json の ver '+ix.ver+' がちがう');
  const buf={}, used={};
  for(const n in ix.packs){ const [f,v,size]=ix.packs[n]; buf[n]=fs.readFileSync(path.join(dir,f)); if(buf[n].length!==size||sha(buf[n])!==v) vb('ファイルが一覧と合わない '+f); used[n]=0; }
  for(const t in ix.clips){ const [n,o,l,ms]=ix.clips[t], b=buf[n];
    if(!b||o!==used[n]||o+l>b.length||b[o]!==0xFF||(b[o+1]&0xE0)!==0xE0) {vb('切り出す場所がおかしい '+t);continue;}   // mp3 のはじまりのしるし
    if(!(ms>=250&&ms<=8000)) vb('長さがおかしい '+t+' '+ms+'ミリ秒');
    used[n]+=l; if(!need[t]) vb('使っていない声 '+t); }
  for(const n in used) if(used[n]!==buf[n].length) vb('すきまがある '+n);
  const miss=Object.keys(need).filter(t=>!ix.clips[t]); if(miss.length) vb('声がない文 '+miss.length+'： '+miss.slice(0,12).join(' ｜ '));
  // 計算の文を3つに分けるきまりが、作った声の名前と合っているか
  for(const t in SAID) if(!K.clipsOf(t,ix.clips)) {vb('アプリから鳴らせない文 '+t);break;}
  console.log('声'.padEnd(9),'文',Object.keys(ix.clips).length,' 出題した文',Object.keys(SAID).length,' ファイル',(Object.values(buf).reduce((a,b)=>a+b.length,0)/1e6).toFixed(1)+'MB');
}
console.log(bad?('FAILED '+bad):'ALL OK  ('+(N*K.TYPES.length*3)+' 問)');
