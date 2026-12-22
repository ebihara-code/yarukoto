"""英語の声：Kokoro-82M（Apache License 2.0）の af_heart。日本語の声は英語を読めないので、英語だけこちらを使う。
発音記号は eigo.json（Kokoro の書き方。A=エイ I=アイ O=オウ W=アウ Y=オイ、ˈ＝強い所）。用意は README.md。"""
import json, os
import numpy as np
import oto
DIR = os.environ.get('KOKORO_DIR', '/home/claude/tts/kokoro'); HERE = os.path.dirname(os.path.abspath(__file__))
FS, KBPS, SPEED = 24000, 56, .80
PH = json.load(open(HERE + '/eigo.json', encoding='utf-8'))
D, DE, TE = '/encoder/Cast_output_0', '/encoder/Transpose_output_0', '/encoder/text_encoder/Transpose_2_output_0'
_s = {}
def sess(n):
    if n not in _s:
        import onnxruntime as ort
        f = f'{DIR}/{n}.onnx'
        if not os.path.exists(f):      # 音の長さを知るために、モデルを2つに分けておく（はじめの1回だけ）
            import onnx
            onnx.utils.extract_model(DIR + '/kokoro-fp32.onnx', f, *((['input_ids', 'style', 'speed'], [D, DE, TE]) if n == 'prosody' else ([D, DE, TE, 'style'], ['waveform'])))
        o = ort.SessionOptions(); o.log_severity_level = 3; _s[n] = ort.InferenceSession(f, o, providers=['CPUExecutionProvider'])
    return _s[n]
def say(text):
    """→ (音 24kHz, [])"""
    if text not in PH: raise SystemExit(f'eigo.json に「{text}」の発音記号を足してください')
    ph = PH[text]; V = json.load(open(HERE + '/kokoro-vocab.json', encoding='utf-8')); ids = [V[c] for c in ph]; st = np.fromfile(DIR + '/af_heart.bin', dtype=np.float32).reshape(-1, 1, 256)[len(ids)]
    d, de, te = sess('prosody').run([D, DE, TE], {'input_ids': np.array([[0, *ids, 0]], dtype=np.int64), 'style': st, 'speed': np.array([SPEED], dtype=np.float32)})
    w = sess('voice').run(['waveform'], {D: d, DE: de, TE: te, 'style': st})[0].reshape(-1)
    # 切り出し：文の前後の無音は縮めずに合成し（縮めると雑音が出る）、できた音から声の所だけを取る
    t = np.concatenate([[0], np.cumsum(d.reshape(-1))]) * .025; e = oto.rms(w, 120); top = e.max(); k = len(e); a, b = t[1], t[len(ph)]
    j = int(a / .005)
    while j > 0 and e[j - 1] > top - 34 and a - j * .005 < .06: j -= 1
    while j < k - 1 and e[j] <= top - 34: j += 1
    q = min(k - 1, int(b / .005))
    while q > 0 and e[q] <= top - 40: q -= 1
    while q < k - 1 and e[q + 1] > top - 40 and q * .005 < b + .10: q += 1
    return oto.level(oto.fade(w[max(0, int((j * .005 - .02) * FS)):min(len(w), int((q * .005 + .065) * FS))], FS, .012, .05), FS), []
