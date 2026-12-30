// Google Apps Script の模擬（gas.js を Node で動かして点検するため）。
// シートの値・書式・グラフ・トリガー・プロパティを記録し、実物と同じように
// 範囲の大きさが合わないとき・シートの外を指したときはエラーにする。
'use strict';
const vm = require('vm');
const fs = require('fs');

function makeEnv(opts = {}) {
  const env = { now: opts.now || Date.UTC(2026, 11, 21, 10, 0, 0), warnings: [], calls: [], chartSeq: 1000 };
  let idSeq = 1;

  class Sheet {
    constructor(ss, name) {
      this.ss = ss; this.name = name; this.maxRows = 1000; this.maxCols = 26;
      this.cells = new Map(); // "r,c" -> {v, fmt, bg, bold, color, size, align, wrap, font}
      this.frozen = 0; this.hidden = new Set(); this.widths = {}; this.charts = []; this.protections = []; this.tab = null;
    }
    key(r, c) { return r + ',' + c; }
    cell(r, c) { const k = this.key(r, c); if (!this.cells.has(k)) this.cells.set(k, { v: '', fmt: null }); return this.cells.get(k); }
    peek(r, c) { return this.cells.get(this.key(r, c)); }
    getName() { return this.name; }
    setName(n) { this.name = n; return this; }
    getLastRow() { let m = 0; for (const [k, x] of this.cells) if (x.v !== '' && x.v != null) m = Math.max(m, +k.split(',')[0]); return m; }
    getLastColumn() { let m = 0; for (const [k, x] of this.cells) if (x.v !== '' && x.v != null) m = Math.max(m, +k.split(',')[1]); return m; }
    getMaxRows() { return this.maxRows; }
    getMaxColumns() { return this.maxCols; }
    insertColumnsAfter(after, n) { if (after > this.maxCols) throw new Error('bad col'); this.maxCols += n; }
    insertRowsAfter(after, n) { if (after > this.maxRows) throw new Error('bad row'); this.maxRows += n; }
    getRange(r, c, h = 1, w = 1) {
      if (typeof r === 'string') throw new Error('A1表記は模擬していない: ' + r);
      if (![r, c, h, w].every(Number.isInteger) || r < 1 || c < 1 || h < 1 || w < 1) throw new Error(`範囲がおかしい: ${r},${c},${h},${w}`);
      if (r + h - 1 > this.maxRows || c + w - 1 > this.maxCols) throw new Error(`シートの外: ${r},${c},${h},${w} (max ${this.maxRows}x${this.maxCols})`);
      return new Range(this, r, c, h, w);
    }
    appendRow(vals) {
      const r = this.getLastRow() + 1;
      if (r > this.maxRows) this.maxRows = r;
      if (vals.length > this.maxCols) this.maxCols = vals.length;
      vals.forEach((v, i) => { const x = this.cell(r, i + 1); x.v = v; env.checkParse(this, r, i + 1, v); });
      return this;
    }
    setFrozenRows(n) { this.frozen = n; }
    setColumnWidth(c, w) { this.widths[c] = w; return this; }
    hideColumns(c, n = 1) { for (let i = 0; i < n; i++) this.hidden.add(c + i); }
    getCharts() { return this.charts.slice(); }
    removeChart(ch) { const i = this.charts.indexOf(ch); if (i < 0) throw new Error('no chart'); this.charts.splice(i, 1); }
    newChart() { return new ChartBuilder(this); }
    insertChart(ch) { ch.id = ++env.chartSeq; ch.getChartId = function () { return this.id; }; this.charts.push(ch); }
    protect() { const p = { warn: false, setWarningOnly(b) { this.warn = b; return this; } }; this.protections.push(p); return p; }
    getProtections(type) { if (type !== 'SHEET') throw new Error('type'); return this.protections.slice(); }
    setTabColor(c) { this.tab = c; return this; }
    hideSheet() { if (this.ss.sheets.filter(x => !x.hiddenSheet).length <= 1) throw new Error('見えるシートが1つもなくなる'); this.hiddenSheet = true; if (this.ss.active === this) this.ss.active = this.ss.sheets.find(x => !x.hiddenSheet); return this; }
    isSheetHidden() { return !!this.hiddenSheet; }
    // 点検用：値の表
    grid(rows, cols) {
      const R = rows || this.getLastRow(), C = cols || this.getLastColumn(), out = [];
      for (let r = 1; r <= R; r++) { const row = []; for (let c = 1; c <= C; c++) { const x = this.peek(r, c); row.push(x ? x.v : ''); } out.push(row); }
      return out;
    }
  }

  class Range {
    constructor(sh, r, c, h, w) { Object.assign(this, { sh, r, c, h, w }); }
    each(fn) { for (let i = 0; i < this.h; i++) for (let j = 0; j < this.w; j++) fn(this.sh.cell(this.r + i, this.c + j), i, j); return this; }
    check2d(a, what) {
      if (!Array.isArray(a) || a.length !== this.h) throw new Error(`${what}: 行の数が合わない (${a && a.length} != ${this.h})`);
      a.forEach(row => { if (!Array.isArray(row) || row.length !== this.w) throw new Error(`${what}: 列の数が合わない (${row && row.length} != ${this.w})`); });
    }
    getRow() { return this.r; }
    getValues() { const out = []; for (let i = 0; i < this.h; i++) { const row = []; for (let j = 0; j < this.w; j++) { const x = this.sh.peek(this.r + i, this.c + j); const v = x ? x.v : ''; row.push(v instanceof Date ? new FakeDate(v.getTime()) : v); } out.push(row); } return out; }
    setValues(a) { this.check2d(a, 'setValues'); return this.each((x, i, j) => { x.v = a[i][j] == null ? '' : a[i][j]; env.checkParse(this.sh, this.r + i, this.c + j, x.v); }); }
    setValue(v) { return this.setValues([[v]]); }
    setNumberFormats(a) { this.check2d(a, 'setNumberFormats'); return this.each((x, i, j) => { x.fmt = a[i][j]; }); }
    setNumberFormat(f) { return this.each(x => { x.fmt = f; }); }
    setBackgrounds(a) { this.check2d(a, 'setBackgrounds'); return this.each((x, i, j) => { x.bg = a[i][j]; }); }
    setBackground(b) { return this.each(x => { x.bg = b; }); }
    setFontWeights(a) { this.check2d(a, 'setFontWeights'); return this.each((x, i, j) => { x.bold = a[i][j] === 'bold'; }); }
    setFontWeight(b) { return this.each(x => { x.bold = b === 'bold'; }); }
    setFontColors(a) { this.check2d(a, 'setFontColors'); return this.each((x, i, j) => { x.color = a[i][j]; }); }
    setFontColor(c) { return this.each(x => { x.color = c; }); }
    setFontSizes(a) { this.check2d(a, 'setFontSizes'); return this.each((x, i, j) => { x.size = a[i][j]; }); }
    setHorizontalAlignments(a) { this.check2d(a, 'setHorizontalAlignments'); return this.each((x, i, j) => { x.align = a[i][j]; }); }
    setVerticalAlignment(v) { return this.each(x => { x.valign = v; }); }
    setFontFamily(f) { return this.each(x => { x.font = f; }); }
    setWrap(b) { return this.each(x => { x.wrap = b; }); }
    setWrapStrategy(w) { if (!['CLIP', 'WRAP', 'OVERFLOW'].includes(w)) throw new Error('setWrapStrategy'); return this.each(x => { x.wrapStrategy = w; }); }
    // 範囲の中の行を、列（シートの左からの番号）の順にならべかえる。値も書式も一緒に動く。空のセルは最後。
    sort(spec) {
      const specs = (Array.isArray(spec) ? spec : [spec]).map(x => (typeof x === 'number' ? { column: x, ascending: true } : x));
      specs.forEach(x => { if (!Number.isInteger(x.column) || x.column < this.c || x.column > this.c + this.w - 1) throw new Error('sort: 列が範囲の外 ' + x.column); });
      const rows = [];
      for (let i = 0; i < this.h; i++) { const row = []; for (let j = 0; j < this.w; j++) row.push(this.sh.cells.get(this.sh.key(this.r + i, this.c + j))); rows.push(row); }
      const val = (row, col) => { const x = row[col - this.c]; const v = x ? x.v : ''; return v instanceof Date ? v.getTime() : v; };
      const rank = v => (v === '' || v == null ? 2 : (typeof v === 'number' ? 0 : 1));   // 数 → 文字 → 空
      const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
      const idx = rows.map((_, i) => i);
      idx.sort((p, q) => {
        for (const sp of specs) {
          const a = val(rows[p], sp.column), b = val(rows[q], sp.column);
          const ra = rank(a), rb = rank(b);
          if (ra === 2 || rb === 2) { if (ra !== rb) return ra - rb; continue; }
          const d = ra !== rb ? ra - rb : cmp(a, b);
          if (d) return sp.ascending === false ? -d : d;
        }
        return p - q;
      });
      for (let i = 0; i < this.h; i++) for (let j = 0; j < this.w; j++) {
        const k = this.sh.key(this.r + i, this.c + j), x = rows[idx[i]][j];
        if (x) this.sh.cells.set(k, x); else this.sh.cells.delete(k);
      }
      return this;
    }
    setBorder(t, l, b, r, v, h, color, style) {
      if (arguments.length !== 6 && arguments.length !== 8) throw new Error('setBorder の引数の数');
      return this.each(x => { x.border = t ? (color + '/' + style) : null; });
    }
    clear() { return this.each(x => { for (const k of Object.keys(x)) delete x[k]; x.v = ''; x.fmt = null; }); }
    clearContent() { return this.each(x => { x.v = ''; }); }
    createTextFinder(text) {
      const range = this; let entire = false;
      const tf = {
        matchEntireCell(b) { entire = b; return tf; },
        findNext() {
          for (let i = 0; i < range.h; i++) for (let j = 0; j < range.w; j++) {
            const x = range.sh.peek(range.r + i, range.c + j); const s = x ? String(x.v) : '';
            if (entire ? s === text : s.indexOf(text) >= 0) return new Range(range.sh, range.r + i, range.c + j, 1, 1);
          }
          return null;
        }
      };
      return tf;
    }
  }

  class ChartBuilder {
    constructor(sh) { this.sh = sh; this.o = { ranges: [], options: {} }; }
    asColumnChart() { this.o.type = 'column'; return this; }
    addRange(r) { if (!(r instanceof Range)) throw new Error('range'); this.o.ranges.push({ r: r.r, c: r.c, h: r.h, w: r.w }); return this; }
    setNumHeaders(n) { this.o.headers = n; return this; }
    setStacked() { this.o.stacked = true; return this; }
    setColors(c) { if (!Array.isArray(c)) throw new Error('colors'); this.o.colors = c.slice(); return this; }
    setLegendPosition(p) { if (!p) throw new Error('legend'); this.o.legend = p; return this; }
    setTitle(t) { this.o.title = t; return this; }
    setPosition(r, c, x, y) { if (arguments.length !== 4) throw new Error('setPosition'); this.o.pos = { r, c }; return this; }
    setOption(k, v) { this.o.options[k] = v; return this; }
    build() { if (!this.o.type || !this.o.ranges.length) throw new Error('chart'); return { spec: JSON.parse(JSON.stringify(this.o)) }; }
  }

  class Spreadsheet {
    constructor(name) { this.id = 'ss' + idSeq++; this.name = name; this.sheets = [new Sheet(this, 'シート1')]; this.tz = 'America/New_York'; this.locale = 'en_US'; this.active = this.sheets[0]; this.toasts = []; }
    getId() { return this.id; }
    getUrl() { return 'https://docs.google.com/spreadsheets/d/' + this.id + '/edit'; }
    getName() { return this.name; }
    getSheetByName(n) { return this.sheets.find(s => s.name === n) || null; }
    getSheets() { return this.sheets.slice(); }
    insertSheet(name, index) { if (this.getSheetByName(name)) throw new Error('同じ名前のシート'); const s = new Sheet(this, name); if (index == null) this.sheets.push(s); else this.sheets.splice(index, 0, s); this.active = s; return s; }
    setSpreadsheetTimeZone(tz) { this.tz = tz; }
    setSpreadsheetLocale(l) { this.locale = l; }
    setActiveSheet(s) { this.active = s; return s; }
    moveActiveSheet(pos) { const i = this.sheets.indexOf(this.active); this.sheets.splice(i, 1); this.sheets.splice(pos - 1, 0, this.active); }
    toast(msg, title, sec) { this.toasts.push(msg); }
  }

  const ss = new Spreadsheet(opts.name || 'アプリの利用記録');
  env.ss = ss;
  env.books = { [ss.id]: ss };
  env.noActive = !!opts.noActive;
  env.logs = [];
  const props = new Map();
  env.props = props;
  const triggers = [];
  env.triggers = triggers;
  let lockHeld = false;

  // 実物の Sheets は、書式が「書式なしテキスト」でないセルに数字・時刻・日付らしい文字を入れると、自動で数などに変える。
  // そうなる書き方をしていないかを見はる。
  env.checkParse = (sh, r, c, v) => {
    if (typeof v !== 'string' || v === '') return;
    const x = sh.peek(r, c);
    if (x && x.fmt === '@') return;
    if (/^\s*[-+]?\d[\d,]*(\.\d+)?\s*$/.test(v) || /^\d{1,2}:\d{2}/.test(v) || /^\d{1,4}[\/\-]\d{1,2}/.test(v) || /^\d+月\d+日/.test(v) || /^[=+\-@]/.test(v)) {
      env.warnings.push(`${sh.name}!R${r}C${c} に「${v}」（書式 ${x ? x.fmt : 'なし'}）`);
    }
  };

  const ctx = {
    console: { log: (...a) => env.logs.push(a.join(' ')), error: (...a) => env.logs.push(a.join(' ')) },
    JSON, Math, Array, Object, String, Number, RegExp, Error, isFinite, isNaN, parseInt, parseFloat,
    SpreadsheetApp: {
      getActiveSpreadsheet: () => (env.noActive ? null : ss),
      openById: id => { if (!env.books[id]) throw new Error('openById: ' + id); return env.books[id]; },
      create: name => { const b = new Spreadsheet(name); env.books[b.id] = b; env.created = b; return b; },
      BorderStyle: { SOLID: 'SOLID' },
      WrapStrategy: { CLIP: 'CLIP', WRAP: 'WRAP', OVERFLOW: 'OVERFLOW' },
      ProtectionType: { SHEET: 'SHEET' }
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: k => (props.has(k) ? props.get(k) : null),
        setProperty: (k, v) => { if (typeof v !== 'string') throw new Error('setProperty は文字だけ'); props.set(k, v); },
        deleteProperty: k => { props.delete(k); }
      })
    },
    LockService: {
      getScriptLock: () => ({
        tryLock: ms => { if (lockHeld) return false; lockHeld = true; return true; },
        releaseLock: () => { lockHeld = false; }
      })
    },
    ContentService: {
      MimeType: { JSON: 'JSON', JAVASCRIPT: 'JAVASCRIPT', TEXT: 'TEXT' },
      createTextOutput: text => ({ text, mime: 'TEXT', setMimeType(m) { this.mime = m; return this; } })
    },
    ScriptApp: {
      getProjectTriggers: () => triggers.slice(),
      deleteTrigger: t => { const i = triggers.indexOf(t); if (i >= 0) triggers.splice(i, 1); },
      newTrigger: fn => ({
        timeBased: () => ({
          everyMinutes: n => {
            if (![1, 5, 10, 15, 30].includes(n)) throw new Error('everyMinutes');
            return { create: () => { const t = { fn, n, getHandlerFunction: () => fn }; triggers.push(t); return t; } };
          }
        })
      })
    },
    Charts: { Position: { BOTTOM: 'BOTTOM', TOP: 'TOP', RIGHT: 'RIGHT', NONE: 'NONE' } }
  };
  // Date：Date.now() だけ時計を進められるようにする
  const RealDate = Date;
  class FakeDate extends RealDate {
    constructor(...a) { if (a.length === 0) super(env.now); else super(...a); }
    static now() { return env.now; }
  }
  ctx.Date = FakeDate;
  env.isLocked = () => lockHeld;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(opts.file, 'utf8'), ctx, { filename: 'gas.js' });
  env.ctx = ctx;
  return env;
}

module.exports = { makeEnv };
