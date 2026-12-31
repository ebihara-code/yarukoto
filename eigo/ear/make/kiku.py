#!/usr/bin/env python3
"""はなす の聞き取りの出口（../head.bin）と ことばの読み（../ear.json）を作りなおす道具。くわしくは ../README.md

  python3 eigo/ear/make/kiku.py voices   # 練習用の声を合成して、特ちょうに直しておく（2コアで 約1時間）
  python3 eigo/ear/make/kiku.py train    # 出口を育てて、head.bin と ear.json を書きだす（約20分）
  python3 eigo/ear/make/kiku.py test     # 練習に使っていない声で、当たりやすさを調べる
  python3 eigo/ear/make/kiku.py lex      # ことばの読みだけ 書きなおす（会話に ことばを足したとき。出口は そのまま）

用意：pip install numpy scipy torch onnxruntime kaldi-native-fbank pyopenjtalk pyworld ／ node
作業の置き場所：環境変数 KIKU_DIR（はじめは ~/.cache/eigo-kiku）。モデルと声のもとは、はじめに GitHub から取ってくる（約150MB）。
動くかどうかだけ ためすときは KIKU_FEW=40 のようにすると、40分の1だけ作る（head.bin を書きかえるので、ためしたあとは git で もどす）。"""
import sys, os, re, json, random, time, pickle, itertools, subprocess, tarfile, zipfile, urllib.request
from fractions import Fraction
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); EAR = os.path.dirname(HERE); PAGE = os.path.join(os.path.dirname(EAR), 'index.html'); DIR = os.environ.get('KIKU_DIR') or os.path.expanduser('~/.cache/eigo-kiku')
sys.dont_write_bytecode = True; sys.path.insert(0, HERE); from yomi import KANA, JOIN, ALT, GAR, JN, JN_TEST
SHERPA = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/'; KWS = 'sherpa-onnx-kws-zipformer-zh-en-3M-2025-12-20'; PIPER = 'vits-piper-en_US-libritts_r-medium'
PH = 'AA AE AH AO AW AY B CH D DH EH ER EY F G HH IH IY JH K L M N NG OW OY P R S SH T TH UH UW V W Y Z ZH'.split(); PI = {p: i + 1 for i, p in enumerate(PH)}   # 0 は 音なし

def fetch(name, url):
    f = os.path.join(DIR, name)
    if not os.path.exists(f): os.makedirs(DIR, exist_ok=True); print('ダウンロード：', name, flush=True); urllib.request.urlretrieve(url, f + '.part'); os.replace(f + '.part', f)
    return f
def folder(name, url):
    d = os.path.join(DIR, name)
    if not os.path.exists(d):
        f = fetch(name + ('.zip' if '/zip/' in url else '.tar.bz2'), url)
        if f.endswith('.zip'): zipfile.ZipFile(f).extractall(DIR)
        else: tarfile.open(f).extractall(DIR, filter='data')
    return d

# ---------- 会話の答え ----------
def lines(): return json.loads(subprocess.check_output(['node', os.path.join(HERE, 'lines.js'), PAGE]))
def items(h):
    """聞き取りの型 → [(言わなくてもよいか, [ことばの列…])…]"""
    out = []
    for t in re.findall(r'\[[^\]]*\]|\S+', h.lower()): b = t[0] == '['; out.append((b, [a.replace('_', ' ').split() for a in (t[1:-1] if b else t).split('/')]))
    return out
def sample(it, rnd, full=None):
    p = .9 if full else .55; w = []
    for opt, alts in it:
        if not opt or rnd.random() <= p: w += alts[0] if rnd.random() < .6 else rnd.choice(alts)
    return w
_lex = {}
def lex(w):
    if not _lex:
        for l in open(os.path.join(folder(KWS, SHERPA + 'kws-models/' + KWS + '.tar.bz2'), 'en.phone'), encoding='utf-8'):
            p = l.split()
            if p: _lex.setdefault(p[0].lower(), p[1:])
    return _lex[w]
def pron(w): return ALT.get(w) or [[re.sub(r'\d', '', p) for p in lex(w)]]
def kana(ws, rnd):
    out, i = [], 0
    while i < len(ws):
        for n in (3, 2, 1):
            k = ' '.join(ws[i:i + n])
            if n > 1 and i + n <= len(ws) and k in JOIN and rnd.random() < .5: out.append(rnd.choice(JOIN[k])); i += n; break
            if n == 1: out.append(rnd.choice(KANA[ws[i]])); i += 1
    return ''.join(('、' if j and rnd.random() < .12 else '') + x for j, x in enumerate(out))

# ---------- 声を作る ----------
def pcm(y, sr, r):
    """r 倍に速く回して（声の高さも ひびきも r 倍）、16kHz にする"""
    from scipy.signal import resample_poly
    e = np.abs(y); k = np.where(e > e.max() * .03)[0]; y = y[max(0, k[0] - 700):k[-1] + 900]; f = Fraction(16000 / (sr * r)).limit_denominator(400); y = resample_poly(y, f.numerator, f.denominator); return (y / np.abs(y).max() * 16000).astype(np.int16)
class Piper:
    """英語の904人の声。英語の発音のほか、カタカナ読みも させる"""
    IPA = dict(AA='ɑː', AE='æ', AH='ʌ', AO='ɔː', AW='aʊ', AY='aɪ', B='b', CH='tʃ', D='d', DH='ð', EH='ɛ', ER='ɜː', EY='eɪ', F='f', G='ɡ', HH='h', IH='ɪ', IY='iː', JH='dʒ', K='k', L='l', M='m', N='n', NG='ŋ', OW='oʊ', OY='ɔɪ', P='p', R='ɹ', S='s', SH='ʃ', T='t', TH='θ', UH='ʊ', UW='uː', V='v', W='w', Y='j', Z='z', ZH='ʒ')
    KV = {'a': ['ɑ', 'ʌ', 'ɑː'], 'i': ['i', 'iː'], 'u': ['u', 'ʊ'], 'e': ['ɛ'], 'o': ['oʊ', 'ɔ', 'ɔː']}
    KC = dict(sh='ʃ', ch='tʃ', ts='ts', j='dʒ', r='ɾ', y='j', g='ɡ', ky='kj', gy='ɡj', ny='nj', hy='hj', by='bj', py='pj', my='mj', ry='ɾj', ty='tj', dy='dj', v='b')
    def __init__(s):
        import onnxruntime as ort; f = os.path.join(folder(PIPER, SHERPA + 'tts-models/' + PIPER + '.tar.bz2'), 'en_US-libritts_r-medium.onnx'); o = ort.SessionOptions(); o.intra_op_num_threads = 1; o.log_severity_level = 3
        s.m = ort.InferenceSession(f, o, providers=['CPUExecutionProvider']); j = json.load(open(f + '.json')); s.id, s.sr, s.n, s.f0 = j['phoneme_id_map'], j['audio']['sample_rate'], j['num_speakers'], {}
    def word(s, w):
        o = ''
        for p in lex(w):
            b = re.sub(r'\d', '', p); o += 'ˈ' * (p[-1] == '1') + (dict(AH='ə', ER='ɚ', IY='i').get(b, s.IPA[b]) if p[-1] == '0' else s.IPA[b])
        return o
    def kana(s, t, rnd):
        import pyopenjtalk; P = pyopenjtalk.g2p(re.sub('[？。！]', '', t)).split(' '); o = ''; i = 0
        while i < len(P):
            p = P[i]; nx = P[i + 1] if i + 1 < len(P) else ''
            if p in ('pau', 'sil'): o += ', '
            elif p == 'N': o += 'm' if nx[:1] in tuple('pbm') else 'ŋ' if nx[:1] in tuple('kg') else 'n'
            elif p in ('I', 'U'): o += '' if rnd.random() < .75 else s.KV[p.lower()][0]
            elif p in s.KV:
                long = nx == p; i += long; v = rnd.choice(s.KV[p])
                if p == 'u' and i + 1 >= len(P) and not long and rnd.random() < .45: v = 'ə' if rnd.random() < .4 else ''    # おわりの「ウ」は弱く
                o += v + 'ː' * (long and v not in ('', 'oʊ') and 'ː' not in v)
            elif p != 'cl': o += s.KC.get(p, p)
            i += 1
        return o
    def raw(s, ipa, sid, slow, a=.6, b=.75):
        ids = list(s.id['^'])
        for c in ipa + '.': ids += s.id['_'] + s.id[c] if c in s.id else []
        ids += s.id['_'] + s.id['$']; return s.m.run(None, {'input': np.array([ids]), 'input_lengths': np.array([len(ids)]), 'scales': np.array([a, slow, b], np.float32), 'sid': np.array([sid])})[0].squeeze().astype(np.float64)
    def say(s, ipa, rnd, sids):
        sid = rnd.choice(sids)
        if sid not in s.f0: import pyworld; f = pyworld.dio(s.raw('həlˈoʊ, haʊ ɑːɹ juː tədˈeɪ', sid, 1.), s.sr, f0_floor=60, f0_ceil=420)[0]; s.f0[sid] = float(np.median(f[f > 0])) if (f > 0).any() else 150.
        r = min(1.75, max(1., rnd.uniform(215, 350) / s.f0[sid])) if rnd.random() < .85 else rnd.uniform(1, 1.2)      # 声の高さを、子どもくらい（215〜350Hz）に近づける
        return pcm(s.raw(ipa, sid, rnd.uniform(.95, 1.5) * r, rnd.uniform(.4, .75), rnd.uniform(.5, .95)), s.sr, r), f'p{sid}'
    def answer(s, w, rnd, sids):
        k = rnd.choice('EEEKKKXX')      # E：英語の発音／K：カタカナ読み／X：ことばごとに まぜる
        return s.say(s.kana(kana(w, rnd), rnd) if k == 'K' else ' '.join(s.word(x) if k == 'E' or rnd.random() < .5 else s.kana(rnd.choice(KANA[x]), rnd) for x in w), rnd, sids)
class Hts:
    """日本語の合成音声（Open JTalk）。カタカナ読み"""
    def __init__(s):
        import pyopenjtalk; from pyopenjtalk.htsengine import HTSEngine; b = os.path.join(os.path.dirname(pyopenjtalk.__file__), 'htsvoice'); t = folder('htsvoice-tohoku-f01-master', 'https://codeload.github.com/icn-lab/htsvoice-tohoku-f01/zip/refs/heads/master')
        s.v = {'mei': (os.path.join(b, [f for f in os.listdir(b) if f.endswith('.htsvoice')][0]), (1., 1.28), (0, 4)), 'nitech': (fetch('nitech.htsvoice', 'https://raw.githubusercontent.com/jpreprocess/jbonsai/main/models/hts_voice_nitech_jp_atr503_m001-1.05/nitech_jp_atr503_m001.htsvoice'), (1.2, 1.5), (3, 9)),
               **{'t_' + k: (os.path.join(t, f'tohoku-f01-{k}.htsvoice'), (1., 1.25), (0, 4)) for k in ('neutral', 'happy', 'angry', 'sad')}}; s.o = pyopenjtalk; s.e = {k: HTSEngine(v[0].encode()) for k, v in s.v.items()}
    def say(s, t, rnd):
        k = rnd.choice(list(s.v)); _, a, b = s.v[k]; r = rnd.uniform(*a); e = s.e[k]; e.refresh(); e.set_speed(rnd.uniform(.72, 1.12) / r); e.add_half_tone(rnd.uniform(*b))
        return pcm(np.asarray(e.synthesize(s.o.make_label(s.o.run_frontend(t))), np.float64), e.get_sampling_frequency(), r), k
JPH = dict(a='AA', i='IY', u='UW', e='EH', o='OW', N='N', k='K', s='S', sh='SH', t='T', ts='T S', ch='CH', n='N', ny='N Y', h='HH', hy='HH Y', f='F', m='M', my='M Y', y='Y', r='R', ry='R Y', w='W', g='G', gy='G Y', z='Z', j='JH', d='D', dy='D Y', b='B', by='B Y', p='P', py='P Y', ky='K Y', v='V', ty='T Y')
def jphones(t):
    import pyopenjtalk; o, prev = [], ''
    for p in pyopenjtalk.g2p(t).split(' '):
        if p in JPH and not (p in 'aiueo' and p == prev): o += JPH[p].split(' ')
        prev = p
    return o

# ---------- 部屋の音をつけて、特ちょうに直す ----------
def norm(x):
    """index.html の Mic の norm と同じ大きさのそろえ方"""
    n = len(x) // 320; r = np.sort((x[:n * 320].reshape(n, 320) ** 2).mean(1))[::-1]; return np.clip(x * min(200, .1 / max(np.sqrt(r[int(n * .1)] or 1e-9), 1e-5)), -1, 1)
def noise(n, rnd, npr, pool):
    k = rnd.choice(['pink', 'brown', 'white', 'hum', 'talk', 'talk'])
    if k == 'talk':
        y = np.zeros(n)
        for _ in range(rnd.choice([1, 2, 4])): z = pool[rnd.randrange(len(pool))].astype(np.float64) / 32768; y += np.resize(np.concatenate([z, np.zeros(rnd.randrange(2000, 9000))]), n + 4000)[rnd.randrange(4000):][:n] * rnd.uniform(.4, 1)
    else:
        X = np.fft.rfft(npr.standard_normal(n + 400)); f = np.fft.rfftfreq(n + 400, 1 / 16000) + 20; y = np.fft.irfft(X * f ** -dict(pink=.5, brown=1., white=0., hum=1.4)[k])[:n]
        if k == 'hum': y = y / y.std() + sum(np.sin(2 * np.pi * 50 * h * np.arange(n) / 16000 + rnd.random() * 6) * rnd.random() for h in (1, 2, 3, 4, 6))
    return y / np.sqrt((y ** 2).mean() + 1e-12)
def room(x, rnd, npr, pool, lv):
    """lv 0：とても静か／1：ふつうの部屋／2：うるさい"""
    from scipy.signal import fftconvolve, lfilter; x = x.astype(np.float64) / 32768
    if lv and rnd.random() < .7: n = int(rnd.uniform(.12, .5) * 16000); h = npr.standard_normal(n) * np.exp(-6.9 * np.arange(n) / n); h[:48] = 0; h *= rnd.uniform(.15, .7) / np.sqrt((h ** 2).sum()); h[0] = 1; x = fftconvolve(x, h)[:len(x) + n // 3]
    x = lfilter([1, rnd.uniform(-.35, .35)], [1], x); x = np.concatenate([np.zeros(int(rnd.uniform(.06, .36) * 16000)), x, np.zeros(int(rnd.uniform(.12, .3) * 16000))]); a, b = [(28, 45), (14, 30), (4, 15)][lv]
    return norm(x + noise(len(x), rnd, npr, pool) * np.sqrt((x ** 2).mean()) * 10 ** (-rnd.uniform(a, b) / 20)) * 10 ** (rnd.uniform(-5, 3) / 20)
class Encoder:
    def __init__(s):
        import onnxruntime as ort; o = ort.SessionOptions(); o.intra_op_num_threads = 1; o.log_severity_level = 3; s.m = ort.InferenceSession(os.path.join(EAR, 'encoder.onnx'), o, providers=['CPUExecutionProvider']); s.i, s.o = s.m.get_inputs(), s.m.get_outputs()
        s.st = [(1 if 'int64' in i.type else 0, [d if isinstance(d, int) else 1 for d in i.shape]) for i in s.i[1:]]
    def __call__(s, x):
        import kaldi_native_fbank as knf; o = knf.FbankOptions(); o.frame_opts.dither = 0; o.frame_opts.snip_edges = False; o.mel_opts.num_bins = 80; o.mel_opts.low_freq = 20; o.mel_opts.high_freq = -400
        f = knf.OnlineFbank(o); f.accept_waveform(16000, np.concatenate([x, np.zeros(7200)]).astype(np.float32).tolist()); f.input_finished(); F = np.stack([f.get_frame(i) for i in range(f.num_frames_ready)]).astype(np.float32)
        st = {i.name: np.zeros(d, np.int64 if k else np.float32) for i, (k, d) in zip(s.i[1:], s.st)}; out = []
        for k in range(0, len(F), 32):
            c = np.full((45, 80), -15.9, np.float32); c[:len(F[k:k + 45])] = F[k:k + 45]; r = s.m.run(None, {s.i[0].name: c[None], **st}); out.append(r[0][0]); st = {i.name: v for i, v in zip(s.i[1:], r[1:])}
        return np.concatenate(out).astype(np.float16)

def part(a):
    """1つのコアで、声を作って特ちょうに直す"""
    i, n, test, seed = a; rnd = random.Random(seed + i); npr = np.random.default_rng(seed + i); P, H, E = Piper(), Hts(), Encoder(); L = lines(); M = [(s, items(h)) for s, h in L['model']]; D = []; t0 = time.time(); sids = range(860, P.n) if test else range(860)
    add = lambda xv, s, w=None, p=None: D.append(dict(x=xv[0], v=xv[1], s=s, w=w, p=p))
    C = json.load(open(os.path.join(EAR, '..', 'voice', 'index.json'), encoding='utf-8'))['clips']; lex('a'); T = [t for t, c in C.items() if c[0] in ('word', 'talk', 'sticker', 'num') and re.fullmatch(r"[A-Za-z' .?!-]+", t) and all(w in _lex for w in re.findall(r"[a-z']+", t.lower()))]
    jobs = [('a', m) for m in M for _ in range(1 if test else 16)] + ([('h', m) for m in M for _ in range(6)] + [('j', t) for t in JN for _ in range(8)] + [('e', t) for t in T for _ in range(2)] if not test else [('j', t) for t in JN_TEST for _ in range(2)]); random.Random(1).shuffle(jobs); jobs = jobs[::int(os.environ.get('KIKU_FEW', 1))]
    for k, (kind, m) in enumerate(jobs[i::n]):
        try:
            if kind == 'a': w = sample(m[1], rnd); add(P.answer(w, rnd, sids), m[0], w)
            elif kind == 'h': w = sample(m[1], rnd); add(H.say(kana(w, rnd) + '。', rnd), m[0], w)
            elif kind == 'j': add(H.say(m, rnd) if rnd.random() < .4 else P.say(P.kana(m, rnd), rnd, sids), m, p=jphones(m))
            else: w = re.findall(r"[a-z']+", m.lower()); add(P.say(' '.join(P.word(x) for x in w), rnd, sids), m, p=[re.sub(r'\d', '', q) for x in w for q in lex(x)])
        except Exception as e: print('×', kind, m if isinstance(m, str) else m[0], repr(e)[:80])
        if k % 500 == 0: print(i, k, '/', len(jobs[i::n]), round(time.time() - t0), '秒', flush=True)
    pool = [d['x'] for d in D]
    for d in D: d['e'] = E(room(d.pop('x'), rnd, npr, pool, rnd.choice([0, 1, 1, 2])))
    return D
def voices(test=False):
    import multiprocessing as mp; folder(PIPER, SHERPA + 'tts-models/' + PIPER + '.tar.bz2'); folder(KWS, SHERPA + 'kws-models/' + KWS + '.tar.bz2'); Hts(); n = os.cpu_count() or 1
    with mp.get_context('spawn').Pool(n) as p: D = [d for r in p.map(part, [(i, n, test, 900 if test else 100) for i in range(n)]) for d in r]
    pickle.dump(D, open(os.path.join(DIR, 'test.pkl' if test else 'train.pkl'), 'wb')); print('できた', len(D)); return D

# ---------- 出口を育てる ----------
H, K = 128, 5
def net():
    import torch.nn as nn, torch.nn.functional as F
    class Head(nn.Module):
        def __init__(s): super().__init__(); s.n = nn.LayerNorm(320); s.c1 = nn.Conv1d(320, H, K, padding=K // 2); s.o = nn.Linear(H, 40)
        def forward(s, x): x = F.dropout(s.n(x), .2, s.training); y = F.dropout(F.silu(s.c1(x.transpose(1, 2))).transpose(1, 2), .2, s.training); return F.log_softmax(s.o(y), -1)
    return Head()
_pc = {}
def prons(w, rnd, cap=8):
    k = ' '.join(w)
    if k not in _pc: _pc[k] = [[PI[p] for q in c for p in q] for c in itertools.islice(itertools.product(*[pron(x) for x in w]), 64)]
    a = _pc[k]; return a if len(a) <= cap else [a[0]] + rnd.sample(a[1:], cap - 1)
def train(ep=14, bs=32, lr=3e-3):
    """CTC（音の列をあてる）と、同じ しつもんの ほかの答えとの くらべっこ を、いっしょに教える"""
    import torch, torch.nn as nn, torch.nn.functional as F; D = pickle.load(open(os.path.join(DIR, 'train.pkl'), 'rb')); L = lines(); IT, by, riv = {}, {}, {}
    for s, h in L['model']: IT.setdefault(s, items(h)); by.setdefault(h, []).append(s); riv.setdefault(s, set())
    for _, hs in L['sets']:
        ss = {s for h in hs for s in by.get(h, [])}
        for s in ss: riv[s] |= ss - {s}
    allS = sorted(IT); riv = {s: sorted(v if len(v) >= 3 else v | set(random.Random(s).sample(allS, 12)) - {s}) for s, v in riv.items()}
    torch.manual_seed(1); m = net(); opt = torch.optim.AdamW(m.parameters(), lr=lr, weight_decay=.02); N = len(D); sch = torch.optim.lr_scheduler.OneCycleLR(opt, lr, total_steps=N // bs * ep + 2, pct_start=.15); rnd = random.Random(1); t0 = time.time(); print('練習', N)
    def ctc(lp, n, ys): l = -F.ctc_loss(lp[:n, None].expand(n, len(ys), 40), torch.tensor([a for y in ys for a in y]), torch.full((len(ys),), n), torch.tensor([len(y) for y in ys]), reduction='none'); return torch.nan_to_num(l, nan=-400., neginf=-400., posinf=-400.).clamp(min=-400.)
    for e in range(ep):
        o = list(range(N)); rnd.shuffle(o); o.sort(key=lambda i: len(D[i]['e']) // 12 + rnd.random() * 3); B = [o[i:i + bs] for i in range(0, N - bs + 1, bs)]; rnd.shuffle(B); m.train(); ok = cnt = 0; tot = 0.
        for ids in B:
            E = [torch.from_numpy(D[i]['e'].astype(np.float32)) for i in ids]; X = nn.utils.rnn.pad_sequence(E, batch_first=True); lp = m(X + torch.randn_like(X) * .12 * X.std()); loss = 0.
            for k, i in enumerate(ids):
                d, T = D[i], len(E[k])
                if d['w'] is None: loss = loss - ctc(lp[k], T, [[PI[p] for p in d['p']]])[0] / T * 4; continue
                C = [prons(d['w'], rnd)] + [prons(sample(IT[r], rnd, len(d['w']) > 2), rnd, 4) for r in rnd.sample(riv[d['s']], min(6, len(riv[d['s']])))]; C = [C[0]] + [c for c in C[1:] if c != C[0] and c[0]]; s = ctc(lp[k], T, [y for c in C for y in c]); z = torch.stack([torch.logsumexp(q, 0) for q in s.split([len(c) for c in C])]); loss = loss - z[0] / T * 4 - .5 * torch.log_softmax(z, 0)[0]; ok += int(z.argmax() == 0); cnt += 1
            opt.zero_grad(); (loss / len(ids)).backward(); nn.utils.clip_grad_norm_(m.parameters(), 2.); opt.step(); sch.step(); tot += float(loss.detach())
        print('まわり', e + 1, '/', ep, 'まちがいの大きさ %.3f 当たり %.1f%%' % (tot / N, 100 * ok / max(1, cnt)), round(time.time() - t0), '秒', flush=True)
    torch.save(m.state_dict(), os.path.join(DIR, 'head.pt')); s = m.state_dict()
    torch.cat([s['n.weight'], s['n.bias'], s['c1.weight'].permute(0, 2, 1).reshape(-1), s['c1.bias'], s['o.weight'].reshape(-1), s['o.bias']]).numpy().astype(np.float16).tofile(os.path.join(EAR, 'head.bin')); write_lex(L)
def write_lex(L=None):
    """ことばの読みを ear.json に書く"""
    L = L or lines(); W = sorted({w for _, hs in L['sets'] for h in hs for _, a in items(h) for q in a for w in q} | {'yes'}); miss = [w for w in W if w not in KANA]
    if miss: print('yomi.py の KANA に カタカナ読みが ない ことば（育てなおすときに いる）：', miss)
    gar = {g: [[PI[p] for p in jphones(g)]] for g in GAR}; gar = {g: v for g, v in gar.items() if len(v[0]) >= 3}
    json.dump(dict(h=H, k=K, ph=PH, st=[[k] + d for k, d in Encoder().st], lex={w: [[PI[p] for p in q] for q in pron(w)] for w in W}, gar=gar), open(os.path.join(EAR, 'ear.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':')); print('書きだした', len(W), '語と 日本語', len(gar), '語')
def test():
    import torch; f = os.path.join(DIR, 'test.pkl'); D = pickle.load(open(f, 'rb')) if os.path.exists(f) else voices(True); m = net(); m.load_state_dict(torch.load(os.path.join(DIR, 'head.pt'))); m.eval(); I, B = [], b''
    with torch.no_grad():
        for d in D: lp = m(torch.from_numpy(d['e'].astype(np.float32))[None])[0].numpy(); I.append(dict(o=len(B) // 4, T=len(lp), w=d['w'], s=d['s'], v=d['v'])); B += lp.astype(np.float32).tobytes()
    open(os.path.join(DIR, 'lp.bin'), 'wb').write(B); json.dump(I, open(os.path.join(DIR, 'lp.json'), 'w'), ensure_ascii=False); subprocess.run(['node', os.path.join(HERE, 'test.js'), PAGE, os.path.join(DIR, 'lp')] + sys.argv[2:3])
if __name__ == '__main__': {'voices': voices, 'train': train, 'test': test, 'lex': write_lex}[sys.argv[1]]()
