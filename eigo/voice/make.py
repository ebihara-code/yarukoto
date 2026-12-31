#!/usr/bin/env python3
"""えいご あそびの声（voice/*.mp3 と voice/index.json）を作る。くわしくは README.md。

  python3 eigo/voice/make.py            … 足りない声だけ作って足す（使わなくなった声は外す）
  python3 eigo/voice/make.py --check    … 足りない文を書き出すだけ
  python3 eigo/voice/make.py --redo '文' … その文の声を作りなおす（いくつでも並べられる）

日本語：VOICEVOX Nemo の「男性3」（ソフトの中の名前は 男声3）。英語：Kokoro-82M の am_fenrir（男の人の声、Apache-2.0）。VOICEVOX は日本語専用で、英語はカタカナ読みになるため、英語だけ、男性3に近い別の声にしている。
いるもの：Python 3.10〜3.12、node、ffmpeg、pip の kokoro==0.9.4 misaki[en]==0.9.4 sherpa-onnx scipy、
  spaCy の en_core_web_sm（GitHub の explosion/spacy-models）。声のもとになるファイルは、はじめに動かすとき GitHub から KOE_DIR に入る。
  日本語の文を足す・作りなおすときだけ、VOICEVOX（japanese() を見る）と pip の pyopenjtalk もいる。"""
import hashlib, json, os, re, subprocess, sys, tarfile, urllib.request
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = os.path.join(HERE, '..', 'index.html')
DIR = os.environ.get('KOE_DIR', os.path.expanduser('~/.cache/eigo-koe'))
SR = 24000                      # Kokoro の周波数
TARGET = -17.0                  # 聞こえの大きさ（LUFS）。asobi の声・算数アプリの動画とそろえてある
PEAK = 10 ** (-1.5 / 20)        # いちばん大きい所
KBPS = 64                       # mp3 の細かさ
ORDER = ['common', 'ja', 'abc', 'word', 'num', 'math', 'talk', 'phrase', 'sticker', 'chat']
FILES = {
    'kokoro-v1_0.pth': 'https://github.com/remsky/Kokoro-FastAPI/releases/download/v0.1.4/kokoro-v1_0.pth',
    'config.json': 'https://github.com/remsky/Kokoro-FastAPI/releases/download/v0.1.4/config.json',
    'am_fenrir.pt': 'https://raw.githubusercontent.com/remsky/Kokoro-FastAPI/master/api/src/voices/v1_0/am_fenrir.pt',
}
ASR = 'sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8'
ASR_URL = f'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/{ASR}.tar.bz2'

# 声の作りかた（種類 → 前置きのことばと速さ。聞きとりの点検に通るまで、上から順にためす）
MAKE = {
    'word': [('Listen.', .72), ('Listen.', .77), ('The word is:', .72), ('Look.', .72), ('Repeat after me.', .74), ('Next word.', .74), ('Listen.', .67)],
    'letter': [('Listen.', .56), ('Look.', .56), ('The letter is:', .56), ('Repeat after me.', .56), ('Listen.', .62)],
    'seq': [('Listen.', .62), ('Listen.', .66), ('Look.', .62), ('Okay.', .64)],
    'spell': [('Listen.', .64), ('Listen.', .68), ('Look.', .64), ('Okay.', .66)],
    'sent': [('Listen.', .64), ('Listen.', .68), ('Look.', .64), ('Okay.', .66)],
    'line': [('Listen.', .74), ('Okay.', .74), ('Look.', .72), ('Listen.', .78), ('Yes.', .74), ('Listen.', .68)],
    'praise': [('Yes!', .82), ('Wow!', .82), ('Hooray!', .82), ('Listen!', .82)],
    'math': [('', .68), ('', .72), ('', .64), ('', .6)],
}
# この声は短い「イ」「エ」が低めで、six が sex、ten が tan に聞こえやすい。発音記号を右のほうへ WEIGHT だけ寄せて読ませる
NEAR = {'sˈɪks': 'sˈiks', 'ʧˈɪk': 'ʧˈik', 'pˈɛn': 'pˈɪn', 'tˈɛn': 'tˈɪn'}; WEIGHT = .4

# 日本語：文 → VOICEVOX のかな記法（「'」の前の音のあとで声が下がる。「/」はアクセントのまとまりの切れめ、「、」は間、「？」は語尾を上げる）
VVM, STYLE, JA_SPEED = 'n0.vvm', 10002, .86 # VOICEVOX Nemo の男性3（男声3）。子ども向けに少しゆっくり（1秒に6〜7音）
TUNE = {'エオ': (.08, -.17)}                # 高さの直し（アクセントのまとまり → 音ごとに足す数）。「絵を」の「を」が下がらないため
JA = {
    'はてなに入る文字は、どれ？': "ハテナニハ'イル/モ'ジワ、ド'レ？",
    '読んで、絵を選ぼう': "ヨ'ンデ、エ'オ/エラボ'オ",
}


# ---------- 音を整える ----------
def env(a, win=.005, sr=SR):
    n = int(sr * win); return np.sqrt(np.convolve(a * a, np.ones(n) / n, 'same') + 1e-12)

def tidy(a, sr=SR, pre=.012, post=.06):
    """前と後ろの無音をけずって、端をなめらかにする"""
    e = env(a, sr=sr); r = np.where(e > e.max() * 10 ** (-52 / 20))[0]
    b = a[max(0, r[0] - int(pre * sr)):min(len(a), r[-1] + int(post * sr))].copy()
    f, g = int(.005 * sr), int(.03 * sr); b[:f] *= np.linspace(0, 1, f); b[-g:] *= np.linspace(1, 0, g) ** .7
    return b

VOICED = 'ɑæɛəiɪɔoʊuʌAIOWYᵊnmŋlɹɚɜ'      # 声が出たまま終わる音（母音・鼻音・l・r）
def soft_end(a, sr=SR):
    """声が出たまま終わることばの、声のあとに残る息の音を、なめらかに消す（この英語の声は息の音が強めで、moon が moon's に聞こえることがある）"""
    from scipy.signal import butter, sosfiltfilt
    n = int(.01 * sr); k = len(a) // n; size = lambda x: np.sqrt((x[:k * n].reshape(k, n) ** 2).mean(1) + 1e-14)
    low, high = (size(sosfiltfilt(butter(4, f, t, fs=sr, output='sos'), a)) for f, t in ((900, 'lowpass'), (2500, 'highpass'))); e = size(a)
    i = (int(np.where((low > 1.5 * high) & (e > e.max() * 10 ** (-32 / 20)))[0][-1]) + 1) * n      # 低い音のほうが強い所＝声が出ている所の終わり
    b = a[:min(len(a), i + int(.06 * sr))].copy(); g = len(b) - max(0, i - int(.01 * sr)); b[-g:] *= np.cos(np.linspace(0, np.pi / 2, g)) ** 2
    return b

def loud(a, sr):
    """ITU-R BS.1770 の聞こえの大きさ（小さい所は数えない）。asobi/voice/make/oto.py と同じ計算"""
    from scipy.signal import lfilter
    K = np.tan(np.pi * 1681.974450955533 / sr); Q = .7071752369554196; H = 10 ** (3.999843853973347 / 20); B = H ** .4996667741545416; d = 1 + K / Q + K * K
    y = lfilter([(H + B * K / Q + K * K) / d, 2 * (K * K - H) / d, (H - B * K / Q + K * K) / d], [1, 2 * (K * K - 1) / d, (1 - K / Q + K * K) / d], a)
    K = np.tan(np.pi * 38.13547087602444 / sr); Q = .5003270373238773; d = 1 + K / Q + K * K
    y = lfilter([1, -2, 1], [1, 2 * (K * K - 1) / d, (1 - K / Q + K * K) / d], y); n = int(.05 * sr); k = max(1, len(y) // n)
    p = np.array([np.mean(y[i * n:(i + 1) * n] ** 2) for i in range(k)]) + 1e-12; return -.691 + 10 * np.log10(p[p > p.max() * .01].mean())

def finish(a, sr):
    """声の大きさをそろえて、とびだした所だけやわらかくおさえる"""
    a = np.asarray(a, dtype=np.float64); a = a * 10 ** ((TARGET - loud(a, sr)) / 20); x = np.abs(a)
    if x.max() <= PEAK: return a
    m = int(.004 * sr); top = np.lib.stride_tricks.sliding_window_view(np.pad(x, m, mode='edge'), 2 * m + 1).max(axis=1)
    w = np.hanning(2 * m + 1); w /= w.sum()
    return a * np.convolve(np.pad(np.minimum(1, PEAK / np.maximum(top, 1e-9)), m, mode='edge'), w, mode='valid')

def mp3(a, sr):
    pcm = (np.clip(a, -1, 1) * 32767).astype('<i2').tobytes()
    return subprocess.run(['ffmpeg', '-v', 'error', '-f', 's16le', '-ar', str(sr), '-ac', '1', '-i', '-', '-c:a', 'libmp3lame', '-b:a', f'{KBPS}k',
                           '-id3v2_version', '0', '-map_metadata', '-1', '-f', 'mp3', '-'], input=pcm, capture_output=True, check=True).stdout

def segment(a, sr):
    b = finish(a, sr); return mp3(b, sr), round(len(b) / sr * 1000)


# ---------- ファイル ----------
def read():
    """いまある声 → {文: (mp3, ミリ秒)}"""
    f = os.path.join(HERE, 'index.json')
    if not os.path.exists(f): return {}
    ix = json.load(open(f, encoding='utf-8')); buf = {n: open(os.path.join(HERE, p[0]), 'rb').read() for n, p in ix['packs'].items()}
    return {t: (buf[n][o:o + l], ms) for t, (n, o, l, ms) in ix['clips'].items()}

def write(segs, need):
    """声を組ごとに1つのファイルにつなげ、一覧と、index.html の VOICE_VER を書く"""
    packs, clips = {}, {}
    for t, (n, _) in sorted(need.items(), key=lambda x: (ORDER.index(x[1][0]), x[0])):
        m, ms = segs[t]; b = packs.setdefault(n, bytearray()); clips[t] = [n, len(b), len(m), ms]; b += m
    P = {n: [n + '.mp3', hashlib.sha256(b).hexdigest()[:8], len(b)] for n, b in packs.items()}
    row = lambda k, v: json.dumps(k, ensure_ascii=False) + ':' + json.dumps(v, separators=(',', ':'))
    body = '"packs":{\n' + ',\n'.join(row(k, v) for k, v in P.items()) + '},\n"clips":{\n' + ',\n'.join(row(k, v) for k, v in clips.items()) + '}}\n'
    ver = hashlib.sha256(body.encode()).hexdigest()[:8]
    for f in os.listdir(HERE):
        if f.endswith('.mp3') and f[:-4] not in packs: os.remove(os.path.join(HERE, f))
    for n, b in packs.items(): open(os.path.join(HERE, n + '.mp3'), 'wb').write(b)
    open(os.path.join(HERE, 'index.json'), 'w', encoding='utf-8').write('{"ver":"' + ver + '",' + body)
    s = open(PAGE, encoding='utf-8').read(); s, k = re.subn(r"(?m)^var VOICE_VER='[0-9a-f]{8}';", f"var VOICE_VER='{ver}';", s); assert k == 1, 'index.html に VOICE_VER がない'
    open(PAGE, 'w', encoding='utf-8').write(s)
    print('書きだした：', len(clips), '文、', round(sum(len(b) for b in packs.values()) / 1e6, 1), 'MB、版', ver)

def fetch(name, url):
    f = os.path.join(DIR, name)
    if not os.path.exists(f):
        os.makedirs(DIR, exist_ok=True); print('ダウンロード：', name, flush=True); urllib.request.urlretrieve(url, f + '.part'); os.replace(f + '.part', f)
    return f


# ---------- 英語の声 ----------
class English:
    def __init__(s):
        import torch, warnings; from kokoro import KModel; from misaki import en, espeak
        warnings.filterwarnings('ignore'); f = {k: fetch(k, u) for k, u in FILES.items()}; s.torch = torch
        s.m = KModel(repo_id='hexgrad/Kokoro-82M', config=f['config.json'], model=f['kokoro-v1_0.pth']).eval()
        s.v = torch.load(f['am_fenrir.pt'], weights_only=True); s.g = en.G2P(trf=False, british=False, fallback=espeak.EspeakFallback(british=False), unk='')
        s.name = {c: s.g(f'the letter {c}.')[0].split()[-1].rstrip('.') for c in 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'}   # A は「エイ」、文字の名前で読む
    def phon(s, t, kind):
        """文 → 発音記号"""
        if kind in ('letter', 'seq'): return ', '.join(s.name[c] for c in t.split(', ')) + '.'
        if kind == 'spell':
            a, b = t.split('. '); return ', '.join(s.name[c] for c in a.split(', ')) + '. ' + s.g(b)[0] + '.'
        p = s.g(t)[0]
        if 'ninet' in t: p = p.replace('nˈIndi', 'nˈInti').replace('nˌIndi', 'nˌInti')   # ninety の t をはっきり
        p = p.replace('kˈɪtn', 'kˈɪtᵊn')                                                  # kitten が kit and に聞こえないように
        return p if p[-1] in '.?!' else p + '.'
    def run(s, ph, speed, comma=(0, 0)):
        """発音記号 → 音と、各記号のはじまり（記号 i は c[i+1]）。comma：「,」とそのあとの空白を、少なくともこの長さにする（1＝25ミリ秒）。
        中身は KModel.forward_with_tokens（kokoro 0.9.4）と同じで、間（ま）をのばす所と、母音を寄せる所（NEAR）だけ足してある"""
        t, m = s.torch, s.m; ref = s.v[len(ph) - 1]; st = ref[:, 128:]; near = re.sub(r'[^\s.,?!]+', lambda w: NEAR.get(w[0], w[0]), ph)
        def codes(q):
            x = t.LongTensor([[0, *[m.vocab[c] for c in q], 0]]); n = t.LongTensor([x.shape[-1]]); mask = t.zeros(1, x.shape[-1], dtype=t.bool)
            return m.predictor.text_encoder(m.bert_encoder(m.bert(x, attention_mask=(~mask).int())).transpose(-1, -2), st, n, mask), m.text_encoder(x, n, mask)
        with t.no_grad():
            d, te = codes(ph)
            if near != ph: d2, te2 = codes(near); d, te = d + WEIGHT * (d2 - d), te + WEIGHT * (te2 - te)
            du = t.round(t.sigmoid(m.predictor.duration_proj(m.predictor.lstm(d)[0])).sum(axis=-1) / speed).clamp(min=1).long().squeeze()
            for i, c in enumerate(ph):
                if c == ',': du[i + 1] = max(int(du[i + 1]), comma[0])
                elif c == ' ' and i and ph[i - 1] == ',': du[i + 1] = max(int(du[i + 1]), comma[1])
            n = len(ph) + 2; k = t.repeat_interleave(t.arange(n), du); al = t.zeros((n, len(k))); al[k, t.arange(len(k))] = 1; al = al.unsqueeze(0)
            f0, e = m.predictor.F0Ntrain(d.transpose(-1, -2) @ al, st); a = m.decoder(te @ al, f0, e, ref[:, :128]).squeeze()
        return a.numpy().astype(np.float64), np.concatenate([[0], np.cumsum(du.numpy())]) * 600
    def between(s, pre, mid, post, speed, comma=(0, 0)):
        """pre・mid・post を1つの文として読み、mid だけを間（ま）で切り出す。1語だけで読ませると、頭に余計な音が入りやすいため"""
        a, c = s.run(' '.join(x for x in (pre, mid, post) if x), speed, comma)
        def quiet(i):
            b, e, w = int(c[i + 1]), int(c[min(i + 3, len(c) - 1)]), int(.03 * SR); return b + int(np.argmin(env(a, .03)[b:max(e, b + w)]))
        return tidy(a[quiet(len(pre) - 1):quiet(len(pre) + len(mid)) if post else len(a)])
    def say(s, t, kind, pre, speed):
        w = t.split(' '); num = lambda x: s.phon(x, 'word').rstrip('.')
        if kind != 'math': end = s.phon(t, kind); a = s.between(s.g(pre)[0], end, '', speed)
        elif w[1] == '…': end = num(w[0]); a = s.between('lˈɪsən.', end + ',', 'plˈʌs fˈIv.', speed, (6, 3))                      # three, plus five.
        elif w[0] == 'is': end = num(w[1]); a = s.between('lˈɪsən. ˈAt, plˈʌs θɹˈi,', 'ɪz ' + end + '.', '', speed, (6, 3))      # eight, plus three, is …
        else: end = num(w[1]); a = s.between('lˈɪsən. nˈIn,', num(w[0]) + ' ' + end + ',', 'ɪz tˈɛn.', speed, (6, 3))            # nine, plus …, is ten.
        return soft_end(a) if end.rstrip('.?!')[-1] in VOICED else a


# ---------- 聞きとりの点検（音声認識で、文のとおりに聞こえるか） ----------
ONE = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split()
TENS = {w: (i + 2) * 10 for i, w in enumerate('twenty thirty forty fifty sixty seventy eighty ninety'.split())}
SAME = dict(x.split(':') for x in "son:sun knows:nose noes:nose no's:nose bare:bear aunt:ant ate:8 to:2 too:2 for:4 fore:4 won:1 colour:color doughnut:donut hoarse:horse sea:c see:c bee:b be:b tea:t tee:t eye:i jem:gem okay:k kay:k jay:j are:r you:u why:y oh:o owe:o ex:x queue:q cue:q pee:p pea:p dee:d gee:g ell:l el:l em:m en:n ar:r ess:s vee:v zee:z aitch:h equals:is wail:whale ferrous:ferris paws:paw pause:paw plain:plane rein:rain reign:rain".split())

def canon(s):
    s = s.lower().replace('’', "'").replace('×', ' times ').replace('+', ' plus ').replace('=', ' is ').replace('…', ' ')
    w = re.sub(r"[^a-z0-9' ]", ' ', re.sub(r"o'?\s?clock", 'oclock', s)).split(); out = []; i = 0
    while i < len(w):
        x = w[i]
        if x in TENS:
            n = ONE.index(w[i + 1]) if i + 1 < len(w) and w[i + 1] in ONE else 0; i += 0 < n < 10; out.append(str(TENS[x] + (n if n < 10 else 0)))
        elif x in ('one', 'a') and i + 1 < len(w) and w[i + 1] == 'hundred': out.append('100'); i += 1
        else: out.append(str(ONE.index(x)) if x in ONE else SAME.get(x, x))
        i += 1
    return ''.join(out).replace("'", '')

class Ear:
    def __init__(s):
        import sherpa_onnx; d = os.path.join(DIR, ASR)
        if not os.path.exists(d + '/tokens.txt'): tarfile.open(fetch(ASR + '.tar.bz2', ASR_URL)).extractall(DIR, filter='data')
        s.r = sherpa_onnx.OfflineRecognizer.from_transducer(encoder=d + '/encoder.int8.onnx', decoder=d + '/decoder.int8.onnx', joiner=d + '/joiner.int8.onnx', tokens=d + '/tokens.txt', num_threads=2, model_type='nemo_transducer')
    def hear(s, a):
        from scipy.signal import resample_poly
        b = resample_poly(np.concatenate([np.zeros(9600), a, np.zeros(9600)]), 2, 3); q = s.r.create_stream(); q.accept_waveform(16000, b.astype(np.float32)); s.r.decode_stream(q); return q.result.text.strip()


# ---------- 日本語の声 ----------
def japanese(t):
    """VOICEVOX Nemo の男性3（男声3）。用意は sansu8 の video-src/koe.py の先頭にある3つと同じで、声のファイルは n0.vvm を使う（置き場所は環境変数 KOE_VV）"""
    import io, wave, pyopenjtalk; from voicevox_core.blocking import Onnxruntime, OpenJtalk, Synthesizer, VoiceModelFile
    vv = os.environ.get('KOE_VV', '/home/claude/vv'); d = pyopenjtalk.OPEN_JTALK_DICT_DIR
    syn = Synthesizer(Onnxruntime.load_once(filename=vv + '/ort/voicevox_onnxruntime-linux-x64-1.17.3/lib/libvoicevox_onnxruntime.so.1.17.3'), OpenJtalk(d.decode() if isinstance(d, bytes) else str(d)))
    with VoiceModelFile.open(vv + '/vvms/' + VVM) as m: syn.load_voice_model(m)
    q = syn.create_audio_query_from_kana(JA[t], STYLE); q.speed_scale = JA_SPEED
    for p in q.accent_phrases:
        for m, x in zip(p.moras, TUNE.get(''.join(m.text for m in p.moras), ())): m.pitch += x
        m = p.pause_mora                                        # 「、」の間を短めにする
        if isinstance(m, dict): m['vowel_length'] = min(m['vowel_length'], .3)
        elif m: m.vowel_length = min(m.vowel_length, .3)
    w = wave.open(io.BytesIO(syn.synthesis(q, STYLE))); return tidy(np.frombuffer(w.readframes(w.getnframes()), '<i2').astype(np.float64) / 32768, w.getframerate()), w.getframerate()


def main():
    need = json.loads(subprocess.check_output(['node', os.path.join(HERE, 'list.js'), PAGE])); segs = read(); redo = sys.argv[2:] if '--redo' in sys.argv else []
    todo = [t for t in need if t not in segs or t in redo]; print('読む文', len(need), ' 作る文', len(todo), ' 使わなくなった文', len([t for t in segs if t not in need]))
    if '--check' in sys.argv: print('\n'.join(todo)); return
    en = ear = None
    for t in todo:
        kind = need[t][1]
        if kind == 'ja': segs[t] = segment(*japanese(t)); print('○', t); continue
        en = en or English(); ear = ear or Ear(); first = None
        for pre, speed in MAKE[kind]:
            a = en.say(t, kind, pre, speed); h = ear.hear(a); ok = canon(h) == canon(t); first = first if first is not None else a
            if ok: break
        segs[t] = segment(a if ok else first, SR); print('○' if ok else '△ 聞いて確かめる', t, '→', h, flush=True)
    write(segs, need)

if __name__ == '__main__': main()
