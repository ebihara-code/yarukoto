// gas.js の点検（node kiroku/check/gas-check.js kiroku/gas.js）：setup・記録の書きこみ（同じ回の上書き、順番の入れかわり、まちがった知らせ）・まとめの数・グラフ・接続テスト
'use strict';
const { makeEnv } = require('./gasmock');
const FILE = process.argv[2] || require('path').join(__dirname, '..', 'gas.js');
let fails = 0, checks = 0;
function ok(cond, msg) { checks++; if (!cond) { fails++; console.log('  NG: ' + msg); } }
function eq(a, b, msg) { ok(JSON.stringify(a) === JSON.stringify(b), `${msg}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`); }

const JST = 9 * 3600000, MIN = 60000;
const jst = (y, m, d, h, mi, s = 0) => Date.UTC(y, m - 1, d, h, mi, s) - JST;
const post = (env, o) => JSON.parse(env.ctx.doPost({ postData: { contents: JSON.stringify(o) } }).text);
const sid = n => 's' + ('abcdefghijkl' + n).slice(-12).replace(/[^a-z0-9]/g, 'x');
const sumGrid = env => env.ss.getSheetByName('まとめ').grid(null, 8);
const findRow = (grid, first) => grid.findIndex(r => r[0] === first);
const show = grid => grid.map((r, i) => String(i + 1).padStart(2) + ' | ' + r.map(v => (v instanceof Date ? v.toISOString() : String(v))).join(' | ').replace(/( \| )+$/, '')).join('\n');

/* ---------- 1. setup ---------- */
console.log('1. setup');
let env = makeEnv({ file: FILE, now: jst(2026, 12, 21, 19, 0) });
env.ctx.setup();
eq(env.ss.getSheets().map(s => s.getName()), ['まとめ', '記録', 'バックアップ', 'Claude用'], 'シートのならび');
eq(env.ss.getSheets().map(s => s.isSheetHidden()), [false, false, false, true], 'Claude用 はかくす');
eq(env.ss.active.getName(), 'まとめ', 'setup のあとは まとめ を開く');
eq(env.ss.getSheetByName('Claude用').grid(1, 8)[0], ['開始', '終了', '利用秒', 'アプリ', 'だれ', '端末', '状態', '最終受信'], 'Claude用 の見出し');
eq(env.triggers.map(t => [t.fn, t.n]), [['refreshSummary', 5]], 'トリガー');
eq(env.ss.tz, 'Asia/Tokyo', 'タイムゾーン');
const log = env.ss.getSheetByName('記録');
eq(log.grid(1, 11)[0], ['日付', '開始', '終了', '利用時間（分）', 'アプリ', 'だれ', '端末', '状態', '最終受信', '記録ID', '通番'], '記録の見出し');
eq([...log.hidden].sort(), [10, 11], 'かくした列');
eq(log.frozen, 1, '見出しの固定');
let g = sumGrid(env);
eq(g[0][0], 'アプリの利用記録', 'まとめの題');
eq(g[1][0], '最後に記録が届いた時刻：まだありません', 'まだ記録なし');
eq(g[2][0], 'いま使っているアプリ：なし', '使用中なし');
eq(g[5][0], 'きょう　12/21(月)', 'きょうの日付');
const sumSh = env.ss.getSheetByName('まとめ');
eq(sumSh.charts.length, 1, 'グラフが1つ');
env.ctx.setup();   // 2回目
eq(env.triggers.length, 1, '2回目のsetupでもトリガーは1つ');
eq(sumSh.charts.length, 1, '2回目のsetupでもグラフは1つ');
eq(log.protections.length + sumSh.protections.length, 2, '保護は1つずつ');
eq(env.ss.getSheetByName('バックアップ').protections.length, 1, 'バックアップの保護も1つ');
ok(env.ss.toasts.length === 2, 'setupの知らせ');

/* ---------- 1b. Apps Script のサイトの「新しいプロジェクト」で setup（スプレッドシートを作る） ---------- */
console.log('1b. 新しいプロジェクトで setup');
{
  const e2 = makeEnv({ file: FILE, now: jst(2026, 12, 23, 10, 0), noActive: true });
  e2.ctx.setup();
  const b = e2.created;
  ok(!!b && b.getName() === 'アプリの利用記録', 'スプレッドシートを作る');
  eq(b && b.getSheets().map(x => x.getName()), ['まとめ', '記録', 'バックアップ', 'Claude用'], '作ったスプレッドシートのシート');
  eq(e2.props.get('SHEET_ID'), b && b.id, 'そのIDを覚える');
  ok(e2.logs.some(l => l.includes(b.getUrl())), '実行ログにURLが出る：' + e2.logs.join(' / '));
  const before = Object.keys(e2.books).length;
  e2.ctx.setup();
  eq(Object.keys(e2.books).length, before, 'もう一度 setup しても、新しく作らない');
  eq(e2.triggers.length, 1, 'トリガーは1つ');
  const res = JSON.parse(e2.ctx.doPost({ postData: { contents: JSON.stringify({ v: 1, app: 'eigo', name: 'えいご あそび', sid: 'sstandalone001', start: jst(2026, 12, 23, 9, 50), end: jst(2026, 12, 23, 9, 58), act: 400, who: '', dev: 'iPad', st: 'pause', n: 1 }) } }).text);
  eq(res, { ok: true }, '作ったスプレッドシートに記録できる');
  eq(b.getSheetByName('記録').getLastRow(), 2, '記録が1行');
  const t = e2.ctx.doGet({ parameter: { a: 'test', dev: 'iPad', cb: 'cb1' } });
  ok(t.text.startsWith('cb1({"ok":true,"sheet":"アプリの利用記録"'), '接続テストもそのスプレッドシート');
  eq(e2.warnings, [], '自動変換の見はり');
}

/* ---------- 2. 1回ぶんの記録（1分ごとの知らせ・順番の入れかわり・止めた知らせ） ---------- */
console.log('2. 記録の書きこみ');
const t0 = jst(2026, 12, 21, 19, 0, 0);
env.now = t0 + 12000;
const A = { v: 1, app: 'eigo', name: 'えいご あそび', sid: sid(1), start: t0, end: t0 + 10000, act: 10, who: '', dev: 'iPad', st: 'run', n: 1 };
eq(post(env, A), { ok: true }, '1つめ');
eq(log.getLastRow(), 2, '1行できる');
g = sumGrid(env);
ok(/^いま使っているアプリ：えいご あそび　19:00から$/.test(g[2][0]), 'いま使っている：' + g[2][0]);
let r = findRow(g, 'えいご あそび');
eq(g[r].slice(0, 5), ['えいご あそび', '1分未満', '1回', '19:00', '使用中'], 'きょうの行（使いはじめ）');
env.now = t0 + 72000;
eq(post(env, Object.assign({}, A, { end: t0 + 70000, act: 70, n: 2 })), { ok: true }, '2つめ');
eq(log.getLastRow(), 2, '同じ回は同じ行');
eq(post(env, Object.assign({}, A, { n: 1 })), { ok: true }, '古い知らせがあとで届く');
let row = log.getRange(2, 1, 1, 11).getValues()[0];
eq(Math.round(row[3] * 60), 70, '古い知らせで時間がもどらない');
eq(row[7], '使用中', '古い知らせでも使用中のまま');
eq(row[10], 2, '通番は大きいほう');
eq(row[2].getTime(), t0 + 70000, '終わりの時刻は大きいほう');
eq(row[0].getTime(), jst(2026, 12, 21, 0, 0), '日付は日本時間の0時');
eq(post(env, Object.assign({}, A, { end: t0 + 70000, act: 70, n: 3, st: 'pause' })), { ok: true }, '止めた知らせ');
row = log.getRange(2, 1, 1, 11).getValues()[0];
eq(row[7], '', '止めたら使用中が消える');
eq(post(env, Object.assign({}, A, { end: t0 + 70000, act: 70, n: 2, st: 'run' })), { ok: true }, '止めたあとに古い「使用中」が届く');
row = log.getRange(2, 1, 1, 11).getValues()[0];
eq(row[7], '', '古い「使用中」で もどらない');
g = sumGrid(env);
eq(g[2][0], 'いま使っているアプリ：なし', '止めたあと');
r = findRow(g, 'えいご あそび');
eq(g[r].slice(0, 5), ['えいご あそび', '1分', '1回', '19:00', '19:01'], 'きょうの行（止めたあと）');

// 同じ回の続き（10分以内にまた使った）
env.now = t0 + 9 * MIN;
post(env, Object.assign({}, A, { end: t0 + 9 * MIN, act: 70 + 300, n: 5, st: 'run' }));
row = log.getRange(2, 1, 1, 11).getValues()[0];
eq([Math.round(row[3] * 60), row[7]], [370, '使用中'], '続きを使った');

// チェックリストを2人で（だれ）
env.now = jst(2026, 12, 21, 19, 30);
const B = { v: 1, app: 'yarukoto', name: 'やることチェックリスト', sid: sid(2), start: jst(2026, 12, 21, 19, 10), end: jst(2026, 12, 21, 19, 25), act: 14 * 60 + 30, who: 'さく', dev: 'iPad', st: 'run', n: 4 };
post(env, B);
post(env, Object.assign({}, B, { who: 'あおい', n: 5, st: 'pause' }));
row = log.getRange(3, 1, 1, 11).getValues()[0];
eq(row[5], 'さく・あおい', 'だれ はまとめる');
eq(log.getLastRow(), 3, '2つめの回は2行め');

/* ---------- 3. まちがった知らせ ---------- */
console.log('3. まちがった知らせ');
const before = log.getLastRow();
const bad = [
  null, 'abc', {}, Object.assign({}, A, { sid: 'S1234567890' }), Object.assign({}, A, { sid: 's12' }),
  Object.assign({}, A, { sid: sid(9), end: t0 - 1000 }), Object.assign({}, A, { sid: sid(9), start: env.now - 8 * 86400000, end: env.now - 8 * 86400000 + 1000 }),
  Object.assign({}, A, { sid: sid(9), end: env.now + 2 * 3600000 }), Object.assign({}, A, { sid: sid(9), act: -5 }), Object.assign({}, A, { sid: sid(9), start: 'x' })
];
bad.forEach((b, i) => { const res = post(env, b); eq(res.ok, false, 'まちがい' + i); });
eq(env.ctx.doPost({ postData: { contents: '{' } }).text.includes('"ok":false'), true, 'こわれたJSON');
eq(env.ctx.doPost(undefined).text.includes('"ok":false'), true, 'e なし');
eq(log.getLastRow(), before, 'まちがいでは行がふえない');
// 式を入れようとしても、ただの文字になる。時間は回の長さまで
env.now = jst(2026, 12, 21, 19, 40);
post(env, { v: 1, app: 'x', name: '=HYPERLINK("http://e")', sid: sid(3), start: jst(2026, 12, 21, 19, 35), end: jst(2026, 12, 21, 19, 36), act: 99999, who: '+さく', dev: '@iPad', st: 'run', n: 1 });
row = log.getRange(4, 1, 1, 11).getValues()[0];
eq([row[4], row[5], row[6]], ['HYPERLINK("http://e")', 'さく', 'iPad'], '先頭の = + @ をとる');
eq(Math.round(row[3] * 60), 120, '利用時間は 回の長さ＋60秒まで');

/* ---------- 4. 接続テスト（JSONP） ---------- */
console.log('4. 接続テスト');
env.now = jst(2026, 12, 21, 19, 45);
let out = env.ctx.doGet({ parameter: { a: 'test', dev: 'iPad', cb: 'kirokuCb1' } });
eq(out.mime, 'JAVASCRIPT', 'JSONPの型');
ok(/^kirokuCb1\(\{"ok":true,"sheet":"アプリの利用記録","at":"19:45"\}\);$/.test(out.text), 'JSONPの中身：' + out.text);
g = sumGrid(env);
eq(g[3][0], '接続テスト：12/21(月) 19:45 に「iPad」からつながりました', 'まとめに接続テスト');
out = env.ctx.doGet({ parameter: { a: 'test', dev: 'iPad', cb: 'alert(1)//' } });
eq(out.mime, 'JSON', 'あやしい cb は JSON で返す');
out = env.ctx.doGet({ parameter: {} });
eq([out.mime, JSON.parse(out.text).ok], ['JSON', true], 'ふつうに開いたとき');
out = env.ctx.doGet(undefined);
eq(JSON.parse(out.text).ok, true, 'e なしでも返す');

/* ---------- 5. いくつもの日・日付のまたぎ・7日間 ---------- */
console.log('5. 7日間');
env = makeEnv({ file: FILE, now: jst(2026, 12, 15, 8, 0) });
env.ctx.setup();
const L = env.ss.getSheetByName('記録');
const apps = [['yarukoto', 'やることチェックリスト'], ['asobi', 'かず・ことば・えいご あそび'], ['eigo', 'えいご あそび'], ['sansu8', 'さんすうけんてい 8きゅう']];
const truth = {};   // 日ごと・アプリごとの分（べつに数える）
let n = 100, rnd = 12345;
const rand = () => (rnd = (rnd * 1103515245 + 12345) % 2147483648) / 2147483648;
for (let day = 15; day <= 21; day++) {
  for (let k = 0; k < 6; k++) {
    const [app, name] = apps[Math.floor(rand() * 4)];
    const start = jst(2026, 12, day, 7 + Math.floor(rand() * 14), Math.floor(rand() * 60));
    const len = Math.floor(rand() * 40 * 60);
    const act = Math.floor(len * (0.5 + rand() / 2));
    env.now = start + len * 1000 + 5000;
    if (env.now > jst(2026, 12, 21, 21, 0)) env.now = jst(2026, 12, 21, 21, 0);
    post(env, { v: 1, app, name, sid: sid(n++), start, end: start + len * 1000, act, who: '', dev: 'iPad', st: 'pause', n: 1 });
    const key = new Date(start + JST).toISOString().slice(0, 10);
    truth[key] = truth[key] || {};
    truth[key][name] = (truth[key][name] || 0) + act / 60;
  }
}
// 日付をまたぐ回（12/20 23:58 → 12/21 0:04）は 12/20 に入る
env.now = jst(2026, 12, 21, 21, 0);
post(env, { v: 1, app: 'asobi', name: 'かず・ことば・えいご あそび', sid: sid(n++), start: jst(2026, 12, 20, 23, 58), end: jst(2026, 12, 21, 0, 4), act: 360, who: '', dev: 'iPad', st: 'pause', n: 1 });
truth['2026-12-20']['かず・ことば・えいご あそび'] = (truth['2026-12-20']['かず・ことば・えいご あそび'] || 0) + 6;
// 8日前の回は7日間に入らない
post(env, { v: 1, app: 'eigo', name: 'えいご あそび', sid: sid(n++), start: jst(2026, 12, 14, 12, 0), end: jst(2026, 12, 14, 12, 30), act: 1800, who: '', dev: 'iPad', st: 'pause', n: 1 });
g = sumGrid(env);
const d0 = findRow(g, '日付');   // さいきんの記録の見出し
const w0 = g.findIndex((row2, i) => i > d0 && row2[0] === '日付');   // 7日間の見出し
eq(g[w0], ['日付', 'やることチェックリスト', 'かず・ことば・えいご あそび', 'えいご あそび', 'さんすうけんてい 8きゅう', '合計', '', ''], '7日間の見出し');
for (let i = 0; i < 7; i++) {
  const day = 15 + i, key = `2026-12-${day}`;
  const want = apps.map(([, nm]) => Math.round((truth[key] || {})[nm] || 0));
  eq(g[w0 + 1 + i].slice(1, 6), want.concat([want.reduce((a, b) => a + b, 0)]), `7日間 12/${day}`);
}
const tot = g[w0 + 8];
eq(tot[0], '7日間の合計', '合計の行');
eq(tot[5], g.slice(w0 + 1, w0 + 8).reduce((a, row2) => a + row2[5], 0), '7日間の合計の合計');
// きょうの表
const today = truth['2026-12-21'];
const tr = findRow(g, 'アプリ');
apps.forEach(([, nm], i) => {
  const m = today[nm] || 0;
  const want = m === 0 ? '―' : m < 1 ? '1分未満' : Math.round(m) < 60 ? Math.round(m) + '分' : Math.floor(Math.round(m) / 60) + '時間' + (Math.round(m) % 60 ? (Math.round(m) % 60) + '分' : '');
  eq(g[tr + 1 + i][1], want, 'きょう ' + nm);
});
// さいきんの記録：新しい順に15行
const rr = findRow(g, '日付');
const recent = g.slice(rr + 1, rr + 16);
ok(recent.every(row2 => row2[0] !== ''), 'さいきんの記録が15行');
const starts = L.getRange(2, 2, L.getLastRow() - 1, 1).getValues().map(x => x[0].getTime()).sort((a, b) => b - a).slice(0, 15);
eq(recent.map(row2 => row2[1]), starts.map(t => { const d = new Date(t + JST); return d.getUTCHours() + ':' + String(d.getUTCMinutes()).padStart(2, '0'); }), 'さいきんの記録の時刻');
// グラフ
const S = env.ss.getSheetByName('まとめ');
eq(S.charts.length, 1, 'グラフは1つ');
const spec = S.charts[0].spec;
eq(spec.ranges, [{ r: w0 + 1, c: 1, h: 8, w: 5 }], 'グラフの範囲（見出し＋7日、日付＋4アプリ）');
eq([spec.stacked, spec.headers, spec.colors.length, spec.legend], [true, 1, 4, 'BOTTOM'], 'グラフの形');
ok(spec.pos.r > w0 + 9, 'グラフは表の下');
// 書式：数のセルは '0'、文字のセルは '@'
let fmtBad = 0;
for (let i = 1; i <= g.length; i++) for (let j = 1; j <= 8; j++) {
  const x = S.peek(i, j); if (!x) continue;
  if (typeof x.v === 'number' && x.fmt !== '0') fmtBad++;
  if (typeof x.v === 'string' && x.v !== '' && x.fmt !== '@') fmtBad++;
}
eq(fmtBad, 0, '書式');
// 新しいアプリが出てきたら、表とグラフが広がる
post(env, { v: 1, app: 'newapp', name: 'あたらしいアプリ', sid: sid(n++), start: jst(2026, 12, 21, 20, 0), end: jst(2026, 12, 21, 20, 10), act: 600, who: '', dev: 'iPad', st: 'pause', n: 1 });
g = sumGrid(env);
const w1 = g.findIndex((row2, i) => i > findRow(g, '日付') && row2[0] === '日付');
eq(g[w1].slice(0, 7), ['日付', 'やることチェックリスト', 'かず・ことば・えいご あそび', 'えいご あそび', 'さんすうけんてい 8きゅう', 'あたらしいアプリ', '合計'], '新しいアプリの列');
eq(S.charts.length, 1, 'グラフは作りなおして1つ');
eq(S.charts[0].spec.ranges[0].w, 6, 'グラフも5アプリ');
// おうちの人が足したグラフには触らない
const own = { spec: { title: 'じぶんのグラフ' }, id: 1, getChartId() { return 1; } };
S.charts.push(own);
post(env, { v: 1, app: 'newapp2', name: 'もうひとつのアプリ', sid: sid(n++), start: jst(2026, 12, 21, 20, 12), end: jst(2026, 12, 21, 20, 15), act: 120, who: '', dev: 'iPad', st: 'pause', n: 1 });
eq(S.charts.length, 2, '足したグラフはそのまま、こちらのグラフは1つ');
ok(S.charts.includes(own) && S.charts.find(c => c !== own).spec.ranges[0].w === 7, 'こちらのグラフだけ作りなおす');
env.ctx.setup();
eq(S.charts.length, 2, 'setup をもう一度しても、足したグラフはそのまま');
// 使用中の古い知らせ（3分より前）は「いま」に出ない
env.now = jst(2026, 12, 21, 20, 30);
post(env, { v: 1, app: 'eigo', name: 'えいご あそび', sid: sid(n++), start: jst(2026, 12, 21, 20, 20), end: jst(2026, 12, 21, 20, 29), act: 400, who: '', dev: 'iPad', st: 'run', n: 1 });
eq(sumGrid(env)[2][0], 'いま使っているアプリ：えいご あそび　20:20から', 'いま使っている');
env.now = jst(2026, 12, 21, 20, 34);
env.ctx.refreshSummary();
eq(sumGrid(env)[2][0], 'いま使っているアプリ：なし', '4分たてば いま使っていない');

/* ---------- 5b. Claude用（Claude の確認表が読むシート） ---------- */
console.log('5b. Claude用');
{
  const C = env.ss.getSheetByName('Claude用');
  const cg = C.grid(null, 8);
  const logRows = L.getRange(2, 1, L.getLastRow() - 1, 11).getValues();
  const since = env.now - 62 * 86400000;
  const want = logRows.filter(r => r[1].getTime() >= since).sort((a, b) => b[1].getTime() - a[1].getTime());
  eq(cg.length - 1, want.length, 'Claude用 の行の数（62日以内）');
  ok(cg.slice(1).every((r, i) => r[0] === want[i][1].getTime() && r[1] === want[i][2].getTime() && r[2] === Math.round(want[i][3] * 60) && r[3] === want[i][4]), 'Claude用 は新しい順で、時刻はミリ秒・時間は秒');
  ok(cg.slice(1).every(r => typeof r[7] === 'number' && r[7] > 1.7e12), '最終受信もミリ秒');
  let fb = 0;
  for (let i = 1; i <= cg.length; i++) for (let j = 1; j <= 8; j++) { const x = C.peek(i, j); if (!x) continue; if (typeof x.v === 'number' && x.fmt !== '0') fb++; if (typeof x.v === 'string' && x.v !== '' && x.fmt !== '@') fb++; }
  eq(fb, 0, 'Claude用 の書式');
  ok(!cg.slice(1).some(r => r[0] < since), '8日前より古い回も62日以内なら入る／62日より前は入らない');
}

/* ---------- 6. 5分ごとのまとめ（変わらないときは書かない） ---------- */
console.log('6. 5分ごと');
let writes = 0;
const orig = S.getRange.bind(S);
S.getRange = function () { writes++; return orig.apply(null, arguments); };
env.now = jst(2026, 12, 21, 20, 40);
env.ctx.refreshSummary();
eq(writes, 0, '同じ日で使用中がないときは書かない');
env.now = jst(2026, 12, 22, 0, 1);
env.ctx.refreshSummary();
ok(writes > 0, '日付が変わったら書く');
g = sumGrid(env);
eq(g[5][0], 'きょう　12/22(火)', '日付が変わった');
ok(!env.isLocked(), 'ロックは外れている');

/* ---------- 7. 自動で数に変わる書き方をしていないか ---------- */
console.log('7. 自動変換の見はり');
eq(env.warnings, [], '数・時刻に変わるおそれのある文字');

/* ---------- 8. バックアップ（アプリの中の記録の控え） ---------- */
console.log('8. バックアップ');
{
  const e = makeEnv({ file: FILE, now: jst(2026, 12, 30, 18, 0) });
  e.ctx.setup();
  // いま使っているスプレッドシート（バックアップのシートがまだない）に、新しい gas.js をはりつけた直後のようす
  e.ss.sheets.splice(e.ss.sheets.findIndex(x => x.name === 'バックアップ'), 1);
  eq(e.ss.getSheets().map(x => x.getName()), ['まとめ', '記録', 'Claude用'], '（前の形）バックアップのシートはまだない');
  const D0 = 'g' + 'H4sIAAAAAAAAA_abc-XYZ_0123456789'.repeat(40);
  const bk = (o = {}) => Object.assign({ t: 'bk', v: 1, app: 'yarukoto', name: 'やることチェックリスト', id: 'bhome00000001', at: e.now - 5000, mode: 'home', dev: 'iPad', sum: 'カード 15まい・記録 14回（たろう・はな）', data: D0 }, o);
  const B = () => e.ss.getSheetByName('バックアップ');
  const rows = () => B().grid(null, 20).slice(3).filter(r => r[6] !== '');
  const dataOf = r => r.slice(8).filter(x => x !== '').map(x => /^bk(\d+)of(\d+)\.(.+)$/.exec(x)).map(m => m[3]).join('');

  const sumBefore = JSON.stringify(sumGrid(e));
  eq(post(e, bk()), { ok: true }, '控えを受けとる');
  eq(e.ss.getSheets().map(x => x.getName()), ['まとめ', '記録', 'Claude用', 'バックアップ'], 'シートは、はじめて届いたときに作る（いちばん後ろ）');
  eq(B().isSheetHidden(), false, 'バックアップのシートは見える');
  let g8 = B().grid(null, 9);
  ok(g8[0][0].startsWith('アプリの記録のバックアップ') && g8[1][0].startsWith('もどしかた'), '1〜2行めは説明');
  eq(g8[2], ['保存した日時', 'アプリ', '開き方', '端末', 'めやす', '大きさ', '（管理用）', '（管理用）', 'データ（もどすときは、ここをコピー）'], '見出し');
  eq(B().frozen, 3, '見出しまで固定');
  eq([...B().hidden].sort(), [7, 8], '管理用の2列はかくす');
  eq(B().protections.length, 1, '保護（注意が出るだけ）');
  let r8 = rows();
  eq(r8.length, 1, '1行');
  ok(r8[0][0] instanceof Date && r8[0][0].getTime() === e.now - 5000, '保存した日時');
  eq(r8[0].slice(1, 8), ['やることチェックリスト', 'ホーム画面のアプリ', 'iPad', 'カード 15まい・記録 14回（たろう・はな）', Math.ceil(D0.length * 3 / 4 / 1024) + ' KB', 'yarukoto|bhome00000001', e.now - 5000], '行の中身');
  eq(r8[0][8], 'bk1of1.' + D0, 'データは1つのセル（頭に bk1of1. が付く）');
  eq([2, 3, 4, 5, 6, 7, 9].map(c => B().peek(4, c).fmt), ['@', '@', '@', '@', '@', '@', '@'], '文字のセルは書式なしテキスト');
  eq(B().peek(4, 9).wrapStrategy, 'CLIP', 'データは折り返さない');
  eq(JSON.stringify(sumGrid(e)), sumBefore, 'まとめは変えない');
  eq(e.ss.getSheetByName('記録').getLastRow(), 1, '利用記録には書かない');

  // 同じ日：新しいもので上書き。古いものがあとから届いても使わない
  e.now += 40 * MIN;
  eq(post(e, bk({ at: e.now - 1000, data: D0 + 'second', sum: 'カード 16まい・記録 15回（たろう・はな）' })), { ok: true }, '同じ日の2回め');
  r8 = rows();
  eq([r8.length, dataOf(r8[0]), r8[0][4]], [1, D0 + 'second', 'カード 16まい・記録 15回（たろう・はな）'], '同じ日は上書き（1行のまま）');
  eq(post(e, bk({ at: e.now - 30 * MIN, data: D0 + 'late' })), { ok: true, old: true }, '古いものがあとから届いた');
  eq(dataOf(rows()[0]), D0 + 'second', '古いもので上書きしない');

  // 日が変わる：新しい日が上。8日めで、いちばん古い日がなくなる
  for (let i = 1; i <= 7; i++) {
    e.now = jst(2026, 12, 30, 18, 0) + i * 86400000;
    eq(post(e, bk({ at: e.now - 1000, data: D0 + 'day' + i })), { ok: true }, i + '日後');
  }
  r8 = rows();
  eq(r8.length, 7, '7日分だけのこす');
  eq(r8.map(dataOf), [7, 6, 5, 4, 3, 2, 1].map(i => D0 + 'day' + i), '新しい日が上、12/30 の分はなくなる');

  // ほかのアプリ・ほかの保存場所（Safari）は、別のまとまり
  eq(post(e, bk({ app: 'eigo', name: 'えいご あそび', id: 'beigo0000001', at: e.now - 900, sum: 'カード 12まい', data: D0 + 'eigo' })), { ok: true }, 'ほかのアプリ');
  eq(post(e, bk({ id: 'bsafari000001', mode: 'browser', at: e.now - 800, sum: 'カード 0まい・記録 1回', data: D0 + 'safari' })), { ok: true }, 'Safari で開いたとき');
  e.now += 86400000;
  eq(post(e, bk({ id: 'bsafari000001', mode: 'browser', at: e.now - 800, sum: 'カード 1まい・記録 2回', data: D0 + 'safari2' })), { ok: true }, 'Safari の2日め');
  r8 = rows();
  eq(r8.map(r => [r[1], r[2], dataOf(r).slice(D0.length)]), [
    ['えいご あそび', 'ホーム画面のアプリ', 'eigo'],
    ['やることチェックリスト', 'ホーム画面のアプリ', 'day7'], ['やることチェックリスト', 'ホーム画面のアプリ', 'day6'], ['やることチェックリスト', 'ホーム画面のアプリ', 'day5'],
    ['やることチェックリスト', 'ホーム画面のアプリ', 'day4'], ['やることチェックリスト', 'ホーム画面のアプリ', 'day3'], ['やることチェックリスト', 'ホーム画面のアプリ', 'day2'],
    ['やることチェックリスト', 'ホーム画面のアプリ', 'day1'],
    ['やることチェックリスト', 'ブラウザ（Safariなど）', 'safari2'], ['やることチェックリスト', 'ブラウザ（Safariなど）', 'safari']
  ], 'アプリごと・保存場所ごとにまとまり、その中は新しい日が上');
  ok(rows().every(r => r[0] instanceof Date && r[0].getTime() === r[7]), 'ならべかえても、日時とデータは同じ行のまま');

  // 大きい控え：セルを分ける（1つのセルは5万文字まで）。次に小さい控えが来たら、つづきのセルは空にする
  const big = 'g' + Array.from({ length: 100000 }, (_, i) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'[(i * 7 + (i >> 3)) % 64]).join('');
  eq(post(e, bk({ app: 'sansu8', name: 'さんすうけんてい 8きゅう', id: 'bsansu000001', at: e.now - 700, sum: '記録 40日ぶん', data: big })), { ok: true }, '大きい控え');
  let rs = rows().find(r => r[1] === 'さんすうけんてい 8きゅう');
  eq(rs.slice(8).filter(x => x !== '').map(x => x.slice(0, 7)), ['bk1of3.', 'bk2of3.', 'bk3of3.'], '3つのセルに分ける');
  ok(rs.slice(8).every(x => x.length <= 50000), 'どのセルも5万文字より短い');
  eq(dataOf(rs) === big, true, 'つなげると、もとのデータ');
  eq(B().grid(3, 11)[2].slice(8), ['データ（もどすときは、ここをコピー）', 'データのつづき2', 'データのつづき3'], 'つづきの見出し');
  eq(post(e, bk({ app: 'sansu8', name: 'さんすうけんてい 8きゅう', id: 'bsansu000001', at: e.now - 600, sum: '記録 40日ぶん', data: D0 + 'small' })), { ok: true }, '同じ日に小さい控え');
  rs = rows().find(r => r[1] === 'さんすうけんてい 8きゅう');
  eq(rs.slice(8).filter(x => x !== ''), ['bk1of1.' + D0 + 'small'], '前のつづきは残らない');

  // まちがった知らせは受けとらない
  const before = JSON.stringify(rows());
  [
    ['アプリの名前', { app: 'Bad App' }], ['保存場所のしるし', { id: 'x123' }], ['保存場所のしるし（なし）', { id: '' }],
    ['データに使えない文字（=）', { data: D0 + '=' }], ['データに使えない文字（+）', { data: '+' + D0 }], ['データに使えない文字（空白）', { data: D0 + ' ' + D0 }],
    ['データが短い', { data: 'gAAAA' }], ['データがない', { data: '' }], ['データが大きすぎる', { data: 'g' + 'A'.repeat(45000 * 12) }],
    ['時刻が古い', { at: e.now - 4 * 86400000 }], ['時刻が先すぎる', { at: e.now + 2 * 3600000 }], ['時刻が数でない', { at: 'abc' }]
  ].forEach(([what, o]) => eq(post(e, bk(o)), { ok: false, err: 'bad' }, 'まちがい：' + what));
  eq(JSON.stringify(rows()), before, 'まちがった知らせでは、何も変わらない');
  ok(post(e, Object.assign(bk(), { t: 'xx' })).ok === false, 't が bk でないものは、控えとして受けとらない');
  eq(JSON.stringify(rows()), before, '（何も変わらない）');

  // 名前・端末・めやすは、式にならない形に直す
  eq(post(e, bk({ app: 'asobi', name: '=HYPERLINK("x")', id: 'basobi000001', at: e.now - 500, dev: '+iPad', sum: '@シール 5まい', mode: 'zzz', data: D0 })), { ok: true }, '式のような文字');
  const ra = rows().find(r => r[6] === 'asobi|basobi000001');
  eq(ra.slice(1, 5), ['HYPERLINK("x")', 'ブラウザ（Safariなど）', 'iPad', 'シール 5まい'], '頭の = + @ は取る／知らない開き方はブラウザ');

  // ロック中は受けとらない／終わったらロックは外れている
  const lk = e.ctx.LockService.getScriptLock();
  lk.tryLock(1);
  eq(post(e, bk({ at: e.now - 400, data: D0 + 'busy' })), { ok: false, err: 'busy' }, 'ほかの書きこみ中');
  lk.releaseLock();
  eq(post(e, bk({ at: e.now - 300, data: D0 + 'after' })), { ok: true }, 'そのあとは受けとる');
  ok(!e.isLocked(), 'ロックは外れている');

  // 利用記録は、これまでどおり
  eq(post(e, { v: 1, app: 'eigo', name: 'えいご あそび', sid: sid(77), start: e.now - 10 * MIN, end: e.now - 2 * MIN, act: 400, who: '', dev: 'iPad', st: 'pause', n: 3 }), { ok: true }, '利用記録も受けとる');
  eq(e.ss.getSheetByName('記録').getLastRow(), 2, '利用記録は 記録 のシートへ');
  eq(e.warnings, [], 'バックアップ：数・時刻・式に変わるおそれのある文字');

  // 行がいっぱいのとき：知らない保存場所の分は受けとらない（前からある控えは消さない）。前からある保存場所は続けられる
  const f = makeEnv({ file: FILE, now: jst(2026, 12, 30, 18, 0) });
  f.ctx.setup();
  const fb = (o) => Object.assign({ t: 'bk', v: 1, app: 'yarukoto', name: 'やることチェックリスト', id: 'bhome00000001', at: f.now - 5000, mode: 'home', dev: 'iPad', sum: 's', data: D0 }, o);
  eq(post(f, fb({})), { ok: true }, '（いっぱい）本物の控え');
  for (let i = 0; i < 119; i++) post(f, fb({ id: 'bspam' + String(100000 + i) }));
  const FB = f.ss.getSheetByName('バックアップ');
  eq(FB.getLastRow() - 3, 120, '120行まで');
  eq(post(f, fb({ id: 'bspam999999' })), { ok: false, err: 'full' }, '121こめの保存場所は受けとらない');
  eq(FB.getLastRow() - 3, 120, '行はふえない');
  eq(post(f, fb({ at: f.now - 100, data: D0 + 'same' })), { ok: true }, '同じ日の上書きはできる');
  const live = () => FB.grid(null, 9).slice(3).filter(r => r[6] === 'yarukoto|bhome00000001');
  const tail = r => r[8].slice(('bk1of1.' + D0).length);
  eq(live().map(tail), ['same'], '本物の控えは残っている');
  // いっぱいのあいだも、前からある保存場所は、自分の行に上書きして、いちばん新しい控えを残す
  for (let d = 1; d <= 29; d++) { f.now = jst(2026, 12, 30, 18, 0) + d * 86400000; eq(post(f, fb({ at: f.now - 1000, data: D0 + 'live' + d })), { ok: true }, 'いっぱいでも受けとる（' + d + '日後）'); }
  eq(live().map(tail), ['live29'], 'いちばん新しい控えが残る（行はふえない）');
  eq(FB.getLastRow() - 3, 120, '（行は120のまま）');
  // 30日たつと、そのあいだ届いていない保存場所の行（いちばん古いもの）をゆずってもらえる
  for (let d = 30; d <= 35; d++) { f.now = jst(2026, 12, 30, 18, 0) + d * 86400000; post(f, fb({ at: f.now - 1000, data: D0 + 'live' + d })); }
  eq(live().map(tail), [35, 34, 33, 32, 31, 30, 29].map(d => 'live' + d), '行をゆずってもらって、7日分・新しい順になる');
  eq(FB.getLastRow() - 3, 120, '行は120のまま');
  eq(post(f, fb({ id: 'bnewicon0001', at: f.now - 500, data: D0 + 'newicon' })), { ok: true }, '新しい保存場所（アイコンを作りなおしたとき）も、使っていない行に入る');
  eq(FB.getLastRow() - 3, 120, '（行は120のまま）');
  eq(live().length, 7, '届きつづけている保存場所の7日分は残る');
  eq(f.warnings, [], '（いっぱい）自動変換の見はり');
}

if (process.argv.includes('--show')) console.log('\n--- まとめ（最後のようす） ---\n' + show(sumGrid(env)));
console.log(fails ? `\n${checks} checks, ${fails} NG` : `ALL OK  (${checks} checks)`);
process.exit(fails ? 1 : 0);
