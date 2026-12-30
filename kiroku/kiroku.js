/* アプリの利用記録（kiroku.js）
   アプリを使った時間を数えて、Googleスプレッドシートの受け口（GAS のウェブアプリ）へ送る。
   - 送り先は下の BUILTIN（アプリに組みこんだ受け口のURL）。送るのは iPad で開いたときだけ（ホーム画面のアイコンから開いたアプリも）。
     ホーム画面のアプリは Safari と保存場所が別なので、Safari での設定がとどかない。そのため送り先を組みこんでいる（2026-12-23）。
   - kiroku/ のページで送り先をこの端末に保存したとき（localStorage の kiroku:url）は、iPad でなくても、そちらに送る。
   - localStorage の kiroku:off が '1' の端末は送らない（kiroku/ のページの「この端末の記録をとめる」）。
   - 数えるのは、画面が見えていて、最後にさわってから30秒のあいだ。考えて止まっていても、5分以内にまたさわれば、その間も数える。
     アプリが KIROKU_HOOK.busy() で「使っている」と知らせているあいだ（チェックリストのタイマーなど）も数える。
     KIROKU_HOOK.skip() が true のあいだ（おうちの人の画面）は数えない。KIROKU_HOOK.who() はだれが使っているか（名前の配列）。
   - 10分あいだがあくと、べつの回（スプレッドシートの1行）になる。
   - 使っているあいだは1分ごと、2分さわらなかったときと画面を閉じたときにすぐ送る。送れなかった分は、あとで送りなおす。
   - 送る端末では、アプリの中の記録のバックアップ（hozon.js）も読みこむ（同じ受け口へ送り、「バックアップ」シートに置く）。
   くわしくは kiroku/CLAUDE.md */
(function () {
  'use strict';
  if (window.__kiroku) return;
  var W = window, D = document, LS;
  try { LS = W.localStorage; } catch (e) { LS = null; }

  var BUILTIN = 'https://script.google.com/macros/s/AKfycbwa0SoLsJcRBZnHK_IMHoukJNWlAly-PoIRSwk1EC-wlpX2p8b6Gz-RC3BMUgF9mI6Agg/exec';   // 受け口のURL（https://script.google.com/macros/s/…/exec）
  var URL_RE = /^https:\/\/script\.google\.com\/(?:a\/macros\/[A-Za-z0-9.\-]+|macros)\/s\/[A-Za-z0-9_\-]+\/exec$/;
  var ua = navigator.userAgent || '';
  var isPad = /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  var local = get('kiroku:url');
  if (!(local && URL_RE.test(local))) local = null;
  var off = get('kiroku:off') === '1';
  var url = local || (isPad && URL_RE.test(BUILTIN) ? BUILTIN : null);
  W.KIROKU_STATUS = { builtin: URL_RE.test(BUILTIN), builtinUrl: URL_RE.test(BUILTIN) ? BUILTIN : '', local: !!local, isPad: isPad, off: off, sending: !!url && !off };

  var me = D.currentScript;
  var appAttr = me && me.getAttribute('data-app');
  if (appAttr === 'none') return;   // 設定のページ：ようすを知らせるだけ
  if (off || !url || !LS) return;

  var NAMES = {
    yarukoto: 'やることチェックリスト',
    asobi: 'かず・ことば・えいご あそび',
    eigo: 'えいご あそび',
    sansu8: 'さんすうけんてい 8きゅう'
  };
  var app = appAttr || guess();
  if (!app || !/^[a-z0-9_-]{1,20}$/.test(app)) return;
  var name = NAMES[app] || app;
  var dev = String(get('kiroku:dev') || (local ? '' : 'iPad')).slice(0, 20);
  var KEY = 'kiroku:s:' + app, QKEY = 'kiroku:q';

  var TICK = 1000;          // 数える間かく
  var MAXD = 5000;          // 1回に足す時間の上限（タイマーが止まっていたとき用）
  var GRACE = 30000;        // さわってから、この時間は かならず数える
  var PAUSE = 2 * 60000;    // これより長くさわらないと「使用中」をやめる（またさわれば、もどる）
  var IDLE = 5 * 60000;     // これより長く止まっていたら、止まっていた時間は数えない
  var GAP = 10 * 60000;     // これより長くあいたら、べつの回にする
  var EVERY = 60000;        // 使っているあいだに送る間かく
  var MIN_ACT = 10000;      // これより短い回は送らない（さわっただけ）

  var s = load();
  var lastTick = now(), lastTouch = -Infinity, pending = 0, lastSend = -Infinity, lastSave = 0, sentKey = '';

  function now() { return Date.now(); }
  function get(k) { try { return LS ? LS.getItem(k) : null; } catch (e) { return null; } }
  function put(k, v) { try { LS.setItem(k, v); } catch (e) {} }
  function guess() {
    var p = location.pathname;
    if (/^\/yarukoto\/asobi\//.test(p)) return 'asobi';
    if (/^\/yarukoto\/eigo\//.test(p)) return 'eigo';
    if (/^\/sansu8\//.test(p)) return 'sansu8';
    if (/^\/yarukoto\/(?:index\.html)?$/.test(p)) return 'yarukoto';
    return null;
  }
  function hook(fn) {
    try {
      var h = W.KIROKU_HOOK;
      return h && typeof h[fn] === 'function' ? h[fn]() : undefined;
    } catch (e) { return undefined; }
  }
  function rid() {
    var a = 's', b;
    try { b = crypto.getRandomValues(new Uint32Array(3)); } catch (e) { b = [Math.random() * 4294967296, Math.random() * 4294967296, Math.random() * 4294967296]; }
    for (var i = 0; i < 3; i++) a += ('000000' + (Math.floor(b[i]) % 2176782336).toString(36)).slice(-6);
    return a;
  }

  /* ===== いまの回（この端末に保存して、読みこみなおしても続ける） ===== */
  function valid(o) {
    return !!o && typeof o === 'object' && /^s[a-z0-9]{8,24}$/.test(o.sid) && isFinite(o.start) && isFinite(o.end) &&
      isFinite(o.act) && o.end >= o.start && Array.isArray(o.who);
  }
  function load() {
    var o = null;
    try { o = JSON.parse(get(KEY) || 'null'); } catch (e) { o = null; }
    return valid(o) ? o : null;
  }
  function save() { if (s) put(KEY, JSON.stringify(s)); lastSave = now(); }
  function snap(o) { return { act: o.act, end: o.end, st: o.st, who: o.who.join('・') }; }
  function same(a, b) { return !!a && !!b && a.act === b.act && a.end === b.end && a.st === b.st && a.who === b.who; }
  function body(o) {
    return JSON.stringify({
      v: 1, app: app, name: name, sid: o.sid, start: o.start, end: o.end, act: Math.round(o.act / 1000),
      who: o.who.join('・'), dev: dev, st: o.st, n: o.n || 0
    });
  }

  /* ===== 送る ===== */
  function post(text) {
    try {
      if (W.fetch) {
        return fetch(url, { method: 'POST', mode: 'no-cors', credentials: 'omit', cache: 'no-store', keepalive: true, body: text })
          .then(function () { return true; }, function () { return false; });
      }
    } catch (e) { /* 下で送る */ }
    try { if (navigator.sendBeacon && navigator.sendBeacon(url, text)) return Promise.resolve(true); } catch (e) {}
    return Promise.resolve(false);
  }
  function send() {
    if (!s || s.act < MIN_ACT) return;
    var o = s, sn = snap(o), k = o.sid + JSON.stringify(sn);
    if (same(o.ok, sn)) return;
    if (k === sentKey && now() - lastSend < 10000) return;   // 同じものを続けて送らない
    o.n = (o.n || 0) + 1;
    sentKey = k;
    lastSend = now();
    var text = body(o);
    save();
    post(text).then(function (ok) {
      if (!ok) { if (sentKey === k) sentKey = ''; return; }
      o.ok = sn;
      if (o === s) save();
    });
  }
  function maybeSend(t) {
    if (!s || s.act < MIN_ACT || same(s.ok, snap(s))) return;
    var wait = !s.ok ? 15000 : (s.ok.st !== s.st ? 5000 : EVERY);
    if (t - lastSend >= wait) send();
  }

  /* 送れなかった前の回は、ならべておいて あとで送る */
  function queue() {
    var q;
    try { q = JSON.parse(get(QKEY) || '[]'); } catch (e) { q = []; }
    if (!Array.isArray(q)) return [];
    var t = now();
    return q.filter(function (x) { return x && typeof x.b === 'string' && typeof x.sid === 'string' && t - x.t < 3 * 86400000; });
  }
  function enqueue(o) {
    var c = JSON.parse(JSON.stringify(o));
    c.st = 'pause';
    c.n = (c.n || 0) + 1;
    var q = queue().filter(function (x) { return x.sid !== o.sid; });
    q.push({ sid: o.sid, t: now(), b: body(c) });
    while (q.length > 30) q.shift();
    put(QKEY, JSON.stringify(q));
  }
  var flushing = false;
  function flush() {
    if (flushing) return;
    var q = queue();
    if (!q.length) return;
    flushing = true;
    var x = q[0];
    post(x.b).then(function (ok) {
      flushing = false;
      if (!ok) return;
      put(QKEY, JSON.stringify(queue().filter(function (y) { return !(y.sid === x.sid && y.t === x.t); })));
      flush();
    });
  }

  /* ===== 数える ===== */
  function newSession(t) {
    if (s && s.act >= MIN_ACT && !same(s.ok, snap(s))) enqueue(s);
    s = { sid: rid(), start: t, end: t, act: 0, who: [], st: 'run', n: 0, ok: null };
    sentKey = '';
    lastSend = -Infinity;
  }
  function commit(ms, t) {
    if (!(ms > 0)) return;
    if (!s || t - ms - s.end > GAP) newSession(t - ms);
    s.act += ms;
    s.end = t;
    var w = hook('who');
    if (w && w.forEach) {
      w.forEach(function (x) {
        x = String(x == null ? '' : x).trim().slice(0, 12);
        if (x && s.who.indexOf(x) < 0 && s.who.length < 6) s.who.push(x);
      });
    }
    if (s.st !== 'run') s.st = 'run';
    if (t - lastSave > 5000) save();
  }
  function pause() {
    if (s && s.st === 'run') { s.st = 'pause'; save(); }
  }
  function tick() {
    var t = now();
    var d = Math.min(Math.max(t - lastTick, 0), MAXD);
    lastTick = t;
    if (D.visibilityState !== 'visible') return;
    if (hook('skip') === true) { pending = 0; pause(); maybeSend(t); return; }
    var idle = t - lastTouch;
    if (hook('busy') === true || idle <= GRACE) {
      if (pending) { commit(pending, t - d); pending = 0; }
      commit(d, t);
    } else if (idle <= IDLE) {
      pending += d;
      if (idle > PAUSE) pause();
    } else {
      pending = 0;
      pause();
    }
    maybeSend(t);
  }
  function touch() {
    if (D.visibilityState !== 'visible') return;
    var t = now();
    if (pending && hook('skip') !== true) commit(pending, t);   // 考えて止まっていた時間も数える
    pending = 0;
    lastTouch = t;
  }
  function hide() {
    pending = 0;
    lastTouch = -Infinity;
    if (!s) return;
    pause();
    save();
    send();
  }
  function show() {
    lastTick = now();
    var o = load();
    if (o && (!s || o.sid !== s.sid || o.end > s.end)) s = o;   // ほかのタブで進んでいたら、そちらに合わせる
    if (s && s.st === 'run' && now() - s.end > GRACE) { s.st = 'pause'; save(); }
    flush();
    maybeSend(now());
  }

  ['pointerdown', 'touchstart', 'keydown', 'wheel'].forEach(function (ev) {
    D.addEventListener(ev, touch, { capture: true, passive: true });
  });
  D.addEventListener('visibilitychange', function () { if (D.visibilityState === 'visible') show(); else hide(); });
  W.addEventListener('pagehide', hide);
  W.addEventListener('pageshow', function (e) { if (e.persisted) show(); });
  setInterval(tick, TICK);
  setInterval(flush, 5 * 60000);
  show();

  W.__kiroku = { app: app, name: name, dev: dev, url: url, get s() { return s; }, get pending() { return pending; } };

  /* ===== アプリの中の記録のバックアップ（hozon.js）：利用記録を送る端末でだけ、同じ版で読みこむ ===== */
  try {
    var hsrc = me && me.src ? me.src.replace(/kiroku\.js(\?[^#]*)?$/, 'hozon.js$1') : '';
    if (hsrc && hsrc !== me.src) {
      var hs = D.createElement('script');
      hs.src = hsrc;
      hs.async = true;
      (D.head || D.documentElement).appendChild(hs);
    }
  } catch (e) { /* バックアップなしで続ける */ }
})();
