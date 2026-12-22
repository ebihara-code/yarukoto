"""音の仕上げ：聞こえる大きさをそろえる、mp3 にする。"""
import subprocess
from math import tan, pi
import numpy as np
from scipy.ndimage import maximum_filter1d, uniform_filter1d
from scipy.signal import lfilter
TARGET, PEAK = -17.0, .89      # 大きさ（LUFS）と、音の山の上限

def rms(x, n):
    k = len(x) // n; return 20 * np.log10(np.sqrt((x[:k * n].reshape(k, n) ** 2).mean(1)) + 1e-7)
def cyc(x, fs, hz):
    """10ミリ秒ごとの声の張り（0〜1）：音の波が、声の高さ（hz くらい）の間かくできれいにくり返している度合い。息だけの音や、かすれた音は小さくなる → (張り, 大きさ)"""
    X = np.fft.rfft(x); X[np.fft.rfftfreq(len(x), 1 / fs) > 1200] = 0; h, L, G = fs // 100, int(1.75 * fs / hz), range(int(fs / hz / 1.75), int(fs / hz / .5), 3); y = np.pad(np.fft.irfft(X, len(x)), L + G[-1]); e = rms(x, h); o = np.zeros(len(e))
    for k in np.where(e > e.max() - 40)[0]:
        c = k * h + h // 2 + L + G[-1]; a = y[c - L:c + L]; o[k] = max(np.dot(a, b) / np.sqrt(np.dot(a, a) * np.dot(b, b) + 1e-12) for b in (y[c - L + g:c + L + g] for g in G))
    return o, e
def loud(x, fs):
    """ITU-R BS.1770 の聞こえの大きさ（小さい所は数えない）"""
    f, G, Q = 1681.974450955533, 3.999843853973347, .7071752369554196; K = tan(pi * f / fs); Vh = 10 ** (G / 20); Vb = Vh ** .4996667741545416; a0 = 1 + K / Q + K * K
    y = lfilter([(Vh + Vb * K / Q + K * K) / a0, 2 * (K * K - Vh) / a0, (Vh - Vb * K / Q + K * K) / a0], [1, 2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0], x)
    f, Q = 38.13547087602444, .5003270373238773; K = tan(pi * f / fs); a0 = 1 + K / Q + K * K
    y = lfilter([1, -2, 1], [1, 2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0], y)
    n = int(.05 * fs); k = max(1, len(y) // n); p = np.array([np.mean(y[i * n:(i + 1) * n] ** 2) for i in range(k)]) + 1e-12
    return -.691 + 10 * np.log10(p[p > p.max() * .01].mean())
def level(x, fs):
    y = x * 10 ** ((TARGET - loud(x, fs)) / 20)
    g = np.minimum(1, PEAK / np.maximum(maximum_filter1d(np.abs(y), 121), 1e-9)); g = uniform_filter1d(-maximum_filter1d(-g, 121), 121)   # 山だけをなめらかに抑える
    return np.clip(y * g, -PEAK, PEAK)
def fade(x, fs, a, b):
    y = x.astype(np.float64).copy(); n, m = int(a * fs), int(b * fs); y[:n] *= np.linspace(0, 1, n); y[-m:] *= np.cos(np.linspace(0, np.pi / 2, m)) ** 2; return y
def mp3(y, fs, kbps):
    pcm = (np.clip(y, -1, 1) * 32767).astype('<i2').tobytes()
    return subprocess.run(['ffmpeg', '-v', 'error', '-f', 's16le', '-ar', str(fs), '-ac', '1', '-i', '-', '-c:a', 'libmp3lame', '-b:a', f'{kbps}k', '-write_xing', '0', '-id3v2_version', '0', '-f', 'mp3', '-'], input=pcm, capture_output=True, check=True).stdout
