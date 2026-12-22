"""日本語の声：Open JTalk ＋ 東北大学の声「HTS voice tohoku-f01」（happy）。算数検定アプリの動画の声（sansu8 の video-src/koe.py）と同じ声・同じ考え方。
文（漢字まじり）は品詞を調べるのに使い、読みとアクセントは yomi.py に書いたものを使う（機械まかせだと読みやアクセントをまちがえるため）。
算数検定アプリとのちがい：3歳ごろ向けに少しゆっくり（速さ 0.85、単語だけのときはもっとゆっくり）。物の名前とほめことばは、語尾のはね上がりをおさえてアクセントどおりに下げる。
高さを直すために、合成エンジン hts_engine API を小さな道具（htsay.c）から直接使う。用意は README.md。"""
import os, re, subprocess, tempfile
import numpy as np
import pyopenjtalk
from scipy.ndimage import gaussian_filter1d
from scipy.signal import resample_poly
import oto
HTSAY = os.environ.get('HTSAY', '/home/claude/koe/bin/htsay')
VOICE = os.environ.get('KOE_VOICE', '/home/claude/koe/htsvoice-tohoku-f01/tohoku-f01-happy.htsvoice')
FS, KBPS, SPEED = 32000, 64, .85
ST = np.log(2) / 12           # 半音
ROWS = {'ア': 'アカサタナハマヤラワガザダバパャァヮ', 'イ': 'イキシチニヒミリギジヂビピィ', 'ウ': 'ウクスツヌフムユルグズヅブプュゥヴ', 'エ': 'エケセテネヘメレゲゼデベペェ', 'オ': 'オコソトノホモヨロヲゴゾドボポョォ'}
MORA = re.compile(r'[^ャュョァィゥェォヮ’][ャュョァィゥェォヮ]?’?')
POS = {'ワ': ('助詞', '係助詞'), 'ノ': ('助詞', '連体化'), 'ニ': ('助詞', '格助詞'), 'オ': ('助詞', '格助詞'), 'ト': ('助詞', '並立助詞'), 'カラ': ('助詞', '格助詞'), 'ダケ': ('助詞', '副助詞'), 'カナ': ('助詞', '終助詞'), 'ダヨ': ('助動詞', '*'), 'ネ': ('助詞', '終助詞')}

def vowel(m):
    c = m.rstrip('’')[-1]; return next((v for v, s in ROWS.items() if c in s), None)
def kata(s): return ''.join(chr(ord(c) + 96) if 'ぁ' <= c <= 'ゖ' else c for c in s)
def long(k):                  # 同じ母音がつづくところは「ー」にする
    o = ''
    for c in kata(k): o += 'ー' if o and c in 'アイウエオ' and vowel(o[-1]) == c else c
    return o
def same(a, b, prev):         # 1拍どうしが同じ音か（ー と母音、ヲ と オ などは同じとみる）
    t = str.maketrans('ヂヅヲ', 'ジズオ'); a, b = a.rstrip('’').translate(t), b.rstrip('’').translate(t)
    if a == b: return True
    if 'ー' in (a, b):
        o = b if a == 'ー' else a; v = vowel(prev) if prev else None; return o == v or (o, v) in (('ウ', 'オ'), ('イ', 'エ'))
    return False
def parse(note):
    """読みとアクセント → [('p', 拍のリスト, 下がり目, 語の区切り) か ('s', 記号)]"""
    out = []
    for tok in re.findall(r'[、。？！]|[^、。？！]+', note):
        if tok in '、。？！': out.append(('s', tok)); continue
        for ph in tok.split('|'):
            ms, acc, cut = [], 0, []
            for w in filter(None, ph.split(' ')):
                cut.append(len(ms)); k = ''
                for i, part in enumerate(w.split('＼')):
                    if i: acc = len(ms) + len(MORA.findall(long(k)))
                    k += part
                ms += MORA.findall(long(k))
            out.append(('p', ms, acc, cut))
    return out
def labels(text, note):
    """合成エンジンへの指示。品詞は文から機械で調べ、読みとアクセントは書いたものに置きかえる（’ は、ささやき声になる拍のしるし）"""
    P = parse(note); want = [m for x in P if x[0] == 'p' for m in x[1]]; flat, words = [], []
    for n in pyopenjtalk.run_frontend(text):
        if n['mora_size'] and n['pos'] != '記号': flat += [(m, len(words)) for m in MORA.findall(n['pron'])]; words.append(dict(n))
    if len(flat) != len(want) or not all(same(a, b, want[i - 1] if i else None) for i, ((a, _), b) in enumerate(zip(flat, want))):
        flat, words = [], []  # 機械の読みがちがうとき（てんとう虫 など）：品詞は助詞かどうかだけ見る
        for x in P:
            if x[0] != 'p': continue
            for i, c in enumerate(x[3]):
                ms = x[1][c:(x[3] + [len(x[1])])[i + 1]]; k = ''.join(ms); a, b = POS.get(k, ('名詞', '一般')) if i else ('名詞', '一般')
                flat += [(m, len(words)) for m in ms]; words.append(dict(string=k, pos=a, pos_group1=b, pos_group2='*', pos_group3='*', ctype='*', cform='*', orig=k, read=k, pron=k, acc=0, mora_size=len(ms), chain_rule='*', chain_flag=-1))
    if text[-1] == '！' and flat: flat[0] = (flat[0][0].rstrip('’'), flat[0][1])     # 名前を言うとき：はじめの音もはっきり声に出す（きつね、した など）
    out, pos, first = [], 0, True
    for x in P:
        if x[0] == 's':
            s = '、' if x[1] == '。' else x[1]
            out.append(dict(string=x[1], pos='記号', pos_group1='一般', pos_group2='*', pos_group3='*', ctype='*', cform='*', orig=x[1], read=s, pron=s, acc=0, mora_size=0, chain_rule='*', chain_flag=0)); continue
        ms, acc, i = x[1], x[2], 0
        while i < len(ms):
            w, j = flat[pos + i][1], i
            while j < len(ms) and flat[pos + j][1] == w: j += 1
            pr = ''.join(ms[a].rstrip('’') + ('’' if flat[pos + a][0].endswith('’') else '') for a in range(i, j)); n = dict(words[w])
            n.update(pron=pr, read=pr.replace('’', ''), mora_size=j - i, acc=0 if i else acc, chain_flag=1 if i else -1 if first else 0); out.append(n); first = False; i = j
        pos += len(ms)
    phr, ends, n = [], {}, 0
    for x in P:
        if x[0] == 'p': phr.append(dict(start=n, n=len(x[1]), acc=x[2], s=''.join(x[1]))); n += len(x[1])
        else: ends[n - 1] = x[1]
    return pyopenjtalk.make_label(out), phr, ends, n
def run(lab, speed, edit=None, audio=True, durs=None):
    env = dict(os.environ)
    if durs is not None:      # 音ごとの長さを決めて合成する
        t, L = 0, []
        for l, x in zip(lab, durs): L.append(f'{round(t * 1e7)} {round((t + x) * 1e7)} {l}'); t += x
        lab = L; env['ALIGN'] = '1'
    with tempfile.TemporaryDirectory() as d:
        open(d + '/l', 'w').write('\n'.join(lab) + '\n'); a = [HTSAY, VOICE, d + '/l', d + '/m', d + '/r' if audio else '-', str(speed), '1', '1']
        if edit is not None: open(d + '/e', 'w').write('\n'.join('%.6f' % x for x in edit)); a.append(d + '/e')
        subprocess.run(a, check=True, capture_output=True, env=env); L = open(d + '/m').read().split('\n'); fp = int(L[0].split()[1]) / 48000
        return [int(x[2:]) * fp for x in L if x.startswith('d ')], np.array([float(x[2:]) for x in L if x.startswith('f ')]), fp, np.fromfile(d + '/r', dtype=np.float32) if audio else None
def timing(lab, dur):
    """拍ごとの (始まり, 母音の始まり, 終わり) 秒"""
    ph = [re.search(r'-(.+?)\+', l).group(1) for l in lab]; t, q, s0, mt = 0, 0, None, {}
    for p, d in zip(ph, dur):
        if p in ('sil', 'pau'): t += d; s0 = None; continue
        if s0 is None: s0 = t
        if p.lower() in 'aiueo' or p in ('N', 'cl'): mt[q] = (s0, t, t + d); q += 1; s0 = None
        t += d
    return mt, ph
def lower_tail(lf, t, mt, p):
    """名前・ほめことば：この声は最後の拍がはね上がるので、下がり目のあとはアクセントどおりに下げる（上がりすぎた所だけ）"""
    v = lf != 0; a, n, s = p['acc'], p['n'], p['start']
    if not a or a >= n: return 0
    c0, x1 = mt[s + a][0], mt[s + n - 1][2]; reg = (t >= mt[s + a - 1][0]) & (t < mt[s + a][2]) & v; k = np.where(v & (t >= c0 - .05))[0]
    if len(k) < 3: return 0
    r = np.clip((t - c0) / max(.12, x1 - c0), 0, 1); cap = (lf[reg].max() if reg.any() else np.log(430)) - ST * (3 + 7 * r ** .8)
    o = gaussian_filter1d(np.interp(np.arange(len(lf)), k, np.where(v & (t >= c0), np.maximum(0, lf - cap), 0.0)[k]), 4); o[t < c0 - .03] = 0
    return -o
def lower_mid(lf, t, mt, phr):
    """文の途中で、下がり目がほとんど出ていない所（「手を」など）を下げる"""
    v = lf != 0; ed = np.zeros(len(lf))
    for p in phr[:-1]:
        a, n, s = p['acc'], p['n'], p['start']
        if not a or a >= n: continue
        h = (t >= mt[s + a - 1][0]) & (t < mt[s + a - 1][2]) & v; x0, x1 = mt[s + a][0], mt[s + n - 1][2]; g = (t >= x0) & (t < x1) & v
        if not h.any() or not g.any() or lf[h].max() - lf[g].min() > 2.5 * ST: continue
        cap = lf[h].max() - ST * (2.5 + 2.5 * np.clip((t - x0) / max(.08, x1 - x0), 0, 1)); ed -= gaussian_filter1d(np.where(g, np.maximum(0, lf - cap), 0.0), 3)
    return ed
def judge(mt, phr, ends, lf, fp):
    """できた声の高さが、アクセントのとおりかを見る。問題があれば理由を返す（はじめの拍が無声になる語は見ない）"""
    f, bad, M = np.where(lf != 0, lf, np.nan), [], {}
    for q, (x0, xv, x1) in mt.items():
        g = f[int(x0 / fp):max(int(x1 / fp), int(x0 / fp) + 1)]; v = f[int(xv / fp):max(int(x1 / fp), int(xv / fp) + 1)]; g, v = g[~np.isnan(g)], v[~np.isnan(v)]
        M[q] = (np.median(v), g.max(), g.min()) if len(v) > 4 and len(g) else (np.nan,) * 3
    last = max(M); ask = ends.get(last) == '？'
    for p in phr:
        s, n, a = p['start'], p['n'], p['acc']; V = [M[s + i] for i in range(n)]; top = lambda xs: np.nanmax([x[1] for x in xs] + [-9])
        if a and a < n:
            lo = np.nanmin([(x[0] if ask and s + a + i == last else x[2]) for i, x in enumerate(V[a:])] + [99]); hi = top(V[max(0, a - 2):a + 1])
            if lo < 99 and hi > -9 and hi - lo < 2.4 * ST: bad.append('下がり目が弱い ' + p['s'])
        if a == 0 and n >= 3:
            v = [x[0] for x in V[1:-1] if not np.isnan(x[0])]
            if len(v) > 1 and max(v) - v[-1] > 4 * ST: bad.append('平板なのに下がる ' + p['s'])
        if a != 1 and n >= 3 and not np.isnan(V[0][0]) and top(V[1:3]) > -9 and top(V[1:3]) - V[0][2] < 1.5 * ST: bad.append('出だしが上がらない ' + p['s'])
    if ask and not np.isnan(M[last][1]) and M[last][1] - M[last][2] < 2.5 * ST: bad.append('語尾が上がらない')
    return bad
def say(text, note):
    """→ (音 32kHz, 気になる所のリスト)"""
    if len(text) == 2 and text[1] == '、': text = text[0] + '。'          # 1音ずつ（イ、ヌ、…）
    lab, phr, ends, n = labels(text, note); speed, durs = SPEED, None; dur, lf, fp, _ = run(lab, speed, audio=False); mt, ph = timing(lab, dur)
    if len(mt) != n: raise SystemExit(f'拍の数が合いません：{text} {note} {ph}')
    if n == 1: v = .30 if text[-1] == '。' else .36; durs = [.10 if p in ('sil', 'pau') else v if p.lower() in 'aiueo' or p == 'N' else min(max(d, .04), .11) for p, d in zip(ph, dur)]
    else:                     # 速すぎる文だけ、ゆっくりにする
        word = len(phr) == 1 and '、' not in ends.values() and '？' not in ends.values(); t = sum(m[2] - m[0] for m in mt.values()); want = max(.34, .20 + n * .135) if word else n / 5.8
        if t < want: speed = max(.45, speed * t / want)
    dur, lf, fp, _ = run(lab, speed, audio=False, durs=durs); mt, _ = timing(lab, dur); t = (np.arange(len(lf)) + .5) * fp
    if n == 1:                # 1拍だけ：数えるときは平らに、語（目・手 など）は高く始まって下がる
        r = np.clip((t - mt[0][0]) / (mt[0][2] - mt[0][0]), 0, 1); T = np.log(350) - .04 * r if text[-1] == '。' else np.log(400) + .05 * np.sin(np.pi * np.clip(r / .5, 0, 1)) - .50 * np.clip((r - .35) / .65, 0, 1) ** 1.3
        ed = np.where(lf != 0, T - lf, 0.0)
    else: ed = lower_mid(lf, t, mt, phr) + (lower_tail(lf, t, mt, phr[-1]) if text[-1] in '！。' and not text.endswith(('だよ！', 'ね！')) else 0)
    dur, lf, fp, w = run(lab, speed, ed, durs=durs)
    end = (np.where(lf != 0)[0][-1] + 1) * fp
    if n > 1: end = max(end, mt[n - 1][2])                               # 終わりの拍が無声なら、その音まで入れる
    s, e = max(0, int((mt[0][0] - .03) * 48000)), min(len(w), int((end + .06) * 48000))
    return oto.level(resample_poly(oto.fade(w[s:e], 48000, .010, .045), 2, 3), FS), judge(mt, phr, ends, lf, fp) if n > 1 else []
