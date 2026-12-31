/* 聞き取り（はなす タブ）。Web Worker の中で動く。声は この端末の中だけで調べ、どこにも送らない。
   こどもの声（16kHz）と、答えの型（EG.talk の h）を受けとり、どの答えに いちばん近いかの点数を返す。
     1. 声 → 80この高さごとの強さ（kaldi の fbank と同じ計算）
     2. encoder.onnx（sherpa-onnx の小さい聞き取りモデル。Apache License 2.0）を ONNX Runtime Web で動かし、40ミリ秒ごとの 特ちょう にする
     3. head.bin（日本語なまりの英語・こどもの高い声で育てた出口）で、英語の音39種類＋「音なし」の 確からしさにする
     4. 答えの型を 音の道すじに直して、その道を通る確からしさ（CTC）をくらべる
   受けとる：{cmd:'load',ver}／{cmd:'hear',id,x:Float32Array,pats:[型…]}
   返す：{cmd:'load',ok,ms}／{cmd:'hear',id,s:[点数…],n:[音の数…],free:いちばん自由に聞いたときの点数,empty:何も言っていない点数,ja:いちばん近い 日本語のことばの点数,jw:そのことば,jn:その音の数,ms}
   日本語のことば（ear.json の gar。わかんない・いぬ など）も いっしょに くらべて、日本語で答えたときに 英語の答えと まちがえないようにする */
'use strict';
var ort,ENC=null,HEAD=null,LEX=null,GAR=[],PRE='';
/* ---- 1. fbank ---- */
var FB=(function(){
  var N=512,W=400,S=160,M=80,win=new Float64Array(W),cos=new Float64Array(N/2),sin=new Float64Array(N/2),rev=new Uint16Array(N),mel=[],i,j,b;
  for(i=0;i<W;i++)win[i]=Math.pow(.5-.5*Math.cos(2*Math.PI*i/(W-1)),.85);
  for(i=0;i<N/2;i++){cos[i]=Math.cos(2*Math.PI*i/N);sin[i]=-Math.sin(2*Math.PI*i/N);}
  for(i=0;i<N;i++){j=0;for(b=0;b<9;b++)if(i>>b&1)j|=1<<(8-b);rev[i]=j;}
  var m=function(f){return 1127*Math.log(1+f/700);},lo=m(20),d=(m(7600)-lo)/(M+1);
  for(b=0;b<M;b++){var l=lo+b*d,c=l+d,r=c+d,w=[],s=-1;for(i=0;i<N/2;i++){var x=m(i*16000/N);if(x>l&&x<r){if(s<0)s=i;w.push(x<=c?(x-l)/(c-l):(r-x)/(r-c));}}mel.push([s,w]);}
  var re=new Float64Array(N),im=new Float64Array(N),pw=new Float64Array(N/2);
  return function(x){   // 返すのは [こま数, Float32Array(こま数×80)]
    var n=x.length,T=Math.floor((n+S/2)/S),out=new Float32Array(T*M),fr=new Float64Array(W),t,i,k,q,a,b,h,u,v,tr,ti;
    for(t=0;t<T;t++){
      var st=S*t+S/2-W/2,mean=0;
      for(i=0;i<W;i++){k=st+i;while(k<0||k>=n)k=k<0?-k-1:2*n-1-k;fr[i]=x[k];mean+=fr[i];}
      mean/=W;for(i=0;i<W;i++)fr[i]-=mean;
      for(i=W-1;i>0;i--)fr[i]-=.97*fr[i-1];fr[0]-=.97*fr[0];
      for(i=0;i<N;i++){k=rev[i];re[i]=k<W?fr[k]*win[k]:0;im[i]=0;}
      for(h=1;h<N;h<<=1){q=N/(h<<1);for(a=0;a<N;a+=h<<1)for(b=0;b<h;b++){u=a+b;v=u+h;k=b*q;tr=re[v]*cos[k]-im[v]*sin[k];ti=re[v]*sin[k]+im[v]*cos[k];re[v]=re[u]-tr;im[v]=im[u]-ti;re[u]+=tr;im[u]+=ti;}}
      for(i=0;i<N/2;i++)pw[i]=re[i]*re[i]+im[i]*im[i];
      for(i=0;i<M;i++){var e=0,s=mel[i][0],w=mel[i][1];for(k=0;k<w.length;k++)e+=w[k]*pw[s+k];out[t*M+i]=Math.log(Math.max(e,1.1920929e-7));}
    }
    return [T,out];
  };
})();
/* ---- 2. encoder ---- */
var CH=45,HOP=32,D=320;
function encode(x){
  var y=new Float32Array(x.length+7200);y.set(x);   // うしろに .45秒の無音を足す（さいごの音まで出しきる）
  var f=FB(y),T=f[0],F=f[1],st={},outs=[],k=0;
  ENC.inputNames.slice(1).forEach(function(n,i){var d=ST[i];st[n]=new ort.Tensor(d[0],d[0]==='int64'?new BigInt64Array(d[2]):new Float32Array(d[2]),d[1]);});
  function step(){
    if(k>=T){var n=0;outs.forEach(function(o){n+=o.length;});var a=new Float32Array(n);n=0;outs.forEach(function(o){a.set(o,n);n+=o.length;});return [a.length/D,a];}
    var c=new Float32Array(CH*80).fill(-15.9);c.set(F.subarray(k*80,Math.min(T,k+CH)*80));
    var feed=Object.assign({},st);feed[ENC.inputNames[0]]=new ort.Tensor('float32',c,[1,CH,80]);
    return ENC.run(feed).then(function(r){outs.push(r[ENC.outputNames[0]].data.slice());ENC.inputNames.slice(1).forEach(function(n,i){st[n]=r[ENC.outputNames[i+1]];});k+=HOP;return step();});
  }
  return Promise.resolve(step());
}
var ST=null;   // エンコーダーの はじめの状態の 型と大きさ（ear.json の st）
/* ---- 3. 出口（LayerNorm → 5こまの畳みこみ → 音の確からしさ） ---- */
function head(T,E){
  var H=HEAD.h,K=HEAD.k,P=K>>1,V=40,n=new Float32Array(T*D),a=new Float32Array(T*H),o=new Float32Array(T*V),t,i,j,k,s,m,v,w=HEAD.w1,g=HEAD.g,b=HEAD.b;
  for(t=0;t<T;t++){m=0;v=0;for(i=0;i<D;i++)m+=E[t*D+i];m/=D;for(i=0;i<D;i++){s=E[t*D+i]-m;v+=s*s;}v=Math.sqrt(v/D+1e-5);for(i=0;i<D;i++)n[t*D+i]=(E[t*D+i]-m)/v*g[i]+b[i];}
  for(t=0;t<T;t++)for(j=0;j<H;j++){
    s=HEAD.b1[j];
    for(k=0;k<K;k++){var q=t+k-P;if(q<0||q>=T)continue;var p=(j*K+k)*D,r=q*D;for(i=0;i<D;i++)s+=w[p+i]*n[r+i];}
    a[t*H+j]=s/(1+Math.exp(-s));   // SiLU
  }
  for(t=0;t<T;t++){
    var top=-1e9;for(j=0;j<V;j++){s=HEAD.b2[j];p=j*H;for(i=0;i<H;i++)s+=HEAD.w2[p+i]*a[t*H+i];o[t*V+j]=s;if(s>top)top=s;}
    s=0;for(j=0;j<V;j++)s+=Math.exp(o[t*V+j]-top);s=top+Math.log(s);for(j=0;j<V;j++)o[t*V+j]-=s;
  }
  return o;
}
/* ---- 4. 答えの型 → 音の道すじ → 点数 ---- */
// 道すじ：音の状態の列。lab[i]＝音の番号、pre[i]＝その前に来られる状態と重み（-1 は はじまり）、fin＝終われる状態
var SKIP={a:1,an:1,the:1,to:1,some:1,my:1,is:1,am:1,are:1,at:1,on:1,of:1,it:1,'do':1},GRA={},OPT=-.7,DROP=-2.3;
function graph(p){
  if(GRA[p])return GRA[p];
  var lab=[],pre=[],cur=[[-1,0]],n=0,words=0;   // cur：つぎの音の前に来られる状態
  function word(w,from){var o=[],pr=LEX[w];if(!pr)throw new Error('読みがない：'+w);pr.forEach(function(ph){var f=from;ph.forEach(function(x){lab.push(x);pre.push(f);f=[[lab.length-1,0]];});o=o.concat(f);});n+=pr[0].length;return o;}
  var toks=p.toLowerCase().match(/\[[^\]]*\]|\S+/g);
  toks.forEach(function(k){
    var opt=k.charAt(0)==='[',out=[],n0=n,big=0;
    (opt?k.slice(1,-1):k).split('/').forEach(function(a){
      var f=cur,m=n0;n=0;a.replace(/_/g,' ').split(' ').forEach(function(w){var g=word(w,f);if(SKIP[w]&&!opt&&toks.length>1)g=g.concat(f.map(function(x){return [x[0],x[1]+DROP];}));f=g;});
      out=out.concat(f);big=Math.max(big,n);
    });
    n=n0+(opt?0:big);if(opt)out=out.map(function(x){return [x[0],x[1]];}).concat(cur.map(function(x){return [x[0],x[1]+OPT];}));else words++;
    cur=out;
  });
  return GRA[p]={lab:lab,pre:pre,fin:cur.filter(function(x){return x[0]>=0;}),n:n};
}
var LZ=-1e30;
function la(a,b){if(a<b){var t=a;a=b;b=t;}var d=b-a;return d<-36?a:a+Math.log1p(Math.exp(d));}
function ctc(G,T,L){
  var S=G.lab.length,l=new Float64Array(S).fill(LZ),b=new Float64Array(S).fill(LZ),l2=new Float64Array(S),b2=new Float64Array(S),st=0,t,i,j,z,p,q;   // l：いま その音／b：その音のあとの 音なし／st：まだ何も言っていない
  for(t=0;t<T;t++){
    var o=t*40;
    for(i=0;i<S;i++){
      z=l[i];p=G.pre[i];
      for(j=0;j<p.length;j++){q=p[j][0];var v=q<0?st:G.lab[q]===G.lab[i]?b[q]:la(b[q],l[q]);if(v>LZ/2)z=la(z,v+p[j][1]);}
      l2[i]=z>LZ/2?z+L[o+G.lab[i]]:LZ;z=la(b[i],l[i]);b2[i]=z>LZ/2?z+L[o]:LZ;
    }
    st+=L[o];p=l;l=l2;l2=p;p=b;b=b2;b2=p;
  }
  z=LZ;G.fin.forEach(function(f){z=la(z,la(l[f[0]],b[f[0]])+f[1]);});return z;
}
function score(T,L,pats){
  var free=0,empty=0,t,j;for(t=0;t<T;t++){var m=-1e9;for(j=0;j<40;j++)if(L[t*40+j]>m)m=L[t*40+j];free+=m;empty+=L[t*40];}
  var g=pats.map(graph),ja=LZ,jw='',jn=3;GAR.forEach(function(w){var x=graph(w),v=ctc(x,T,L)-(x.n<4?2:0);if(v>ja){ja=v;jw=w;jn=x.n;}});   // 短いことばは にたものが多いので 少し引く
  return {s:g.map(function(x){return ctc(x,T,L);}),n:g.map(function(x){return x.n;}),free:free,empty:empty,ja:ja,jw:jw,jn:jn};
}
/* ---- 用意と やりとり ---- */
function get(u,k){return fetch(PRE+u).then(function(r){if(!r.ok)throw new Error(u+' '+r.status);return r[k]();});}
function f16(u,n){var o=new Float32Array(n);for(var i=0;i<n;i++){var h=u[i],s=h>>15?-1:1,e=h>>10&31,m=h&1023;o[i]=e?s*Math.pow(2,e-15)*(1+m/1024):s*Math.pow(2,-14)*m/1024;}return o;}
function setLex(j){LEX=Object.assign({},j.lex,j.gar);GAR=Object.keys(j.gar||{});GRA={};}
function setHead(buf,j){var u=new Uint16Array(buf),p=0,take=function(n){var o=f16(u.subarray(p,p+n),n);p+=n;return o;},H=j.h,K=j.k;HEAD={h:H,k:K,g:take(D),b:take(D),w1:take(H*K*D),b1:take(H),w2:take(40*H),b2:take(40)};if(p!==u.length)throw new Error('head');}
function load(ver){
  var t0=Date.now(),q='?v='+ver;
  importScripts('ort-1.18.0/ort.wasm-core.min.js');ort=self.ort;ort.env.wasm.wasmPaths=new URL('ort-1.18.0/',self.location.href).href;ort.env.wasm.numThreads=1;ort.env.wasm.proxy=false;ort.env.wasm.simd=true;ort.env.logLevel='error';
  return Promise.all([get('ear.json'+q,'json'),get('head.bin'+q,'arrayBuffer'),get('encoder.onnx'+q,'arrayBuffer')]).then(function(r){
    setLex(r[0]);ST=r[0].st.map(function(s){return [s[0]?'int64':'float32',s.slice(1),s.slice(1).reduce(function(a,b){return a*b;},1)];});setHead(r[1],r[0]);
    return ort.InferenceSession.create(new Uint8Array(r[2]),{executionProviders:['wasm'],graphOptimizationLevel:'all'});
  }).then(function(s){ENC=s;return hear(new Float32Array(4000),['yes']);}).then(function(){return Date.now()-t0;});   // 1回 からで動かして、1回めの おそさを なくす
}
function hear(x,pats){return encode(x).then(function(e){return score(e[0],head(e[0],e[1]),pats);});}
var QUE=Promise.resolve();   // 1つずつ じゅんばんに調べる
if(typeof importScripts==='function')self.onmessage=function(ev){
  var m=ev.data,t0=Date.now();
  if(m.cmd==='load')load(m.ver).then(function(ms){self.postMessage({cmd:'load',ok:true,ms:ms});},function(e){self.postMessage({cmd:'load',ok:false,err:String(e&&e.message||e)});});
  else if(m.cmd==='hear')QUE=QUE.then(function(){t0=Date.now();return hear(m.x,m.pats);}).then(function(r){r.cmd='hear';r.id=m.id;r.ms=Date.now()-t0;self.postMessage(r);},function(e){self.postMessage({cmd:'hear',id:m.id,err:String(e&&e.message||e)});});
};
else if(typeof module!=='undefined')module.exports={FB:FB,score:score,graph:graph,setLex:setLex,setHead:setHead,head:head};
