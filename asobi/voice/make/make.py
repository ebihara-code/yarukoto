"""読み上げの録音を作って、アプリの voice/ に入れる。用意は README.md。
  python make.py                  足りない文だけ合成して入れる（できている録音はそのまま使う）
  python make.py --check          足りない文・いらない録音を出すだけ
  python make.py --redo りんご    読みや設定を直したとき：文か読みに「りんご」が入っているものを作り直す（いくつでも書ける）
  python make.py --ja             日本語を全部作り直す（声や設定を変えたとき。英語は --en、両方は --all）
終わると index.html の VOICE も書きかわる。そのあと APP_VER を新しくして、check.js を通す。"""
import glob, hashlib, json, os, re, subprocess, sys, time
HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.dirname(HERE); PAGE = os.path.join(os.path.dirname(OUT), 'index.html'); sys.path.insert(0, HERE); sys.dont_write_bytecode = True
import yomi

def main():
    av = sys.argv[1:]; html = open(PAGE, encoding='utf-8').read(); D = json.loads(subprocess.check_output(['node', HERE + '/lines.js', PAGE])); J = yomi.build(D)
    miss = [t for _, l, t in D['lines'] if l == 'ja' and t not in J]
    if miss: raise SystemExit(f'yomi.py に読みがない文：{miss[:10]}')
    old, clips = {}, {}
    m = re.search(r"var VOICE='([^']*)'", html); f = os.path.join(OUT, m.group(1))
    if os.path.isfile(f) and '--all' not in av:
        ix = json.load(open(f, encoding='utf-8')); pk = {n: open(os.path.join(OUT, p), 'rb').read() for n, p in ix['packs'].items()}
        old = {k: (pk[n][o:o + s], ms) for k, (n, o, s, ms) in ix['clips'].items()}
    redo = [w for w in av if not w.startswith('--')] if '--redo' in av else []
    todo = [(l, t) for _, l, t in D['lines'] if f'{l}:{t}' not in old or '--' + l in av or any(w in t or w in J.get(t, '') for w in redo)]
    keys = {f'{l}:{t}' for _, l, t in D['lines']}; print(f'文 {len(keys)}、作る {len(todo)}、いらなくなった録音 {len(set(old) - keys)}'); print('  ', [t for _, t in todo[:20]])
    if '--check' in av: return
    import oto
    koe = eigo = None; t0 = time.time(); warn = []
    for i, (l, t) in enumerate(todo):
        if l == 'ja':
            if koe is None: import koe
            y, bad = koe.say(t, J[t]); v = koe
        else:
            if eigo is None: import eigo
            y, bad = eigo.say(t); v = eigo
        if bad: warn.append((t, J.get(t, ''), bad))
        old[f'{l}:{t}'] = (oto.mp3(y, v.FS, v.KBPS), round(len(y) / v.FS * 1000))
        if i % 100 == 99: print(f'  {i + 1}/{len(todo)}  {time.time() - t0:.0f}秒', flush=True)
    for x in warn: print('気になる所：', *x)
    for f in glob.glob(OUT + '/*.mp3') + glob.glob(OUT + '/index-*.json'): os.remove(f)
    packs, tot = {}, 0
    for n in dict.fromkeys(x[0] for x in D['lines']):
        b = b''
        for g, l, t in D['lines']:
            if g == n: c, ms = old[f'{l}:{t}']; clips[f'{l}:{t}'] = [n, len(b), len(c), ms]; b += c
        packs[n] = f'{n}-{hashlib.sha1(b).hexdigest()[:8]}.mp3'; open(f'{OUT}/{packs[n]}', 'wb').write(b); tot += len(b); print(f'  {packs[n]}  {len(b) / 1048576:.1f}MB')
    body = '{"packs":' + json.dumps(packs) + ',\n"clips":{\n' + ',\n'.join(json.dumps(k, ensure_ascii=False) + ':' + json.dumps(v, separators=(',', ':')) for k, v in clips.items()) + '\n}}\n'
    name = f'index-{hashlib.sha1(body.encode()).hexdigest()[:8]}.json'; open(f'{OUT}/{name}', 'w', encoding='utf-8').write(body)
    html, n = re.subn(r"var VOICE='[^']*'", f"var VOICE='{name}'", html); assert n == 1; open(PAGE, 'w', encoding='utf-8').write(html)
    print(f'{name}  合計 {tot / 1048576:.1f}MB、{sum(v[3] for v in clips.values()) / 60000:.1f}分、{time.time() - t0:.0f}秒')
main()
