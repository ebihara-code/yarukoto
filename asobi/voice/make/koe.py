"""日本語の声：VOICEVOX Nemo の「男声3」（公式ページの表記は「男性3」）。落ち着いた高さの男の人の声。
文（漢字まじり）は、息だけになる音（無声化）を調べるのに使い、読みとアクセントは yomi.py に書いたものを渡す（機械まかせだとまちがえるため）。
- 文：この声が決めた高さを生かし、アクセントの表と合わない所だけ直す（fix）。速さは3歳ごろ向けにゆっくりにする（slow）。
- 単語だけ（物の名前・数・ほめことば）：短すぎて高低が逆になることがあるので、アクセントの表から高さを決める（word）。
- 「！」で終わる文と「〜と、」：この声は、終わりの音がすぐ息だけになるので、後ろに「です」をつけて読ませ、その手前で切る（tail）。
- 1音だけ（イ、ヌ、「き！」）：それだけを読ませると息っぽくなる音があるので、「〜です」と読ませて、はじめの1音を切り出す（single）。
用意は README.md。出典「VOICEVOX Nemo」を必ず出す。"""
import copy, io, os, re, wave
import numpy as np
import pyopenjtalk
from scipy.ndimage import gaussian_filter1d
import oto
VV = os.environ.get('KOE_VV', '/home/claude/vv')
PRAISE = {'正解！', 'すごい！', 'やったね！', 'ピンポーン！', 'じょうず！', 'よくできました！', '進化！'}   # 少し高く、明るく読む
STYLE, MODEL = 10002, 'n0.vvm'      # VOICEVOX Nemo の男声3（10001 男声1、10000 男声2）。声のデータは n0.vvm
FS, KBPS = 24000, 56
SLOW = 1.15, 1.55             # 子音と母音を何倍にのばすか（もとは1秒に約7.6拍。これで約5.4拍）
FAST = 5.8                    # 長い文は早口になるので、1秒にこの拍数までにおさえる
PAUSE = .36                   # 「、」の間（秒）
LOW, HIGH, END, TOP = 130, 178, 115, 205     # 単語だけのときの高さ（Hz）：出だし、いちばん高い所、終わり。TOP はこれより上をおさえる高さ
ONE = 150                     # 1音だけのときの高さ（Hz）
FLOOR = 90                    # これより低いと声がかすれる（Hz）
ST = np.log(2) / 12           # 半音
ROWS = {'ア': 'アカサタナハマヤラワガザダバパャァヮ', 'イ': 'イキシチニヒミリギジヂビピィ', 'ウ': 'ウクスツヌフムユルグズヅブプュゥヴ', 'エ': 'エケセテネヘメレゲゼデベペェ', 'オ': 'オコソトノホモヨロヲゴゾドボポョォ'}
MORA = re.compile(r'[^ャュョァィゥェォヮ’][ャュョァィゥェォヮ]?’?')

def vowel(m):
    c = m.rstrip('’')[-1]; return next((v for v, s in ROWS.items() if c in s), None)
def kata(s): return ''.join(chr(ord(c) + 96) if 'ぁ' <= c <= 'ゖ' else c for c in s)
def parse(note):
    """読みとアクセント → [('p', 拍のリスト, 下がり目（0は平板）) か ('s', 記号)]"""
    out = []
    for tok in re.findall(r'[、。？！]|[^、。？！]+', note):
        if tok in '、。？！': out.append(('s', tok)); continue
        for ph in tok.split('|'):
            k = kata(ph.replace(' ', '')); out.append(('p', MORA.findall(k.replace('＼', '')), len(MORA.findall(k.split('＼')[0])) if '＼' in k else 0))
    return out
def whisper(text, want):
    """息だけになる拍（きつね の「き」など）を機械で調べる。読みがちがうとき（てんとう虫 など）は、なしにする"""
    got = [m for n in pyopenjtalk.run_frontend(text) if n['mora_size'] and n['pos'] != '記号' for m in MORA.findall(n['pron'])]
    t = str.maketrans('ヂヅヲ', 'ジズオ'); snd = lambda ms: [vowel(ms[i - 1]) if m == 'ー' and i else m for i, m in enumerate(x.rstrip('’').translate(t) for x in ms)]
    return [m.endswith('’') for m in got] if snd(got) == snd(want) else [False] * len(want)
def kana(P, flags):
    """VOICEVOX のかな記法（イヌ'ワ、ド'レ？）。「'」の前で下がる、「_」は息だけの音"""
    o, sep, prev, i = '', '', None, 0
    for x in P:
        if x[0] == 's': sep = '、' if x[1] in '、。' else sep; end = x[1]; continue
        o += (sep or '/') if o else ''; sep = ''
        for j, m in enumerate(x[1]):
            m = vowel(prev) if m == 'ー' else m.translate(str.maketrans('ヲヂヅ', 'オジズ')); o += ('_' if flags[i] else '') + m + ("'" if j + 1 == (x[2] or len(x[1])) else ''); prev = m; i += 1
    return o + ('？' if end == '？' else '')
def word(ms, a):
    """単語だけのとき：低く始まって上がり、下がり目のあとは下がる。平板は上がったまま"""
    n = len(ms); lo, hi, end = np.log(LOW), np.log(HIGH), np.log(END)
    for i, m in enumerate(ms):
        k = i + 1
        if not a or a == n: p = lo if k == 1 else hi - ST * (1.5 if k == 2 else .6)                          # 平板（と、最後の拍で下がる語）
        elif k <= a: p = hi if a == 1 else lo + (hi - lo) * min(1, .62 + .38 * (k - 2) / max(1, a - 2)) if k > 1 and a > 2 else hi if k > 1 else lo
        elif k == n: p = end + ST * (2.2 if n == a + 1 else 0)                                                 # 終わりの拍
        else: p = hi - ST * (2.4 + 3.2 * (k - a - 1) / max(1, n - a - 1))                                      # 下がり目のあと
        if m.pitch > 0: m.pitch = float(p)
def fix(ms, a):
    """文の中：この声が決めた高さのうち、アクセントの表と合わない所だけを直す"""
    n = len(ms); v = lambda i: ms[i].pitch > 0; top = np.log(TOP)
    for m in ms:
        if m.pitch > top: m.pitch = float(top + (m.pitch - top) * .25)
    if a != 1 and n >= 2 and v(0) and v(1) and ms[0].pitch > ms[1].pitch - 1.0 * ST: ms[0].pitch = ms[1].pitch - 2 * ST      # 出だしは低く
    if 0 < a < n and v(a - 1) and v(a):
        d = ms[a].pitch - ms[a - 1].pitch
        if a + 1 == n:                                                                   # すぐ終わる句（どれ・次は）：下がり目をはっきり
            if d > -2.5 * ST: c = (ms[a].pitch + ms[a - 1].pitch) / 2; ms[a - 1].pitch, ms[a].pitch = c + 1.3 * ST, c - 1.5 * ST
        else:
            if d > .6 * ST: ms[a - 1].pitch += (d - .3 * ST) * .6; ms[a].pitch -= (d - .3 * ST) * .4      # 山が次の拍にずれすぎないように
            peak = max(ms[a - 1].pitch, ms[a].pitch)
            for i in range(a + 1, n):
                if v(i): ms[i].pitch = min(ms[i].pitch, peak - (3.2 + .8 * min(2, i - a - 1)) * ST)
    if a in (0, n) and n >= 3:                                                           # 平板：途中で急に下げない
        for i in range(2, n):
            if v(i) and v(i - 1): ms[i].pitch = max(ms[i].pitch, ms[i - 1].pitch - 1.2 * ST)
def slow(q):
    """ゆっくりにする。母音を長めにのばし、子音はあまりのばさない（間のびして聞こえないように）"""
    M = [m for a in q.accent_phrases for m in a.moras]
    for m in M: m.consonant_length = m.consonant_length * SLOW[0] if m.consonant_length else m.consonant_length; m.vowel_length *= SLOW[1]
    c, v = sum(m.consonant_length or 0 for m in M), sum(m.vowel_length for m in M); k = max(1, (len(M) / FAST - c) / v)
    for m in M: m.vowel_length *= k
_v = None
def voice():
    global _v
    if _v is None:
        from voicevox_core.blocking import Onnxruntime, OpenJtalk, Synthesizer, VoiceModelFile
        d = pyopenjtalk.OPEN_JTALK_DICT_DIR
        _v = Synthesizer(Onnxruntime.load_once(filename=VV + '/ort/voicevox_onnxruntime-linux-x64-1.17.3/lib/libvoicevox_onnxruntime.so.1.17.3'), OpenJtalk(d.decode() if isinstance(d, bytes) else str(d)), cpu_num_threads=int(os.environ.get('KOE_THREADS', 0)))
        with VoiceModelFile.open(f'{VV}/vvms/{MODEL}') as m: _v.load_voice_model(m)
    return _v
def query(text, note):
    P = parse(note); ph = [x for x in P if x[0] == 'p']; flags = whisper(text, [m for x in ph for m in x[1]]); only = len(ph) == 1 and not any(x[0] == 's' and x[1] in '、？' for x in P)
    if text[-1] == '！': flags[0] = False                                # 名前を言うとき：はじめの音もはっきり声に出す
    q = voice().create_audio_query_from_kana(kana(P, flags), STYLE); slow(q); A = q.accent_phrases
    if [len(a.moras) for a in A] != [len(x[1]) for x in ph]: raise SystemExit(f'拍の数が合いません：{text} {note}')
    for i, (a, x) in enumerate(zip(A, ph)):
        ms, k = a.moras, x[2]
        if only and not text.endswith(('だよ！',)): word(ms, k)
        else: fix(ms, k)
        if text in PRAISE:
            for m in ms:
                if m.pitch > 0: m.pitch += .8 * ST
        for m in ms:
            if m.pitch > 0: m.pitch = max(m.pitch, float(np.log(FLOOR)))
        if text.endswith('ね！'): ms[-1].pitch = ms[-2].pitch - 3 * ST      # 「やったね」の「ね」は下げきらない
        if i == len(A) - 1 and P[-1][1] == '？' and x[1][0] in ('ド', 'オ') and len(ms) == 2 and ms[0].pitch > 0 and ms[1].pitch > 0:
            if k == 1: ms[1].pitch = min(ms[1].pitch, ms[0].pitch - 3.5 * ST)     # 「どれ？」：「れ」を低くしてから上げる（語尾が高くなりすぎない）
            else: ms[1].pitch = max(ms[1].pitch, ms[0].pitch + 2 * ST)            # 「音？」の「と」は高い
        p = a.pause_mora
        if p is not None:
            if isinstance(p, dict): p['vowel_length'] = PAUSE
            else: p.vowel_length = PAUSE
    if only:                  # 単語だけ：短くなりすぎないように、1秒に約5拍まで
        for m in A[0].moras:
            if m.pitch > 0: m.vowel_length = max(m.vowel_length, .08)             # 「した」の「し」のように、つまりやすい音も聞こえるように
        n = len(A[0].moras); t = sum((m.consonant_length or 0) + m.vowel_length for m in A[0].moras); want = .14 + n * .165
        for m in A[0].moras: m.vowel_length *= max(1, 1 + (want - t) / sum(m.vowel_length for m in A[0].moras))
    return q, ph
def wav(q):
    w = wave.open(io.BytesIO(voice().synthesis(q, STYLE))); return np.frombuffer(w.readframes(w.getnframes()), '<i2').astype(np.float64) / 32768
def moras(q):
    """→ [(拍, 母音の始まり, 終わり, 句の最後の拍か)]（秒）"""
    t, o = q.pre_phoneme_length, []
    for a in q.accent_phrases:
        p = a.pause_mora
        for m in a.moras: b = t + (m.consonant_length or 0); t = b + m.vowel_length; o.append((m, b, t, m is a.moras[-1] and (p is not None or a is q.accent_phrases[-1])))
        if p is not None: t += p['vowel_length'] if isinstance(p, dict) else p.vowel_length
    return o
def ring(q, x, skip=0):
    """拍ごとに、母音が鳴っている割合（0〜1）。句の最後の拍は自然に消えていくので、前半だけ調べる"""
    e = oto.rms(x, 120); ok = e > np.percentile(e, 92) - 20; M = moras(q)[skip:]
    return [1. if m.vowel not in ('a', 'i', 'u', 'e', 'o', 'N') else float(ok[int(b * 200):max(int(b * 200) + 2, int((b + (c - b) * (.5 if last else 1)) * 200))].mean()) for m, b, c, last in M]
def lift(q, x):
    """この声は、ことばの終わりの音が小さい（ヒマワリの「リ」など）。句の最後の拍が聞こえるように、12dB までなめらかに持ち上げる。息だけになった所は持ち上げない"""
    e = oto.rms(x, 120); s = gaussian_filter1d(e, 4); top = np.percentile(e, 92); g = np.zeros(len(e)); v = np.clip((np.repeat(oto.cyc(x, FS, ONE)[0], 2) - .55) / .25, 0, 1); v = np.pad(v, (0, max(0, len(e) - len(v))))[:len(e)]
    for m, b, c, last in moras(q):
        if last and m.vowel in ('a', 'i', 'u', 'e', 'o', 'N'): i, j = int(b * 200), min(len(e), int((c + .02) * 200)); g[i:j] = np.clip(top - 8 - 5 * np.linspace(0, 1, max(1, j - i)) - s[i:j], 0, 12) * v[i:j]
    return x * 10 ** (np.interp(np.arange(len(x)), np.arange(len(g)) * 120 + 60, gaussian_filter1d(g, 5)) / 20)
def lead(q, cl):
    """前に「アッ」をつける（あとで切りすてる）。無音のあとより、つまった音のあとのほうが、母音の出だしがはっきりする"""
    a = voice().create_audio_query_from_kana("ア'ッ", STYLE).accent_phrases[0]; a.moras[0].vowel_length, a.moras[0].pitch, a.moras[1].vowel_length = .12, float(np.log(ONE * .83)), cl; q.accent_phrases = [a] + list(q.accent_phrases); return q
def tail(q):
    """後ろに「です」をつける（あとで切りすてる）。この声は、終わりの音がすぐ息だけになって聞こえにくいので、まだ続くつもりで読ませる。高さは少しずつ下げて、言い終わりらしくする"""
    a, p = voice().create_audio_query_from_kana("デ'ス", STYLE).accent_phrases[0], next((m.pitch for m, *_ in reversed(moras(q)) if m.pitch > 0), np.log(END))
    for m in a.moras: m.pitch = float(max(p - 3 * ST, np.log(FLOOR)))
    q.accent_phrases = list(q.accent_phrases) + [a]; return q
TRY = (0, 1, 0), (0, .8, 0), (0, 1, 1.5), (0, .8, 1.5), (0, 1, 3), (0, .8, -1.5), (0, .6, 0), (0, .8, 3), (0, 1.2, 2), (.06, 1, 0), (.06, .8, 0), (.06, .8, 3), (.10, 1, 0), (0, 1, 5)      # 前の「ッ」の長さ、母音の長さ（倍）、高さ（半音）
def revive(q, x, r):
    """拍がまれに消える（出だしの「う」など）。その拍の長さや高さを少しだけ変えて、鳴るものをえらぶ → (q, 音, 鳴り方, 前につけた拍の数)"""
    i, best = int(np.argmin(r)), (min(r), q, x, r, 0)
    for cl, k, d in TRY:
        z = copy.deepcopy(q); z.pre_phoneme_length = .4; m = moras(z)[i][0]; m.vowel_length *= k; m.pitch += d * ST; n = 2 if cl else 0
        if n: z = lead(z, cl)
        y = wav(z); s = ring(z, y, n)[:len(r)]
        if min(s) > best[0]: best = min(s), z, y, s, n
        if best[0] >= .75: break
    return best[1:]
def firm(x): o, e = oto.cyc(x, FS, ONE); return float(o[e > e.max() - 14].mean())
def single(m, sec):
    """1音だけ（sec 秒）。「〜です」と読ませて、はじめの1音を切り出す。高さを半音ずつ変えた3とおりから、声がいちばんはっきりしたものをえらぶ"""
    best = 0, None
    for d in (0, 1, -1):
        q = voice().create_audio_query_from_kana(m.translate(str.maketrans('ヲヂヅ', 'オジズ')) + "'デス", STYLE); q.pre_phoneme_length = .4
        for i, (a, *_) in enumerate(moras(q)): a.pitch = float(np.log(ONE * (.82 if i else 1)) + d * ST)
        a = moras(q)[0][0]; c = a.consonant_length
        if c: a.consonant_length = c = c * SLOW[0]
        a.vowel_length = max(.2, sec - (c or .02)); _, b, e, _ = moras(q)[0]; x = wav(q)[int((b - (c or 0) - .06) * FS):int((e + .015) * FS)]; f = firm(x)
        if f > best[0] + .02: best = f, x
    return best[1]
def say(text, note):
    """→ (音 24kHz, 気になる所のリスト)"""
    ph = [x for x in parse(note) if x[0] == 'p']; bad = []; out = .045
    if len(ph) == 1 and len(ph[0][1]) == 1: x, out = single(ph[0][1][0], .34 if text[-1] == '、' else .36), .07      # これより長いと、途中で声がかすれる音がある（に）
    else:
        q, ph = query(text, note); t = 2 if text[-1] in '！、' else 0; q = tail(q) if t else q; x = wav(q); r = ring(q, x); r = r[:len(r) - t]; n = 0
        if min(r) < .6: w = min(r); q, x, r, n = revive(q, x, r); bad = [f'消えかけた拍を直した（鳴っている割合 {w:.2f} → {min(r):.2f}）'] if min(r) >= .6 else [f'消えかけている拍がある（{min(r):.2f}）']
        M = moras(q); x = lift(q, x)[int((M[n - 1][2] - .03) * FS) if n else 0:int((M[-t - 1][2] + .02) * FS) if t else None]; out = .10 if t else out
    e = oto.rms(x, 120); on = np.where(e > e.max() - 38)[0]; s, t = max(0, on[0] * 120 - int(.03 * FS)), min(len(x), (on[-1] + 1) * 120 + int(.06 * FS))
    return oto.level(oto.fade(x[s:t], FS, .010, out), FS), bad
