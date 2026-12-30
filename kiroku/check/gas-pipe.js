// gas.js を模擬のスプレッドシートで動かしつづけ、1行ずつの命令（JSON）に答える（hozon-check.py が使う）。
//   {"cmd":"post","body":"…","now":ミリ秒} → doPost の返事
//   {"cmd":"grid","sheet":"バックアップ"} → シートの値（日付はミリ秒の数）
//   {"cmd":"warnings"} → 自動変換の見はりに かかったもの
'use strict';
const { makeEnv } = require('./gasmock');
const FILE = process.argv[2] || require('path').join(__dirname, '..', 'gas.js');
const env = makeEnv({ file: FILE, now: Date.now() });
env.ctx.setup();
const rl = require('readline').createInterface({ input: process.stdin });
rl.on('line', line => {
  let out;
  try {
    const c = JSON.parse(line);
    if (c.now) env.now = c.now;
    if (c.cmd === 'post') out = JSON.parse(env.ctx.doPost({ postData: { contents: c.body } }).text);
    else if (c.cmd === 'grid') { const sh = env.ss.getSheetByName(c.sheet); out = sh ? sh.grid(null, c.cols || 20).map(r => r.map(v => (v instanceof Date ? v.getTime() : v))) : null; }
    else if (c.cmd === 'warnings') out = env.warnings;
    else out = { err: 'cmd' };
  } catch (e) { out = { err: String((e && e.message) || e) }; }
  process.stdout.write(JSON.stringify(out) + '\n');
});
