"""日本語の声：VOICEVOX の「No.7（読み聞かせ）」。算数検定アプリ（sansu8）の動画の声と同じ。
文（漢字まじり）は、息だけになる音（無声化）を調べるのに使い、読みとアクセントは yomi.py に書いたものを渡す（機械まかせだとまちがえるため）。
- 文：No.7 が決めた高さと長さを生かし、アクセントの表と合わない所だけ直す（fix）。
- 単語だけ（物の名前・数・ほめことば）：短すぎて高さが乱れることがあるので、アクセントの表から高さを決める（word）。
用意は README.md。出典「VOICEVOX:No.7」を必ず出す。"""
import io, os, re, wave
import numpy as np
import pyopenjtalk
import oto
VV = os.environ.get('KOE_VV', '/home/claude/vv')
PRAISE = {'正解！', 'すごい！', 'やったね！', 'ピンポーン！', 'じょうず！', 'よくできました！', '進化！'}   # 少し高く、明るく読む
STYLE = 31                    # No.7「読み聞かせ」（29 ノーマル、30 アナウンス）
FS, KBPS, SPEED = 24000, 56, 1.0
PAUSE = .40                   # 「、」の間（秒）。もとは 0.62秒ほど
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
    """単語だけのとき：低く始まって上がり、下がり目のあとは下がる。平板はほぼそのまま"""
    n = len(ms); lo, hi, end = np.log(212), np.log(288), np.log(172)
    for i, m in enumerate(ms):
        k = i + 1
        if n == 1: p = np.log(262)
        elif a and k > a: p = hi - ST * 3.6 if k == a + 1 and k < n else end + ST * max(0, 1.2 * (n - k))      # 下がり目のあと
        elif k == 1 and a != 1: p = lo
        else: p = hi - ST * .45 * max(0, k - 2)
        if m.pitch > 0: m.pitch = float(max(p, end))
def fix(ms, a):
    """文の中：No.7 が決めた高さのうち、アクセントの表と合わない所だけを直す"""
    n = len(ms); v = lambda i: ms[i].pitch > 0
    for m in ms:
        if m.pitch > np.log(325): m.pitch = float(np.log(325) + (m.pitch - np.log(325)) * .15)      # 裏返りそうな高さをおさえる
    if a != 1 and n >= 2 and v(0) and v(1) and ms[0].pitch > ms[1].pitch - 1.2 * ST: ms[0].pitch = ms[1].pitch - 2 * ST      # 出だしは低く
    if 0 < a < n and v(a - 1) and v(a):                                                  # 下がり目：次の拍のほうが高いときは入れかえる
        if ms[a].pitch > ms[a - 1].pitch - .5 * ST:
            top = max(ms[a].pitch, ms[a - 1].pitch); ms[a - 1].pitch = top - .3 * ST; ms[a].pitch = top - (1.8 if a + 1 < n else 3.5) * ST
        for i in range(a + 1, n):
            if v(i): ms[i].pitch = min(ms[i].pitch, ms[a - 1].pitch - 4.5 * ST)
    if a in (0, n) and n >= 3:                                                           # 平板：途中で急に下げない
        for i in range(2, n):
            if v(i) and v(i - 1): ms[i].pitch = max(ms[i].pitch, ms[i - 1].pitch - 1.3 * ST)
_v = None
def voice():
    global _v
    if _v is None:
        from voicevox_core.blocking import Onnxruntime, OpenJtalk, Synthesizer, VoiceModelFile
        d = pyopenjtalk.OPEN_JTALK_DICT_DIR
        _v = Synthesizer(Onnxruntime.load_once(filename=VV + '/ort/voicevox_onnxruntime-linux-x64-1.17.3/lib/libvoicevox_onnxruntime.so.1.17.3'), OpenJtalk(d.decode() if isinstance(d, bytes) else str(d)))
        with VoiceModelFile.open(VV + '/vvms/6.vvm') as m: _v.load_voice_model(m)
    return _v
def query(text, note):
    if len(text) == 2 and text[1] == '、': text = text[0] + '。'          # 1音ずつ（イ、ヌ、…）
    P = parse(note); ph = [x for x in P if x[0] == 'p']; flags = whisper(text, [m for x in ph for m in x[1]]); only = len(ph) == 1 and not any(x[0] == 's' and x[1] in '、？' for x in P)
    if text[-1] == '！': flags[0] = False                                # 名前を言うとき：はじめの音もはっきり声に出す
    q = voice().create_audio_query_from_kana(kana(P, flags), STYLE); q.speed_scale = SPEED; A = q.accent_phrases
    if [len(a.moras) for a in A] != [len(x[1]) for x in ph]: raise SystemExit(f'拍の数が合いません：{text} {note}')
    for i, (a, x) in enumerate(zip(A, ph)):
        ms, k = a.moras, x[2]
        if only and not text.endswith(('だよ！',)): word(ms, k)
        else: fix(ms, k)
        if text in PRAISE:
            for m in ms:
                if m.pitch > 0: m.pitch += 1.6 * ST
        if text.endswith('ね！'): ms[-1].pitch = ms[-2].pitch - 3 * ST      # 「やったね」の「ね」は下げきらない
        if i == len(A) - 1 and P[-1][1] == '？' and x[1][0] in ('ド', 'オ') and len(ms) == 2 and ms[0].pitch > 0 and ms[1].pitch > 0:
            if k == 1: ms[0].pitch = max(ms[0].pitch, ms[1].pitch + 2 * ST)       # 「どれ？」の「ど」を少しはっきり
            else: ms[1].pitch = max(ms[1].pitch, ms[0].pitch + 2.5 * ST)          # 「音？」の「と」は高い
        p = a.pause_mora
        if p is not None:
            if isinstance(p, dict): p['vowel_length'] = PAUSE
            else: p.vowel_length = PAUSE
    if only:                  # 単語だけ：短くなりすぎないように、1秒に約5拍まで。1拍の語は長めに
        for m in A[0].moras:
            if m.pitch > 0: m.vowel_length = max(m.vowel_length, .08)             # 「した」の「し」のように、つまりやすい音も聞こえるように
        n = len(A[0].moras); t = sum((m.consonant_length or 0) + m.vowel_length for m in A[0].moras); want = (.30 if text[-1] == '。' else .36) if n == 1 else .16 + n * .165
        for m in A[0].moras: m.vowel_length *= max(1, 1 + (want - t) / sum(m.vowel_length for m in A[0].moras))
    return q, ph
def say(text, note):
    """→ (音 24kHz, 気になる所のリスト)"""
    q, ph = query(text, note); w = wave.open(io.BytesIO(voice().synthesis(q, STYLE))); x = np.frombuffer(w.readframes(w.getnframes()), '<i2').astype(np.float64) / 32768
    e = oto.rms(x, 120); on = np.where(e > e.max() - 38)[0]; s, t = max(0, on[0] * 120 - int(.03 * FS)), min(len(x), (on[-1] + 1) * 120 + int(.06 * FS))
    return oto.level(oto.fade(x[s:t], FS, .010, .045), FS), []
