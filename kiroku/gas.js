/**
 * アプリの利用記録：受け口とまとめ（Google Apps Script）
 *
 * iPadのアプリ（やることチェックリスト・かず・ことば・えいご あそび・えいご あそび・さんすうけんてい）から、
 * 使っているあいだ1分ごとに届く記録を「記録」シートに1回1行で書きこみ、
 * 「まとめ」シートに、きょう・さいきんの記録・この7日間（グラフつき）をまとめる。
 * かくしたシート「Claude用」には、Claude の確認表が読むための、さいきん62日の記録（時刻はミリ秒の数）を置く。
 * 「バックアップ」シートには、アプリの中の記録（カード・シール・答えの記録など）の控えを置く。
 * iPadのアプリが自動で送ってくる。アプリと保存場所（ホーム画面のアプリ／Safari）ごとに、1日1行で7日分。
 * もどすときは、その行の「データ」のセルをコピーして、アプリの「バックアップから もどす」にはりつける。
 * （この受け口でできるのは書きこむことだけ。控えを外から読み出すことはできない）
 *
 * 設定のしかた：https://ebihara-code.github.io/yarukoto/kiroku/
 *   1. Apps Script（https://script.google.com/）の「新しいプロジェクト」に、このコードをはりつけて保存する
 *      （スプレッドシートの「拡張機能」→「Apps Script」にはってもよい）
 *   2. 上の関数のえらぶ所を「setup」にして「実行」（はじめに許可の画面が出る。スプレッドシートのURLは実行ログに出る）
 *   3. 「デプロイ」→「新しいデプロイ」→ 種類「ウェブアプリ」、次のユーザーとして実行「自分」、
 *      アクセスできるユーザー「全員」→「デプロイ」→ 出てきたURLを、設定のページにはりつける
 */

const KIROKU = {
  LOG: '記録',
  SUM: 'まとめ',
  HEAD: ['日付', '開始', '終了', '利用時間（分）', 'アプリ', 'だれ', '端末', '状態', '最終受信', '記録ID', '通番'],
  LOG_FMT: ['yyyy/mm/dd(ddd)', 'h:mm', 'h:mm', '0.0', '@', '@', '@', '@', 'm/d h:mm:ss', '@', '0'],
  LOG_W: [130, 60, 60, 110, 200, 110, 80, 70, 120],
  APPS: ['やることチェックリスト', 'かず・ことば・えいご あそび', 'えいご あそび', 'さんすうけんてい 8きゅう'],
  COLORS: ['#E8833A', '#4C9A52', '#3E7CB1', '#9C6BB3'],
  MORE_COLORS: ['#C9A227', '#D1495B', '#2A9D8F', '#8D6E63', '#5C6BC0', '#7CB342'],
  SUM_W: [200, 90, 90, 90, 200, 110],
  CL: 'Claude用',   // Claude の確認表（Google スプレッドシートのコネクタ）が読む、かくしたシート
  CL_HEAD: ['開始', '終了', '利用秒', 'アプリ', 'だれ', '端末', '状態', '最終受信'],
  CL_DAYS: 62,
  CL_MAX: 800,
  BK: 'バックアップ',
  BK_NOTE: [
    'アプリの記録のバックアップ（iPadのアプリから自動で届きます。アプリと開き方ごとに、1日1行で7日分）',
    'もどしかた：①もどしたい行の「データ」のセルをコピー（右につづきがあるときは、つづきも一緒に）　②iPadでそのアプリを開き「バックアップから もどす」に はりつける'
  ],
  BK_HEAD: ['保存した日時', 'アプリ', '開き方', '端末', 'めやす', '大きさ', '（管理用）', '（管理用）', 'データ（もどすときは、ここをコピー）'],
  BK_W: [130, 200, 150, 80, 220, 70, 60, 60, 320],
  BK_FIRST: 4,            // 1〜2行めは説明、3行めは見出し、4行めから控え
  BK_DATA: 9,             // 「データ」の列（つづきは右へ）
  BK_DAYS: 7,             // アプリ・保存場所ごとに、何日分のこすか
  BK_ROWS: 120,           // ぜんぶで何行までのこすか
  BK_STALE: 30,           // 行がいっぱいのとき、この日数より長く届いていない保存場所の行から使う
  BK_CELL: 45000,         // 1つのセルに入れる文字の数（セルに入るのは5万文字まで）
  BK_CELLS: 12,           // 1回の控えに使うセルの数の上限
  FONT: 'Noto Sans JP',
  LIVE_MS: 3 * 60 * 1000,   // 「使用中」の知らせが、この時間より前なら、もう使っていないとみなす
  RECENT: 15,
  DAY: 86400000,
  JST: 9 * 3600000
};

/** はじめに1回だけ実行する（もう一度実行しても、記録は消えない）。
 *  スプレッドシートの「拡張機能」→「Apps Script」から開いたときは、そのスプレッドシートを使う。
 *  Apps Script のサイト（script.google.com）の「新しいプロジェクト」で実行したときは、
 *  スプレッドシート「アプリの利用記録」をマイドライブに作る（URLは下の実行ログに出る）。 */
function setup() {
  const props = PropertiesService.getScriptProperties();
  let ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) {
    const id = props.getProperty('SHEET_ID');
    if (id) {
      try { ss = SpreadsheetApp.openById(id); } catch (e) { ss = null; }
    }
    if (!ss) ss = SpreadsheetApp.create('アプリの利用記録');
  }
  props.setProperty('SHEET_ID', ss.getId());
  ss.setSpreadsheetTimeZone('Asia/Tokyo');
  try { ss.setSpreadsheetLocale('ja_JP'); } catch (e) { /* そのままでよい */ }
  const sum = ensureSum_(ss);
  ensureLog_(ss);
  ensureBk_(ss);
  try { ss.setActiveSheet(sum); ss.moveActiveSheet(1); } catch (e) { /* ならびはそのまま */ }
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'refreshSummary') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('refreshSummary').timeBased().everyMinutes(5).create();
  props.deleteProperty('chartSig');
  props.deleteProperty('sumState');
  refresh_(ss);
  try { ss.setActiveSheet(sum); } catch (e) { /* そのまま */ }
  console.log('準備ができました。スプレッドシート：' + ss.getUrl());
  console.log('つぎは「デプロイ」→「新しいデプロイ」で、種類を「ウェブアプリ」にします。');
  try { ss.toast('準備ができました。つぎは「デプロイ」→「新しいデプロイ」です。', 'アプリの利用記録', 10); } catch (e) { /* 画面がないとき */ }
}

/** アプリからの記録（POST） */
function doPost(e) {
  let res;
  try {
    const text = e && e.postData && e.postData.contents;
    const d = JSON.parse(text || 'null');
    res = d && d.t === 'bk' ? backup_(d) : record_(d);
  } catch (err) {
    res = { ok: false, err: String((err && err.message) || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(res)).setMimeType(ContentService.MimeType.JSON);
}

/** 設定のページからの接続テスト（?a=test&dev=...&cb=...） */
function doGet(e) {
  const p = (e && e.parameter) || {};
  let res;
  try {
    res = p.a === 'test' ? test_(p) : { ok: true, msg: 'アプリの利用記録の受け口です。' };
  } catch (err) {
    res = { ok: false, err: String((err && err.message) || err) };
  }
  const cb = String(p.cb || '');
  if (/^[A-Za-z_$][\w$]{0,60}$/.test(cb)) {
    return ContentService.createTextOutput(cb + '(' + JSON.stringify(res) + ');').setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService.createTextOutput(JSON.stringify(res)).setMimeType(ContentService.MimeType.JSON);
}

/** 5分ごとに動く（日付が変わったときや、「使用中」が古くなったときに、まとめを新しくする） */
function refreshSummary() {
  const ss = book_();
  if (!ss) return;
  const st = state_();
  const now = Date.now();
  if (st && st.day === dayKey_(now) && !st.live && now - st.at < 60 * 60000) return;   // 変わることがない
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return;
  try {
    refresh_(ss);
  } finally {
    lock.releaseLock();
  }
}

/* ===== 受け口 ===== */

function book_() {
  const id = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
  if (id) return SpreadsheetApp.openById(id);
  return SpreadsheetApp.getActiveSpreadsheet() || null;
}

function test_(p) {
  const ss = book_();
  if (!ss) return { ok: false, err: 'setup' };
  const dev = clip_(p.dev, 20) || '（名前なし）';
  const now = Date.now();
  PropertiesService.getScriptProperties().setProperty('lastTest', JSON.stringify({ t: now, dev: dev }));
  const lock = LockService.getScriptLock();
  if (lock.tryLock(20000)) {
    try { refresh_(ss); } finally { lock.releaseLock(); }
  }
  return { ok: true, sheet: ss.getName(), at: hm_(now) };
}

function record_(d) {
  const now = Date.now();
  const v = clean_(d, now);
  if (!v) return { ok: false, err: 'bad' };
  const ss = book_();
  if (!ss) return { ok: false, err: 'setup' };
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { ok: false, err: 'busy' };
  try {
    const sh = ensureLog_(ss);
    const last = sh.getLastRow();
    let row = 0;
    if (last >= 2) {
      const hit = sh.getRange(2, 10, last - 1, 1).createTextFinder(v.sid).matchEntireCell(true).findNext();
      if (hit) row = hit.getRow();
    }
    if (row) {
      const cur = sh.getRange(row, 1, 1, 11).getValues()[0];
      const cStart = ms_(cur[1]), cEnd = ms_(cur[2]);
      const cAct = Math.round(Number(cur[3]) * 60) || 0;
      const cN = Number(cur[10]) || 0;
      const newer = v.n >= cN;   // 届く順が入れかわっても、新しい知らせの「状態」だけを使う
      sh.getRange(row, 1, 1, 11).setValues([rowOf_({
        start: isFinite(cStart) ? Math.min(cStart, v.start) : v.start,
        end: isFinite(cEnd) ? Math.max(cEnd, v.end) : v.end,
        act: Math.max(cAct, v.act),
        name: v.name,
        who: mergeWho_(String(cur[5] || ''), v.who),
        dev: v.dev || String(cur[6] || ''),
        st: newer ? v.st : (cur[7] === '使用中' ? 'run' : 'pause'),
        n: Math.max(cN, v.n),
        sid: v.sid
      }, now)]);
    } else {
      sh.appendRow(rowOf_(v, now));
      sh.getRange(sh.getLastRow(), 1, 1, 11).setNumberFormats([KIROKU.LOG_FMT]);
    }
    try {
      refresh_(ss);
    } catch (e) {
      /* まとめが作れなくても、記録はそのまま（5分ごとの見なおしでもう一度作る） */
    }
  } finally {
    lock.releaseLock();
  }
  return { ok: true };
}

function clean_(d, now) {
  if (!d || typeof d !== 'object') return null;
  const sid = String(d.sid || '');
  if (!/^s[a-z0-9]{8,24}$/.test(sid)) return null;
  const start = Number(d.start), end = Number(d.end), act = Math.round(Number(d.act));
  if (!isFinite(start) || !isFinite(end) || !isFinite(act)) return null;
  if (start < now - 7 * KIROKU.DAY || end > now + 60 * 60000 || end < start || act < 0) return null;
  return {
    sid: sid,
    start: start,
    end: end,
    act: Math.min(act, Math.round((end - start) / 1000) + 60, 12 * 3600),
    name: clip_(d.name, 30) || clip_(d.app, 30) || '（なまえなし）',
    who: clip_(d.who, 40),
    dev: clip_(d.dev, 20),
    st: d.st === 'pause' ? 'pause' : 'run',
    n: Math.max(0, Math.floor(Number(d.n) || 0))
  };
}

function clip_(s, max) {
  return String(s == null ? '' : s)
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/^[=+\-@\s]+/, '')
    .trim()
    .slice(0, max);
}

function mergeWho_(a, b) {
  const out = [];
  (a + '・' + b).split('・').forEach(function (x) {
    x = x.trim();
    if (x && out.indexOf(x) < 0) out.push(x);
  });
  return out.join('・');
}

function rowOf_(v, now) {
  return [
    new Date(dayKey_(v.start) * KIROKU.DAY - KIROKU.JST),   // その日の0時（日本時間）
    new Date(v.start),
    new Date(v.end),
    v.act / 60,
    v.name,
    v.who,
    v.dev,
    v.st === 'run' ? '使用中' : '',
    new Date(now),
    v.sid,
    v.n
  ];
}

/* ===== バックアップ（アプリの中の記録の控え） ===== */

function backup_(d) {
  const now = Date.now();
  const v = cleanBk_(d, now);
  if (!v) return { ok: false, err: 'bad' };
  const ss = book_();
  if (!ss) return { ok: false, err: 'setup' };
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { ok: false, err: 'busy' };
  try {
    const sh = ensureBk_(ss);
    const first = KIROKU.BK_FIRST, dataCol = KIROKU.BK_DATA;
    const n = Math.max(sh.getLastRow() - first + 1, 0);
    // かくした2列（保存場所のしるし・保存した時刻）だけを読んで、書く行を決める
    const meta = n ? sh.getRange(first, 7, n, 2).getValues() : [];
    const group = v.app + '|' + v.id, day = dayKey_(v.at);
    let same = -1, oldest = -1, count = 0;
    meta.forEach(function (m, i) {
      if (String(m[0]) !== group) return;
      const at = Number(m[1]);
      count++;
      if (dayKey_(at) === day) same = i;
      if (oldest < 0 || at < Number(meta[oldest][1])) oldest = i;
    });
    let row;
    if (same >= 0) {
      if (Number(meta[same][1]) > v.at) return { ok: true, old: true };   // 届く順が入れかわったとき：古いほうは使わない
      row = first + same;                                                 // 同じ日の控えは、新しいもので上書き
    } else if (count >= KIROKU.BK_DAYS) {
      row = first + oldest;                                               // 7日分をこえたら、いちばん古い日の行に上書き
    } else if (n >= KIROKU.BK_ROWS) {
      // 行がいっぱい：30日より長く新しい控えが届いていない保存場所（もう使っていないもの）の、いちばん古い行を使う。
      // さいきんも届いている保存場所の控えは消さない。
      const newest = {};
      meta.forEach(function (m) { const g = String(m[0]), at = Number(m[1]); if (!(newest[g] >= at)) newest[g] = at; });
      let stale = -1;
      meta.forEach(function (m, i) {
        if (newest[String(m[0])] >= now - KIROKU.BK_STALE * KIROKU.DAY) return;
        if (stale < 0 || Number(m[1]) < Number(meta[stale][1])) stale = i;
      });
      if (stale >= 0) row = first + stale;
      else if (count > 0) row = first + oldest;   // ゆずってもらえる行がないとき：自分の、いちばん古い日の行に上書き（いちばん新しい控えは、かならず残す）
      else return { ok: false, err: 'full' };
    } else {
      row = first + n;
    }
    const cells = [];
    const parts = Math.ceil(v.data.length / KIROKU.BK_CELL);
    for (let i = 0; i < parts; i++) {
      cells.push('bk' + (i + 1) + 'of' + parts + '.' + v.data.substr(i * KIROKU.BK_CELL, KIROKU.BK_CELL));
    }
    const w = dataCol - 1 + parts;
    if (sh.getMaxColumns() < w) sh.insertColumnsAfter(sh.getMaxColumns(), w - sh.getMaxColumns());
    if (sh.getMaxRows() < row) sh.insertRowsAfter(sh.getMaxRows(), row - sh.getMaxRows());
    if (parts > 1) {   // 控えが大きいときだけ、「データ」が右へのびる
      const head = [];
      for (let c = dataCol + 1; c <= w; c++) head.push('データのつづき' + (c - dataCol + 1));
      const hr = sh.getRange(first - 1, dataCol + 1, 1, head.length);
      hr.setNumberFormat('@').setValues([head]).setFontWeight('bold').setBackground('#e8eef5').setFontColor('#202124');
      font_(hr);
      for (let c = dataCol + 1; c <= w; c++) sh.setColumnWidth(c, 160);
    }
    const all = sh.getMaxColumns();
    if (all > w) sh.getRange(row, w + 1, 1, all - w).clearContent();   // 前の控えのつづきが残らないように
    const line = [new Date(v.at), v.name, v.mode, v.dev, v.sum, Math.ceil(v.data.length * 3 / 4 / 1024) + ' KB', group, v.at].concat(cells);
    const fmt = ['m/d(ddd) h:mm', '@', '@', '@', '@', '@', '@', '0'];
    cells.forEach(function () { fmt.push('@'); });
    const range = sh.getRange(row, 1, 1, w);
    range.setNumberFormats([fmt]).setValues([line]);
    range.setWrapStrategy(SpreadsheetApp.WrapStrategy.CLIP);   // 長いデータで行が高くならないように
    font_(range);
    // アプリごと・保存場所ごとにまとめて、新しい日を上に
    const total = Math.max(sh.getLastRow() - first + 1, 0);
    if (total > 1) {
      sh.getRange(first, 1, total, all).sort([{ column: 2, ascending: true }, { column: 7, ascending: true }, { column: 8, ascending: false }]);
    }
  } finally {
    lock.releaseLock();
  }
  return { ok: true };
}

function cleanBk_(d, now) {
  if (!d || typeof d !== 'object' || d.t !== 'bk') return null;
  const app = String(d.app || ''), id = String(d.id || ''), data = String(d.data || '');
  if (!/^[a-z0-9_-]{1,20}$/.test(app) || !/^b[a-z0-9]{8,24}$/.test(id)) return null;
  if (data.length < 16 || data.length > KIROKU.BK_CELL * KIROKU.BK_CELLS || !/^[A-Za-z0-9_-]+$/.test(data)) return null;
  const at = Number(d.at);
  if (!isFinite(at) || at < now - 3 * KIROKU.DAY || at > now + 60 * 60000) return null;
  return {
    app: app,
    id: id,
    at: Math.round(at),
    data: data,
    name: clip_(d.name, 30) || app,
    mode: d.mode === 'home' ? 'ホーム画面のアプリ' : 'ブラウザ（Safariなど）',
    dev: clip_(d.dev, 20),
    sum: clip_(d.sum, 60)
  };
}

function ensureBk_(ss) {
  let sh = ss.getSheetByName(KIROKU.BK);
  const fresh = !sh;
  if (!sh) sh = ss.insertSheet(KIROKU.BK, ss.getSheets().length);
  const H = KIROKU.BK_HEAD;
  const head = sh.getRange(KIROKU.BK_FIRST - 1, 1, 1, H.length);
  if (fresh || head.getValues()[0].join('|') !== H.join('|')) {
    const note = sh.getRange(1, 1, 2, 1);
    note.setNumberFormat('@').setValues([[KIROKU.BK_NOTE[0]], [KIROKU.BK_NOTE[1]]]).setFontColor('#5f6368');
    font_(note);
    sh.getRange(1, 1, 1, 1).setFontWeight('bold').setFontColor('#202124');
    head.setNumberFormat('@').setValues([H]).setFontWeight('bold').setBackground('#e8eef5').setFontColor('#202124');
    font_(head);
    sh.setFrozenRows(KIROKU.BK_FIRST - 1);
    KIROKU.BK_W.forEach(function (w, i) { sh.setColumnWidth(i + 1, w); });
    sh.hideColumns(7, 2);
    protect_(sh);
  }
  return sh;
}

/* ===== シートの用意 ===== */

function ensureLog_(ss) {
  let sh = ss.getSheetByName(KIROKU.LOG);
  const fresh = !sh;
  if (!sh) sh = ss.insertSheet(KIROKU.LOG);
  const head = sh.getRange(1, 1, 1, KIROKU.HEAD.length);
  if (fresh || head.getValues()[0].join('|') !== KIROKU.HEAD.join('|')) {
    head.setValues([KIROKU.HEAD]).setFontWeight('bold').setBackground('#e8eef5').setFontColor('#202124');
    font_(head);
    sh.setFrozenRows(1);
    KIROKU.LOG_W.forEach(function (w, i) { sh.setColumnWidth(i + 1, w); });
    sh.hideColumns(10, 2);
    if (sh.getMaxRows() > 1) sh.getRange(2, 1, sh.getMaxRows() - 1, 11).setNumberFormats(
      Array.apply(null, Array(sh.getMaxRows() - 1)).map(function () { return KIROKU.LOG_FMT; }));
    protect_(sh);
  }
  return sh;
}

function ensureSum_(ss) {
  let sh = ss.getSheetByName(KIROKU.SUM);
  if (!sh) {
    const blank = ss.getSheets().filter(function (s) {
      return s.getName() !== KIROKU.LOG && s.getLastRow() === 0 && s.getLastColumn() === 0 && s.getCharts().length === 0;
    })[0];
    sh = blank ? blank.setName(KIROKU.SUM) : ss.insertSheet(KIROKU.SUM, 0);
  }
  KIROKU.SUM_W.forEach(function (w, i) { sh.setColumnWidth(i + 1, w); });
  sh.setTabColor('#3E7CB1');
  protect_(sh);
  return sh;
}

/** 日本語の字形のゴシック体にする（使えないときは そのまま） */
function font_(range) {
  try { range.setFontFamily(KIROKU.FONT); } catch (e) { /* そのまま */ }
}

/** うっかり書きかえないように（書きかえようとすると注意が出るだけ） */
function protect_(sh) {
  if (!sh.getProtections(SpreadsheetApp.ProtectionType.SHEET).length) sh.protect().setWarningOnly(true);
}

function state_() {
  try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('sumState') || 'null'); } catch (e) { return null; }
}

/* ===== まとめ ===== */

function refresh_(ss) {
  const log = ensureLog_(ss);
  let sum = ss.getSheetByName(KIROKU.SUM);
  if (!sum) sum = ensureSum_(ss);
  const now = Date.now();
  const props = PropertiesService.getScriptProperties();
  let test = null;
  try { test = JSON.parse(props.getProperty('lastTest') || 'null'); } catch (e) { test = null; }
  const rows = readLog_(log);
  const view = build_(rows, now, { test: test });
  write_(sum, view);
  try {
    writeClaude_(ss, rows, now);
  } catch (e) {
    /* Claude用 が書けなくても、まとめはそのまま */
  }
  try {
    chart_(sum, view.chart);
  } catch (e) {
    /* グラフが作れなくても、表はそのまま */
  }
  props.setProperty('sumState', JSON.stringify({ day: dayKey_(now), live: view.live, at: now }));
}

function readLog_(sh) {
  const last = sh.getLastRow();
  if (last < 2) return [];
  const from = Math.max(2, last - 2999);
  return sh.getRange(from, 1, last - from + 1, 11).getValues().map(function (r) {
    const start = ms_(r[1]), end = ms_(r[2]), min = Number(r[3]);
    if (!isFinite(start) || !isFinite(end) || !isFinite(min)) return null;
    return {
      start: start,
      end: Math.max(start, end),
      min: Math.max(0, min),
      name: String(r[4] || '').trim() || '（なまえなし）',
      who: String(r[5] || '').trim(),
      dev: String(r[6] || '').trim(),
      st: String(r[7] || ''),
      recv: ms_(r[8])
    };
  }).filter(function (r) { return r; });
}

/** 表の中身と見た目を組み立てる（シートには触らない） */
function build_(rows, now, extra) {
  const K = KIROKU;
  const today = dayKey_(now);
  const names = K.APPS.slice();
  rows.filter(function (r) { return dayKey_(r.start) > today - 30; })
    .sort(function (a, b) { return a.start - b.start; })
    .forEach(function (r) { if (names.indexOf(r.name) < 0) names.push(r.name); });
  const colors = names.map(function (n, i) {
    const k = K.APPS.indexOf(n);
    return k >= 0 ? K.COLORS[k] : K.MORE_COLORS[(i - K.APPS.length) % K.MORE_COLORS.length];
  });
  const live = rows.filter(function (r) {
    return r.st === '使用中' && isFinite(r.recv) && now - r.recv <= K.LIVE_MS && now - r.recv > -10 * 60000;
  });
  const isLive = function (r) { return live.indexOf(r) >= 0; };
  const W = Math.max(6, names.length + 2);
  const g = grid_(W);
  const GREY = '#5f6368';
  const SEC = { bold: true, bg: '#dbe7f3', size: 12 };
  const HEAD = { bold: true, bg: '#f1f3f4', color: '#3c4043' };
  const TOTAL = { bold: true, bg: '#fafafa' };

  // いまのようす
  g.row(['アプリの利用記録'], { bold: true, size: 15 });
  const recvs = rows.map(function (r) { return r.recv; }).filter(isFinite);
  const lastRecv = recvs.length ? Math.max.apply(null, recvs) : null;
  g.row(['最後に記録が届いた時刻：' + (lastRecv ? mdhm_(lastRecv) : 'まだありません')], { color: GREY });
  g.row(['いま使っているアプリ：' + (live.length
    ? live.slice().sort(function (a, b) { return a.start - b.start; }).map(function (r) {
      return r.name + (r.who ? '（' + r.who + '）' : '') + '　' + hm_(r.start) + 'から';
    }).join('、')
    : 'なし')], live.length ? { bold: true, bg: '#e6f4ea', color: '#137333' } : { bold: true });
  g.row([extra && extra.test ? '接続テスト：' + mdhm_(extra.test.t) + ' に「' + extra.test.dev + '」からつながりました' : ''], { color: GREY, size: 10 });
  g.row([]);

  // きょう
  g.row(['きょう　' + md_(now)], SEC);
  const t0 = g.row(['アプリ', '利用時間', '回数', 'はじめ', 'おわり', 'だれ'], HEAD);
  let totMin = 0, totCnt = 0;
  names.forEach(function (n) {
    const rs = rows.filter(function (r) { return r.name === n && dayKey_(r.start) === today; });
    const m = sum_(rs.map(function (r) { return r.min; }));
    totMin += m;
    totCnt += rs.length;
    if (!rs.length) {
      g.row([n, '―', '', '', '', ''], { color: GREY });
      return;
    }
    const first = Math.min.apply(null, rs.map(function (r) { return r.start; }));
    const lastR = rs.reduce(function (a, b) { return b.end > a.end ? b : a; });
    const nowUsing = rs.some(isLive);
    g.row([n, dur_(m), rs.length + '回', hm_(first), nowUsing ? '使用中' : hm_(lastR.end), whoOf_(rs)],
      nowUsing ? { bg: '#e6f4ea' } : {});
  });
  g.row(['合計', totCnt ? dur_(totMin) : '―', totCnt ? totCnt + '回' : '', '', '', ''], TOTAL);
  g.table(t0, names.length + 2, 6);
  g.row([]);

  // さいきんの記録
  g.row(['さいきんの記録（新しい順・' + K.RECENT + '件まで）'], SEC);
  const r0 = g.row(['日付', 'はじめ', 'おわり', '利用時間', 'アプリ', 'だれ'], HEAD);
  const recent = rows.slice().sort(function (a, b) { return b.start - a.start; }).slice(0, K.RECENT);
  for (let i = 0; i < K.RECENT; i++) {   // 行の数をいつも同じにして、下の表とグラフの位置を動かさない
    const r = recent[i];
    if (!r) {
      g.row([i === 0 ? 'まだ記録がありません' : ''], { color: GREY });
      continue;
    }
    const lv = isLive(r);
    g.row([md_(r.start), hm_(r.start), lv ? '使用中' : hm_(r.end), dur_(r.min), r.name, r.who], lv ? { bg: '#e6f4ea' } : {});
  }
  g.table(r0, K.RECENT + 1, 6);
  g.row([]);

  // この7日間
  g.row(['この7日間（分）'], SEC);
  const d0 = g.row(['日付'].concat(names, ['合計']), HEAD, true);
  const colSum = names.map(function () { return 0; });
  for (let k = today - 6; k <= today; k++) {
    const vals = names.map(function (n, i) {
      const m = Math.round(sum_(rows.filter(function (r) { return r.name === n && dayKey_(r.start) === k; })
        .map(function (r) { return r.min; })));
      colSum[i] += m;
      return m;
    });
    g.row([md_(k * K.DAY - K.JST + 12 * 3600000)].concat(vals, [sum_(vals)]), k === today ? { bold: true } : {});
  }
  g.row(['7日間の合計'].concat(colSum, [sum_(colSum)]), TOTAL);
  g.table(d0, 9, names.length + 2);
  g.row([]);

  const view = g.done();
  view.live = live.length > 0;
  view.chart = { top: d0, n: names.length, at: view.cells.length + 1, colors: colors, names: names };
  return view;
}

function grid_(w) {
  const g = { w: w, cells: [], fmt: [], bg: [], weight: [], color: [], size: [], align: [], wrap: [], tables: [] };
  g.row = function (vals, o, wrap) {
    o = o || {};
    const c = [], f = [], b = [], wt = [], fc = [], s = [], a = [];
    for (let i = 0; i < w; i++) {
      const v = i < vals.length && vals[i] != null ? vals[i] : '';
      const isNum = typeof v === 'number';
      c.push(v);
      f.push(isNum ? '0' : '@');
      b.push(o.bg || null);
      wt.push(o.bold ? 'bold' : 'normal');
      fc.push(o.color || '#202124');
      s.push(o.size || 11);
      a.push(isNum ? 'right' : 'left');
    }
    g.cells.push(c); g.fmt.push(f); g.bg.push(b); g.weight.push(wt); g.color.push(fc); g.size.push(s); g.align.push(a);
    if (wrap) g.wrap.push(g.cells.length);
    return g.cells.length;   // シートでの行の番号
  };
  g.table = function (row, h, cols) { g.tables.push({ row: row, h: h, w: cols }); };
  g.done = function () {
    return { w: w, cells: g.cells, fmt: g.fmt, bg: g.bg, weight: g.weight, color: g.color, size: g.size, align: g.align, wrap: g.wrap, tables: g.tables };
  };
  return g;
}

function write_(sh, v) {
  const R = v.cells.length, W = v.w;
  if (sh.getMaxColumns() < W) sh.insertColumnsAfter(sh.getMaxColumns(), W - sh.getMaxColumns());
  if (sh.getMaxRows() < R + 30) sh.insertRowsAfter(sh.getMaxRows(), R + 30 - sh.getMaxRows());
  const oldR = sh.getLastRow(), oldW = sh.getLastColumn();
  if (oldR > R) sh.getRange(R + 1, 1, oldR - R, Math.max(oldW, W)).clear();
  if (oldW > W) sh.getRange(1, W + 1, Math.max(oldR, R), oldW - W).clear();
  const rg = sh.getRange(1, 1, R, W);
  rg.setBorder(false, false, false, false, false, false);
  rg.setNumberFormats(v.fmt);
  rg.setValues(v.cells);
  rg.setBackgrounds(v.bg)
    .setFontWeights(v.weight)
    .setFontColors(v.color)
    .setFontSizes(v.size)
    .setHorizontalAlignments(v.align)
    .setVerticalAlignment('middle')
    .setWrap(false);
  font_(rg);
  v.wrap.forEach(function (r) { sh.getRange(r, 1, 1, W).setWrap(true); });
  v.tables.forEach(function (t) {
    sh.getRange(t.row, 1, t.h, t.w).setBorder(true, true, true, true, true, true, '#cfd6dd', SpreadsheetApp.BorderStyle.SOLID);
  });
}

/** Claude の確認表が読むシート：さいきん62日（800回まで）、新しい順。時刻は1970年からのミリ秒、利用時間は秒 */
function writeClaude_(ss, rows, now) {
  const K = KIROKU;
  let sh = ss.getSheetByName(K.CL);
  if (!sh) {
    sh = ss.insertSheet(K.CL);
    try { sh.hideSheet(); } catch (e) { /* 見えたままでもよい */ }
  }
  const since = now - K.CL_DAYS * K.DAY;
  const list = rows.filter(function (r) { return r.start >= since; })
    .sort(function (a, b) { return b.start - a.start; })
    .slice(0, K.CL_MAX);
  const vals = [K.CL_HEAD].concat(list.map(function (r) {
    return [r.start, r.end, Math.round(r.min * 60), r.name, r.who, r.dev, r.st, isFinite(r.recv) ? r.recv : ''];
  }));
  const fmts = vals.map(function (row, i) {
    return row.map(function (v) { return i > 0 && typeof v === 'number' ? '0' : '@'; });
  });
  const old = sh.getLastRow();
  if (old > vals.length) sh.getRange(vals.length + 1, 1, old - vals.length, K.CL_HEAD.length).clear();
  if (sh.getMaxRows() < vals.length) sh.insertRowsAfter(sh.getMaxRows(), vals.length - sh.getMaxRows());
  const rg = sh.getRange(1, 1, vals.length, K.CL_HEAD.length);
  rg.setNumberFormats(fmts);
  rg.setValues(vals);
}

function chart_(sh, c) {
  const props = PropertiesService.getScriptProperties();
  const sig = JSON.stringify(c);
  const idOf = function (x) { try { const i = x.getChartId(); return i == null ? '' : String(i); } catch (e) { return ''; } };
  const charts = sh.getCharts();
  const id = props.getProperty('chartId') || '';
  // このコードで作ったグラフだけを作りなおす（ほかに足したグラフには触らない）
  let mine = id ? charts.filter(function (x) { return idOf(x) === id; }) : charts;
  if (mine.length === 1 && props.getProperty('chartSig') === sig) return;
  mine.forEach(function (x) { sh.removeChart(x); });
  const before = sh.getCharts().map(idOf);
  const chart = sh.newChart().asColumnChart()
    .addRange(sh.getRange(c.top, 1, 8, c.n + 1))
    .setNumHeaders(1)
    .setStacked()
    .setColors(c.colors)
    .setLegendPosition(Charts.Position.BOTTOM)
    .setTitle('この7日間の利用時間（分）')
    .setPosition(c.at, 1, 0, 0)
    .setOption('width', 640)
    .setOption('height', 340)
    .build();
  sh.insertChart(chart);
  const made = sh.getCharts().map(idOf).filter(function (i) { return i && before.indexOf(i) < 0; });
  if (made.length === 1) props.setProperty('chartId', made[0]);
  else props.deleteProperty('chartId');
  props.setProperty('chartSig', sig);
}

/* ===== 日付と時間（日本時間で数える） ===== */

function ms_(v) {
  if (v instanceof Date) return v.getTime();
  if (typeof v === 'number' && v > 20000) return (v - 25569) * KIROKU.DAY - KIROKU.JST;   // 日付の書式が外れて数になったとき
  return NaN;
}

function dayKey_(ms) { return Math.floor((ms + KIROKU.JST) / KIROKU.DAY); }

function jst_(ms) {
  const d = new Date(ms + KIROKU.JST);
  return { m: d.getUTCMonth() + 1, d: d.getUTCDate(), w: d.getUTCDay(), h: d.getUTCHours(), mi: d.getUTCMinutes() };
}

function md_(ms) {
  const j = jst_(ms);
  return j.m + '/' + j.d + '(' + '日月火水木金土'.charAt(j.w) + ')';
}

function hm_(ms) {
  const j = jst_(ms);
  return j.h + ':' + (j.mi < 10 ? '0' : '') + j.mi;
}

function mdhm_(ms) { return md_(ms) + ' ' + hm_(ms); }

function dur_(min) {
  if (!(min > 0)) return '―';
  if (min < 1) return '1分未満';
  const m = Math.round(min);
  if (m < 60) return m + '分';
  const h = Math.floor(m / 60), r = m % 60;
  return h + '時間' + (r ? r + '分' : '');
}

function sum_(a) { return a.reduce(function (s, x) { return s + (Number(x) || 0); }, 0); }

function whoOf_(rs) {
  return rs.reduce(function (acc, r) { return mergeWho_(acc, r.who); }, '');
}
