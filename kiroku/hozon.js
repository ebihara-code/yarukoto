/* アプリの記録のバックアップ（hozon.js）
   アプリの中の記録（カード・シール・答えの記録など。localStorage に入っているもの）の控えを、
   利用記録と同じ受け口（GAS のウェブアプリ）へ送り、Googleスプレッドシートの「バックアップ」シートに置く。
   - kiroku.js が、利用記録を送る端末（iPad と、送り先を設定した端末）でだけ、同じ版で読みこむ。
   - 送るのは、そのアプリの記録だけ（ほかのアプリの記録や kiroku: のキーは送らない）。記録が空のあいだは送らない。
   - 記録が変わっていて、前に送ってから30分たっていたら送る（開いて20秒後・5分ごと・画面を閉じたときに確かめる）。
     受け口の返事（{ok:true}）を読んで、保存できたかを確かめる。保存できていないあいだは、送りなおす。
     シートには、アプリと保存場所（ホーム画面のアプリ／Safari）ごとに、1日1行で7日分が残る。
   - もどすとき：シートの「データ」のセルをコピーして、このファイルが出す「バックアップから もどす」の画面にはりつける。
     受け口は書きこむだけで、控えを読み出すことはできないので、もどすのは はりつけで行う。
   - 記録が空のとき（アイコンを作りなおした直後など）は、もどす画面への入り口を出す
     （画面の上に、40秒だけ）。チェックリストは、設定の「バックアップ」からも開ける（KIROKU_HOZON.open()）。
   くわしくは kiroku/CLAUDE.md */
(function () {
  'use strict';
  var W = window, D = document, K = W.__kiroku, LS;
  if (W.KIROKU_HOZON || !K || !K.app || !K.url) return;
  try { LS = W.localStorage; } catch (e) { LS = null; }
  if (!LS || !W.fetch || !W.Promise || !W.TextEncoder || !W.TextDecoder || !W.Uint8Array || !W.btoa || !W.atob) return;

  /* ===== アプリごとの、控えるキーと「めやす」（シートで見分けるための数） ===== */
  function parse(s, d) { try { var o = JSON.parse(s); return o == null ? d : o; } catch (e) { return d; } }
  function size(o) { return o && typeof o === 'object' ? Object.keys(o).length : 0; }
  var DEFS = {
    yarukoto: {
      name: 'やることチェックリスト', re: /^ycl:/,
      sum: function (keys) {
        var st = parse(keys['ycl:settings'], {}), runs = parse(keys['ycl:runs'], []), gone = parse(keys['ycl:gone'], []);
        if (!st || typeof st !== 'object') st = {};
        if (!Array.isArray(runs)) runs = [];
        var hid = {}, resetAt = +st.resetAt || 0, nr = 0, nc = 0;
        if (Array.isArray(gone)) gone.forEach(function (id) { hid[id] = 1; });
        runs.forEach(function (r) {
          if (!r || typeof r !== 'object' || !(r.startedAt >= resetAt) || hid[r.id]) return;
          nr++;
          if (r.result === 'success') nc += (Array.isArray(r.cards) && r.cards.length) ? r.cards.length : (r.card ? 1 : 0);
        });
        var names = [];
        if (Array.isArray(st.kids)) {
          st.kids.slice(0, st.kidCount === 2 ? 2 : 1).forEach(function (k) {
            var n = k && typeof k.name === 'string' ? k.name.trim().slice(0, 12) : '';
            if (n) names.push(n);
          });
        }
        return { n: nr + (st.updatedAt > 0 ? 1 : 0), text: 'カード ' + nc + 'まい・記録 ' + nr + '回' + (names.length ? '（' + names.join('・') + '）' : '') };
      }
    },
    asobi: {
      name: 'かず・ことば・えいご あそび', re: /^kazukatachi-v1$/,
      sum: function (keys) {
        var s = parse(keys['kazukatachi-v1'], {}), n = 0;
        if (!s || typeof s !== 'object') s = {};
        if (s.zk && typeof s.zk === 'object') Object.keys(s.zk).forEach(function (k) { n += +s.zk[k] > 0 ? +s.zk[k] : 0; });
        var ev = Array.isArray(s.evo) ? s.evo.length : 0;
        return { n: n + ev, text: 'シール ' + n + 'まい' + (ev ? '・しんか ' + ev + 'こ' : '') };
      }
    },
    eigo: {
      name: 'えいご あそび', re: /^eigo-v1$/,
      sum: function (keys) {
        var s = parse(keys['eigo-v1'], {}), stars = 0;
        if (!s || typeof s !== 'object') s = {};
        var n = Array.isArray(s.cards) ? s.cards.length : 0;
        if (s.clear && typeof s.clear === 'object') Object.keys(s.clear).forEach(function (g) { if (Array.isArray(s.clear[g])) s.clear[g].forEach(function (x) { if (x) stars++; }); });
        return { n: n + stars + size(s.evo), text: 'カード ' + n + 'まい・★ ' + stars + 'こ' };
      }
    },
    sansu8: {
      name: 'さんすうけんてい 8きゅう', re: /^sansu8\./, skip: /^sansu8\.db\._t$/,
      sum: function (keys) {
        var days = size(parse(keys['sansu8.db.records'], {})), ex = size(parse(keys['sansu8.db.exams'], {})), ta = size(parse(keys['sansu8.db.timeattack'], {}));
        return { n: days + ex + ta, text: '練習 ' + days + '日ぶん・本番もぎ ' + ex + '回・タイムアタック ' + ta + '回' };
      }
    }
  };
  var app = K.app, A = DEFS[app];
  if (!A) return;
  var name = K.name || A.name, dev = String(K.dev || '').slice(0, 20), url = K.url;

  var WAIT = 30 * 60000;         // 記録が変わっても、前に送ってからこの時間は送らない
  var WAIT_HIDE = 2 * 60000;     // 画面を閉じたときは、この時間でよい（使い終わりの記録をすぐ控える）
  var RETRY = 30 * 60000;        // 送れなかったとき、送りなおすまで
  var RETRY_NG = 6 * 3600000;    // 受け口に受けとってもらえなかったとき、送りなおすまで（開いたままのとき）
  var RETRY_OPEN = 10 * 60000;   // 受けとってもらえていないとき、アプリを開いた・もどってきたら、この時間で送りなおす
  var AGAIN = 24 * 3600000;      // 受けとりを確かめられない送り方のとき、変わっていなくても送りなおすまで
  var CHECK = 5 * 60000;         // 確かめる間かく
  var MAX = 45000 * 12;          // 送れるデータの大きさ（受け口の上限）
  var MAX_KEYS = 4000000;        // もどすデータの大きさの上限
  var STKEY = 'kiroku:b:' + app, IDKEY = 'kiroku:bid';

  var home = false;
  try { home = navigator.standalone === true || !!(W.matchMedia && W.matchMedia('(display-mode: standalone)').matches); } catch (e) { home = false; }
  var mode = home ? 'home' : 'browser';
  var ver = '';
  try { ver = (/[?&]v=([A-Za-z0-9._-]{1,40})/.exec((D.currentScript && D.currentScript.src) || '') || [])[1] || ''; } catch (e) { ver = ''; }

  function now() { return Date.now(); }
  function get(k) { try { return LS.getItem(k); } catch (e) { return null; } }
  function put(k, v) { try { LS.setItem(k, v); return true; } catch (e) { return false; } }
  function rid() {
    var a = 'b', b, i;
    try { b = crypto.getRandomValues(new Uint32Array(2)); } catch (e) { b = [Math.random() * 4294967296, Math.random() * 4294967296]; }
    for (i = 0; i < 2; i++) a += ('000000' + (Math.floor(b[i]) % 2176782336).toString(36)).slice(-6);
    return a;
  }
  /** この保存場所のしるし（ホーム画面のアイコンごと・Safari ごとに別になる） */
  function bid() {
    var id = get(IDKEY);
    if (!id || !/^b[a-z0-9]{8,24}$/.test(id)) { id = rid(); put(IDKEY, id); }
    return id;
  }
  function collect() {
    var names = [], keys = {}, i, k;
    try {
      for (i = 0; i < LS.length; i++) {
        k = LS.key(i);
        if (typeof k === 'string' && A.re.test(k) && !(A.skip && A.skip.test(k))) names.push(k);
      }
    } catch (e) { /* 読めない分は入れない */ }
    names.sort();
    names.forEach(function (k) { var v = get(k); if (typeof v === 'string') keys[k] = v; });
    return keys;
  }
  function hash(s) {
    var h = 2166136261, i;
    for (i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(36) + '.' + s.length;
  }
  function state() {
    var o = parse(get(STKEY), null);
    return o && typeof o === 'object' ? o : {};
  }

  /* ===== つめる・ほどく（gzip して、英数字と - _ だけの文字にする） ===== */
  function b64url(bytes) {
    var s = '', i;
    for (i = 0; i < bytes.length; i += 32768) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 32768));
    return W.btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function unb64url(s) {
    s = s.replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    var bin = W.atob(s), out = new Uint8Array(bin.length), i;
    for (i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function pipe(bytes, make) {
    return new Promise(function (ok) { ok(new Response(new Blob([bytes]).stream().pipeThrough(make())).arrayBuffer()); })
      .then(function (b) { return new Uint8Array(b); });
  }
  function pack(text) {
    var bytes = new TextEncoder().encode(text);
    var plain = function () { return 'p' + b64url(bytes); };
    if (!W.CompressionStream || !W.Response || !W.Blob) return Promise.resolve(plain());
    return pipe(bytes, function () { return new CompressionStream('gzip'); }).then(function (z) { return 'g' + b64url(z); }, plain);
  }
  function unpack(data) {
    var kind = data.charAt(0), bytes;
    try { bytes = unb64url(data.slice(1)); } catch (e) { return Promise.reject(new Error('data')); }
    if (kind === 'p') return Promise.resolve(new TextDecoder().decode(bytes));
    if (kind !== 'g') return Promise.reject(new Error('data'));
    if (!W.DecompressionStream || !W.Response || !W.Blob) return Promise.reject(new Error('nogzip'));
    return pipe(bytes, function () { return new DecompressionStream('gzip'); })
      .then(function (u) { return new TextDecoder().decode(u); }, function () { throw new Error('data'); });
  }

  /* ===== 送る ===== */
  /** 受け口の返事（{ok:true} など）を読む。読めない送り方しかできないときは blind:true（送ったが、受けとりは確かめられない） */
  function post(body, blind) {
    var opt = { method: 'POST', mode: blind ? 'no-cors' : 'cors', credentials: 'omit', cache: 'no-store', redirect: 'follow', body: body };
    var p;
    try { p = fetch(url, opt); } catch (e) { p = Promise.reject(e); }
    if (blind) return p.then(function () { return { blind: true }; }, function () { return null; });
    return p.then(function (r) { return r.text(); }).then(function (t) {
      var o = parse(t, null);
      return o && typeof o === 'object' && typeof o.ok === 'boolean' ? o : { ok: false, err: 'reply' };
    }, function () {
      // 返事を読めない（受け口の返事が読める形でない・つながらない）：読まない送り方で、もう一度送る
      return post(body, true);
    });
  }
  var busy = false;
  function sendNow() {
    if (busy) return Promise.resolve({ ok: false, why: 'busy' });
    var keys = collect(), sum = A.sum(keys);
    if (!sum.n) return Promise.resolve({ ok: false, why: 'empty' });
    var t = now(), h = hash(JSON.stringify(keys)), id = bid(), prev = state();
    var inner = JSON.stringify({ v: 1, app: app, name: name, id: id, mode: mode, dev: dev, at: t, ver: ver, sum: sum.text, keys: keys });
    busy = true;
    var done = function (st, res) { busy = false; put(STKEY, JSON.stringify(st)); return res; };
    return pack(inner).then(function (data) {
      if (data.length > MAX) return done({ h: h, t: t, ok: 0, err: 'big', okAt: prev.okAt || 0, blind: prev.blind || 0 }, { ok: false, why: 'big' });
      var body = JSON.stringify({ t: 'bk', v: 1, app: app, name: name, id: id, at: t, mode: mode, dev: dev, sum: sum.text, data: data });
      return post(body, prev.blind === 1).then(function (r) {
        if (!r) return done({ h: prev.h || '', t: t, ok: 0, err: 'net', okAt: prev.okAt || 0, blind: prev.blind || 0 }, { ok: false, why: 'net' });
        if (r.blind) return done({ h: h, t: t, ok: 2, err: '', okAt: t, blind: 1 }, { ok: true, why: 'blind' });
        if (r.ok) return done({ h: h, t: t, ok: 1, err: '', okAt: t, blind: 0 }, { ok: true, why: '' });
        return done({ h: h, t: t, ok: 0, err: String(r.err || 'ng').slice(0, 20), okAt: prev.okAt || 0, blind: 0 }, { ok: false, why: String(r.err || 'ng').slice(0, 20) });
      });
    }).then(null, function () { busy = false; return { ok: false, why: 'error' }; });
  }
  function maybe(reason) {
    if (busy || D.visibilityState === 'prerender') return;
    var st = state(), t = now(), since = t - (+st.t || 0);
    if (since < 0) since = Infinity;   // 時計が戻っていたとき
    var keys = collect();
    if (!A.sum(keys).n) return;
    var changed = hash(JSON.stringify(keys)) !== st.h;
    var go;
    if (!st.t) go = true;
    else if (st.ok === 0) go = since >= ((reason === 'load' || reason === 'show') ? RETRY_OPEN : (st.err === 'net' || changed ? RETRY : RETRY_NG));
    else if (changed) go = since >= (reason === 'hide' ? WAIT_HIDE : WAIT);
    else go = st.ok === 2 && since >= AGAIN;
    if (go) sendNow();
  }

  /* ===== もどす ===== */
  function readPaste(text) {
    var parts = [], total = 0, bad = false;
    String(text || '').split(/[\s"',]+/).forEach(function (tok) {
      var m = /^bk(\d{1,2})of(\d{1,2})\.([A-Za-z0-9_-]+)$/.exec(tok);
      if (!m) return;
      var i = +m[1], n = +m[2];
      if (!n || i < 1 || i > n || (total && n !== total)) { bad = true; return; }
      total = n;
      parts[i - 1] = m[3];
    });
    if (!total) return { err: 'none' };
    var have = 0, i;
    for (i = 0; i < total; i++) if (parts[i]) have++;
    if (bad || have < total) return { err: 'part', have: have, total: total };
    return { data: parts.join('') };
  }
  function readBackup(text) {
    var p = readPaste(text);
    if (p.err) return Promise.resolve(p);
    return unpack(p.data).then(function (json) {
      var o = parse(json, null);
      if (!o || typeof o !== 'object' || o.v !== 1 || typeof o.app !== 'string' || !o.keys || typeof o.keys !== 'object' || Array.isArray(o.keys)) return { err: 'data' };
      if (o.app !== app) return { err: 'app', app: o.app, name: typeof o.name === 'string' ? o.name.slice(0, 30) : '' };
      var names = Object.keys(o.keys), keys = {}, len = 0, ok = names.length > 0;
      names.forEach(function (k) {
        var v = o.keys[k];
        if (typeof v !== 'string' || !A.re.test(k) || (A.skip && A.skip.test(k))) { ok = false; return; }
        keys[k] = v;
        len += k.length + v.length;
      });
      if (!ok || len > MAX_KEYS) return { err: 'data' };
      return { keys: keys, at: isFinite(o.at) ? +o.at : 0, mode: o.mode === 'home' ? 'home' : 'browser', dev: typeof o.dev === 'string' ? o.dev.slice(0, 20) : '', sum: A.sum(keys).text };
    }, function (e) { return { err: e && e.message === 'nogzip' ? 'nogzip' : 'data' }; });
  }
  /** いまの記録を、控えの内容に入れかえる。入れかえたあとは、開いているアプリが古い内容で上書きしないように保存を止める（すぐ読みこみなおす） */
  function apply(keys) {
    var old = collect();
    var wipe = function () { Object.keys(collect()).forEach(function (k) { LS.removeItem(k); }); };
    try {
      wipe();
      Object.keys(keys).forEach(function (k) { LS.setItem(k, keys[k]); });
    } catch (e) {
      try { wipe(); Object.keys(old).forEach(function (k) { LS.setItem(k, old[k]); }); } catch (e2) { /* もとに戻せない分はそのまま */ }
      return false;
    }
    try { W.__yclFreeze = true; } catch (e) {}
    try {
      var SP = W.Storage && W.Storage.prototype;
      if (SP) { SP.setItem = function () {}; SP.removeItem = function () {}; SP.clear = function () {}; }
    } catch (e) {}
    return true;
  }

  /* ===== 画面（もどす画面と、その入り口） ===== */
  var CSS = [
    ':host{all:initial}',
    '*{box-sizing:border-box;margin:0;padding:0;font-family:-apple-system,BlinkMacSystemFont,"Hiragino Sans","Hiragino Kaku Gothic ProN","Noto Sans JP",sans-serif}',
    '.veil{position:fixed;inset:0;z-index:2147483600;background:rgba(20,24,32,.55);display:flex;align-items:center;justify-content:center;padding:16px;overflow:auto}',
    '.box:focus{outline:none}',
    '.box{background:#fff;color:#1f2430;width:100%;max-width:600px;max-height:100%;overflow:auto;border-radius:18px;padding:22px 22px 18px;box-shadow:0 12px 40px rgba(0,0,0,.3);font-size:16px;line-height:1.7}',
    'h2{font-size:21px;line-height:1.4;margin-bottom:8px}',
    'p{margin:8px 0}',
    'ol{margin:8px 0 8px 1.5em}',
    'li{margin:4px 0}',
    'textarea{display:block;width:100%;height:112px;margin:12px 0 4px;padding:10px 12px;border:2px solid #b9c2d0;border-radius:12px;font-size:16px;line-height:1.4;color:#1f2430;background:#fff;resize:none;word-break:break-all}',
    'textarea:focus{outline:3px solid #8ab4f8;outline-offset:1px;border-color:#2b6cb0}',
    '.msg{min-height:1.7em;color:#b42318;font-weight:600}',
    '.row{display:flex;flex-wrap:wrap;gap:10px;justify-content:flex-end;margin-top:14px}',
    'button{-webkit-appearance:none;appearance:none;min-height:48px;padding:10px 20px;border-radius:999px;border:2px solid #b9c2d0;background:#fff;color:#1f2430;font-size:16px;font-weight:700;line-height:1.3;cursor:pointer;touch-action:manipulation}',
    'button.main{background:#1f5fbf;border-color:#1f5fbf;color:#fff}',
    'button.warn{background:#b42318;border-color:#b42318;color:#fff}',
    'button:focus-visible{outline:3px solid #8ab4f8;outline-offset:2px}',
    'dl{margin:12px 0;border:1px solid #d5dbe5;border-radius:12px;padding:6px 14px}',
    'dl div{display:flex;gap:12px;padding:7px 0;border-top:1px solid #e6eaf0}',
    'dl div:first-child{border-top:0}',
    'dt{flex:0 0 7.5em;color:#5a6474;font-size:14px;padding-top:2px}',
    'dd{flex:1;font-weight:600;word-break:break-word}',
    '.note{color:#5a6474;font-size:14px}',
    '.bar{position:fixed;left:50%;top:calc(10px + env(safe-area-inset-top,0px));transform:translateX(-50%);z-index:2147483500;display:flex;align-items:center;gap:10px;width:max-content;max-width:calc(100vw - 24px);background:#1f2430;color:#fff;border-radius:16px;padding:10px 10px 10px 16px;box-shadow:0 6px 24px rgba(0,0,0,.3);font-size:15px;line-height:1.5}',
    '.bar span{flex:1;min-width:0}',
    '.bar button{min-height:44px;padding:8px 16px;font-size:15px;border-color:#fff;background:#fff;color:#1f2430;white-space:nowrap}',
    '.bar button.x{min-width:44px;padding:8px;background:transparent;color:#fff;border-color:transparent;font-size:20px}'
  ].join('');
  var host = null, root = null, veil = null, bar = null, barTimer = 0;
  function el(tag, cls, text) {
    var e = D.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function ensureRoot() {
    if (root) return root;
    host = D.createElement('div');
    host.id = 'kiroku-hozon';
    root = host.attachShadow ? host.attachShadow({ mode: 'open' }) : host;
    var st = D.createElement('style');
    st.textContent = CSS;
    root.appendChild(st);
    (D.body || D.documentElement).appendChild(host);
    // この画面の中の操作を、うしろのアプリに伝えない
    ['click', 'pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchend', 'keydown', 'keyup', 'keypress', 'input', 'paste'].forEach(function (ev) {
      host.addEventListener(ev, function (e) { e.stopPropagation(); });
    });
    return root;
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function when(ms) {
    if (!(ms > 0)) return 'わかりません';
    var d = new Date(ms);
    return (d.getMonth() + 1) + '月' + d.getDate() + '日（' + '日月火水木金土'.charAt(d.getDay()) + '）' + d.getHours() + ':' + pad(d.getMinutes());
  }
  function modeName(m) { return m === 'home' ? 'ホーム画面のアプリ' : 'ブラウザ（Safariなど）'; }
  function closePanel() {
    if (veil && veil.parentNode) veil.parentNode.removeChild(veil);
    veil = null;
  }
  function openPanel() {
    hideBar();
    ensureRoot();
    closePanel();
    veil = el('div', 'veil');
    var box = el('div', 'box');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', 'バックアップから もどす');
    box.tabIndex = -1;
    veil.appendChild(box);
    veil.addEventListener('keydown', function (e) { if (e.key === 'Escape') closePanel(); });
    root.appendChild(veil);
    stepPaste(box);
    try { box.focus(); } catch (e) {}
  }
  function stepPaste(box) {
    box.textContent = '';
    box.appendChild(el('h2', '', 'バックアップから もどす'));
    box.appendChild(el('p', '', '「' + name + '」の記録を、Googleスプレッドシートのバックアップから もどします。'));
    var ol = el('ol');
    ['Googleスプレッドシート「アプリの利用記録」の「バックアップ」シートを開く',
      '「' + name + '」の行から、もどしたい日の「データ」のセルをコピーする',
      '下のわくに はりつける'].forEach(function (t) { ol.appendChild(el('li', '', t)); });
    box.appendChild(ol);
    var ta = el('textarea');
    ta.setAttribute('aria-label', 'バックアップのデータ');
    ta.setAttribute('placeholder', 'ここに はりつけ');
    ta.setAttribute('autocomplete', 'off');
    ta.setAttribute('autocapitalize', 'off');
    ta.setAttribute('autocorrect', 'off');
    ta.setAttribute('spellcheck', 'false');
    box.appendChild(ta);
    var msg = el('p', 'msg');
    msg.setAttribute('role', 'status');
    box.appendChild(msg);
    var row = el('div', 'row');
    var bClose = el('button', '', 'とじる'), bPaste = el('button', '', 'はりつける'), bNext = el('button', 'main', 'つぎへ');
    bClose.type = bPaste.type = bNext.type = 'button';
    row.appendChild(bClose);
    if (navigator.clipboard && navigator.clipboard.readText) row.appendChild(bPaste);
    row.appendChild(bNext);
    box.appendChild(row);
    var seq = 0;
    var check = function () {
      var my = ++seq, text = ta.value;
      if (!text.trim()) { msg.textContent = 'データを はりつけてください。'; return; }
      msg.textContent = '';
      readBackup(text).then(function (r) {
        if (my !== seq || !veil) return;
        if (r.err === 'none') msg.textContent = 'バックアップのデータが見つかりません。「データ」のセルをコピーして、はりつけてください。';
        else if (r.err === 'part') msg.textContent = 'データが足りません（' + r.total + 'こ中 ' + r.have + 'こ）。右の「データのつづき」のセルも一緒にコピーしてください。';
        else if (r.err === 'app') msg.textContent = 'これは「' + ((DEFS[r.app] && DEFS[r.app].name) || r.name || 'ほかのアプリ') + '」のバックアップです。そのアプリを開いて、そこで もどしてください。';
        else if (r.err === 'nogzip') msg.textContent = 'このブラウザでは、このバックアップを もどせません。';
        else if (r.err) msg.textContent = 'データを読めませんでした。もう一度コピーして、はりつけてください。';
        else stepConfirm(box, r);
      });
    };
    bClose.addEventListener('click', closePanel);
    bNext.addEventListener('click', check);
    bPaste.addEventListener('click', function () {
      navigator.clipboard.readText().then(function (t) { if (!veil) return; ta.value = t || ''; check(); },
        function () { msg.textContent = 'わくを長押しして「ペースト」を選んでください。'; try { ta.focus(); } catch (e) {} });
    });
    ta.addEventListener('paste', function () { setTimeout(check, 0); });
  }
  function stepConfirm(box, r) {
    box.textContent = '';
    box.appendChild(el('h2', '', 'このバックアップに もどしますか？'));
    var dl = el('dl');
    [['アプリ', name], ['保存した日時', when(r.at)], ['保存した場所', modeName(r.mode) + (r.dev ? '・' + r.dev : '')], ['バックアップの内容', r.sum], ['いまの内容', A.sum(collect()).text]].forEach(function (x) {
      var d = el('div');
      d.appendChild(el('dt', '', x[0]));
      d.appendChild(el('dd', '', x[1]));
      dl.appendChild(d);
    });
    box.appendChild(dl);
    box.appendChild(el('p', '', 'もどすと、いまの記録は消えて、バックアップの内容に入れかわります。'));
    var msg = el('p', 'msg');
    msg.setAttribute('role', 'status');
    box.appendChild(msg);
    var row = el('div', 'row');
    var bBack = el('button', '', 'やめる'), bGo = el('button', 'warn', 'もどす');
    bBack.type = bGo.type = 'button';
    row.appendChild(bBack);
    row.appendChild(bGo);
    box.appendChild(row);
    bBack.addEventListener('click', closePanel);
    bGo.addEventListener('click', function () {
      bGo.disabled = true;
      if (!apply(r.keys)) { bGo.disabled = false; msg.textContent = 'もどせませんでした（いまの記録は そのままです）。'; return; }
      box.textContent = '';
      box.appendChild(el('h2', '', 'もどしました'));
      box.appendChild(el('p', '', '読みこみなおします…'));
      setTimeout(function () { try { location.reload(); } catch (e) {} }, 600);
    });
  }
  function hideBar() {
    if (barTimer) { clearTimeout(barTimer); barTimer = 0; }
    if (bar && bar.parentNode) bar.parentNode.removeChild(bar);
    bar = null;
  }
  /** 記録が空のとき（アイコンを作りなおした直後、Safari で開いたときなど）だけ、もどす画面への入り口を出す */
  function offer() {
    if (bar || veil || A.sum(collect()).n) return;
    ensureRoot();
    bar = el('div', 'bar');
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', 'おうちの方へ');
    bar.appendChild(el('span', '', home
      ? 'おうちの方へ：前の記録を、バックアップから もどせます。'
      : 'おうちの方へ：いまはブラウザで開いています。ホーム画面のアイコンとは、記録が別べつに保存されます。'));
    var b = el('button', '', home ? 'もどす' : 'バックアップから もどす'), x = el('button', 'x', '×');
    b.type = x.type = 'button';
    x.setAttribute('aria-label', 'とじる');
    bar.appendChild(b);
    bar.appendChild(x);
    root.appendChild(bar);
    b.addEventListener('click', openPanel);
    x.addEventListener('click', hideBar);
    barTimer = setTimeout(hideBar, 40000);
  }

  W.KIROKU_HOZON = {
    app: app,
    mode: mode,
    /** ようす：{ mode, lastTry（さいごに送った時刻）, okAt（さいごに保存できた時刻）, ok（1 保存できた／2 送った・受けとりは確かめられない／0 まだ）, err, empty } */
    status: function () {
      var st = state();
      return { mode: mode, lastTry: +st.t || 0, okAt: +st.okAt || 0, ok: st.ok === 1 ? 1 : (st.ok === 2 ? 2 : 0), err: String(st.err || ''), empty: !A.sum(collect()).n };
    },
    /** いますぐ送る。{ ok, why } を返す（why：'' / 'blind' / 'empty' / 'busy' / 'big' / 'net' / 受け口の err） */
    now: sendNow,
    open: openPanel
  };

  D.addEventListener('visibilitychange', function () { if (D.visibilityState === 'visible') maybe('show'); else maybe('hide'); });
  W.addEventListener('pagehide', function () { maybe('hide'); });
  setInterval(function () { if (D.visibilityState === 'visible') maybe('timer'); }, CHECK);
  setTimeout(function () { maybe('load'); }, 20000);
  setTimeout(offer, 2500);
})();
