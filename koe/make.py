# 注意の声（ずかんで同じカード・シールを5回つづけて押したときに鳴る、ぶきみな声）を作る。
#   python3 koe/make.py            … やることチェックリスト用（「…カードが おこってるよ」）。koe/chui.mp3 を作り、index.html の CHUI_KOE（mp3 を base64 にしたもの）を書きかえる
#   python3 koe/make.py seal       … asobi 用（「…シールが おこってるよ」）。asobi/voice/chui-<中身の しるし>.mp3 を作り、asobi/index.html の CHUI（ファイル名）を書きかえる
#   python3 koe/make.py [seal] --wav DIR  … とちゅうの音（かわいた声・加工後）も DIR に残す（確かめ用）
#   python3 koe/make.py [seal] --hear     … できた mp3 のことばが聞きとれるかを、音声認識で確かめる（4/4 ならよい）
# 声は VOICEVOX Nemo の「男声3」（asobi・eigo・sansu8 と同じ）。それを低く・ゆっくりにして、下にもう1つ低い声を重ね、
# ゆらぎ・ひびき・息の音・うすい不協和音をつける。用意するもの（voicevox_core・onnxruntime・n0.vvm・pyopenjtalk-plus・ffmpeg）は
# asobi/voice/make/README.md の「用意」と同じ。場所は環境変数 KOE_VV（なければ /home/claude/vv）。
# 出典「VOICEVOX Nemo」を消さない（チェックリストは設定の「使い方」、asobi は「おとなの方へ」に出している。koe/README.md）。
import base64, glob, hashlib, io, os, re, subprocess, sys, tempfile, wave
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
VV = os.environ.get('KOE_VV', '/home/claude/vv')
STYLE, MODEL = 10002, 'n0.vvm'                 # VOICEVOX Nemo 男声3
# せりふ（' は声が下がる所、/ は句の切れ目）と、聞きとりの点検（--hear）で書きとった文とくらべる文
LINES = {
    'card': ("モ'オ/オサナ'イデ、カ'アドガ/オコッテル'ヨ", 'もう押さないで、カードが怒ってるよ'),   # やることチェックリスト：「もう おさないで……、カードが おこってるよ……」
    'seal': ("モ'オ/オサナ'イデ、シ'イルガ/オコッテル'ヨ", 'もう押さないで、シールが怒ってるよ'),   # asobi：「もう おさないで……、シールが おこってるよ……」
}
WHICH = 'seal' if 'seal' in sys.argv[1:] else 'card'
KANA, TEXT = LINES[WHICH]
SPEED, PITCH, INTON, PAUSE = 0.80, -0.06, 0.55, 0.75   # ゆっくり・少し低く・抑揚を小さく（一本調子に近づける）・「、」の間（秒）
LOW, SUB, SUB_VOL, TEMPO = 0.85, 0.55, 0.5, 0.92       # 主の声の高さ（もとの0.85倍）、下に重ねる声の高さと大きさ、速さ
VIB, WET, PAD, BREATH = 0.2, 0.9, 0.045, 0.07          # 高さのゆらぎ、ひびきの大きさ、うすい不協和音、出だしの息の音
LEAD, TAIL = 0.5, 1.4                                  # 声の前（息の音）と、声のあと（ひびきの のこり）の秒
OUT_LUFS, OUT_PEAK = -19.0, -1.5                       # 大きさ（山がつぶれない範囲で）
MP3 = ['-ar', '24000', '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '40k']
# 低くしすぎたり（LOW を 0.80 より下）、ひびきを大きくしすぎたり（WET を 1.2 より上）すると、ことばが聞きとれなくなる。
# 変えたら --hear で確かめる（Whisper に4つの聞こえ方で書きとらせ、4つとも合えばよい）。


def dry():
    import pyopenjtalk
    from voicevox_core.blocking import Onnxruntime, OpenJtalk, Synthesizer, VoiceModelFile
    d = pyopenjtalk.OPEN_JTALK_DICT_DIR
    v = Synthesizer(Onnxruntime.load_once(filename=VV + '/ort/voicevox_onnxruntime-linux-x64-1.17.3/lib/libvoicevox_onnxruntime.so.1.17.3'),
                    OpenJtalk(d.decode() if isinstance(d, bytes) else str(d)))
    with VoiceModelFile.open(f'{VV}/vvms/{MODEL}') as m:
        v.load_voice_model(m)
    q = v.create_audio_query_from_kana(KANA, STYLE)
    q.speed_scale, q.pitch_scale, q.intonation_scale = SPEED, PITCH, INTON
    q.pre_phoneme_length, q.post_phoneme_length = 0.10, 0.10
    aps = q.accent_phrases
    for ap in aps:   # 「、」の間を長くする（そこで、前のことばの ひびきが聞こえる）
        if ap.pause_mora is not None:
            pm = dict(ap.pause_mora)
            pm['vowel_length'] = PAUSE * SPEED
            ap.pause_mora = pm
    q.accent_phrases = aps
    return v.synthesis(q, STYLE)   # wav（24kHz・モノラル）


def ff(args):
    r = subprocess.run(['ffmpeg', '-hide_banner', '-nostdin', '-y'] + args, capture_output=True, text=True)
    if r.returncode:
        sys.exit('ffmpeg が失敗：' + r.stderr[-800:])
    return r.stderr


def process(src, dst_wav):
    """かわいた声 → ぶきみな声（48kHz の wav）"""
    w = wave.open(src)
    dur = w.getnframes() / w.getframerate() / TEMPO
    total = LEAD + dur + TAIL
    fc = ''.join([
        # 主の声を低くし、もっと低い声を下に重ねて、高さを少しゆらす
        '[0:a]aresample=48000,highpass=f=70,asplit=2[a][b];',
        f'[a]rubberband=pitch={LOW}:tempo={TEMPO}:formant=shifted[lo];',
        f'[b]rubberband=pitch={SUB}:tempo={TEMPO}:formant=shifted,lowpass=f=2400,volume={SUB_VOL}[sub];',
        f'[lo][sub]amix=inputs=2:normalize=0,vibrato=f=4.6:d={VIB},adelay={int(LEAD * 1000)}:all=1,apad=pad_dur={TAIL},asplit=3[dry][tow][key];',
        # ひびき（くりかえし）。声が出ているあいだは小さくして、ことばの切れ目と終わりで聞こえるようにする（ことばが にごらないように）
        f'[tow]aecho=1.0:1.0:330|660|990|1320:0.55|0.38|0.25|0.15,lowpass=f=2600,volume={WET}[wet];',
        '[wet][key]sidechaincompress=threshold=0.012:ratio=14:attack=4:release=320[duck];',
        # 声の前に、息をすいこむような音
        f'anoisesrc=color=pink:amplitude=0.5:d={LEAD + 0.15:.2f}:seed=3,bandpass=f=900:w=700,afade=t=in:d={LEAD:.2f}:curve=qsin,afade=t=out:st={LEAD:.2f}:d=0.15,volume={BREATH}[br];',
        # うすい不協和音（ソ と ソ♯）を下に
        f'sine=f=196:d={total:.2f}[s1];sine=f=207.65:d={total:.2f}[s2];',
        f'[s1][s2]amix=inputs=2:normalize=0,tremolo=f=3.1:d=0.6,afade=t=in:d=0.5,afade=t=out:st={total - 1.0:.2f}:d=1.0,volume={PAD}[pad];',
        # iPadの小さなスピーカーで鳴らない低い音は切る
        f'[dry][duck][br][pad]amix=inputs=4:normalize=0:duration=first,highpass=f=110,lowpass=f=5200,acompressor=threshold=0.08:ratio=3.5:attack=6:release=140:makeup=1,alimiter=limit=0.7:attack=3:release=60:level=disabled,afade=t=in:d=0.03,afade=t=out:st={total - 0.6:.2f}:d=0.6[out]'
    ])
    ff(['-i', src, '-filter_complex', fc, '-map', '[out]', '-ar', '48000', '-ac', '1', '-t', f'{total:.2f}', dst_wav])


def hear(mp3):
    """聞きとれるかの めやす：Whisper（sherpa-onnx の whisper-small）に、4つの聞こえ方で書きとらせる。
    用意：pip install sherpa-onnx、https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-whisper-small.tar.bz2 を
    KOE_VV/asr にひらく。"""
    import pyopenjtalk, sherpa_onnx
    D = VV + '/asr/sherpa-onnx-whisper-small'
    rec = sherpa_onnx.OfflineRecognizer.from_whisper(encoder=D + '/small-encoder.int8.onnx', decoder=D + '/small-decoder.int8.onnx', tokens=D + '/small-tokens.txt', language='ja', task='transcribe')
    kana = lambda t: re.sub(r'[、。\s！？!?…・]', '', pyopenjtalk.g2p(t, kana=True))
    want, good = kana(TEXT), 0
    # そのまま／小さなスピーカー（200Hzより下が出ない）／まわりがざわざわ／その両方
    for name, hp, noise in [('そのまま', 0, 0), ('小さなスピーカー', 1, 0), ('ざわざわ', 0, 1), ('両方', 1, 1)]:
        hpf = ',highpass=f=200,highpass=f=200' if hp else ''
        fc = (f'anoisesrc=color=pink:amplitude=0.012:d=12:seed=5[n];[0:a][n]amix=inputs=2:normalize=0:duration=first{hpf}[o]' if noise else f'[0:a]anull{hpf}[o]')
        raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', mp3, '-filter_complex', fc, '-map', '[o]', '-f', 'f32le', '-ac', '1', '-ar', '16000', '-'], capture_output=True).stdout
        s = rec.create_stream()
        s.accept_waveform(16000, np.frombuffer(raw, '<f4'))
        rec.decode_stream(s)
        t = s.result.text.strip()
        ok = kana(t).startswith(want)   # 終わりの ひびきを、ことばのくりかえしと書きとることがある。はじめから合っていればよい
        good += ok
        print(f"  {'○' if ok else '×'} {name}：{t}")
    print(f'聞きとり：{good}/4' + ('' if good == 4 else '　← ことばが聞きとりにくい。LOW・WET・VIB を弱める'))
    return good == 4


def loud(path):
    out = ff(['-i', path, '-af', 'loudnorm=print_format=json', '-f', 'null', '-'])
    j = out[out.rindex('{'):]
    g = lambda k: float(re.search(r'"%s"\s*:\s*"(-?[\d.]+|-inf)"' % k, j).group(1))
    return g('input_i'), g('input_tp')


def seal_file():
    """asobi/index.html に書いてある、いまの声のファイル"""
    page = open(os.path.join(HERE, '..', 'asobi', 'index.html'), encoding='utf-8').read()
    m = re.search(r"^var CHUI='(chui-[0-9a-f]{8}\.mp3)';", page, flags=re.M)
    return os.path.join(HERE, '..', 'asobi', 'voice', m.group(1)) if m else None


def main():
    if '--hear' in sys.argv:
        f = seal_file() if WHICH == 'seal' else os.path.join(HERE, 'chui.mp3')
        if not f or not os.path.exists(f):
            sys.exit('声のファイルがない')
        sys.exit(0 if hear(f) else 1)
    keep = sys.argv[sys.argv.index('--wav') + 1] if '--wav' in sys.argv else None
    tmp = keep or tempfile.mkdtemp(prefix='chui-')
    os.makedirs(tmp, exist_ok=True)
    d, w, n, m = (os.path.join(tmp, x) for x in ('dry.wav', 'wet.wav', 'norm.wav', 'out.mp3'))
    open(d, 'wb').write(dry())
    process(d, w)
    i, tp = loud(w)
    gain = min(OUT_LUFS - i, OUT_PEAK - tp)   # 大きさをそろえる（山がつぶれない範囲で）
    ff(['-i', w, '-af', f'volume={gain:.2f}dB', n])
    ff(['-i', n] + MP3 + ['-map_metadata', '-1', '-fflags', '+bitexact', '-flags:a', '+bitexact', '-write_xing', '0', m])
    i2, tp2 = loud(m)
    data = open(m, 'rb').read()
    dur = float(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', m], capture_output=True, text=True).stdout)
    if WHICH == 'seal':
        # asobi：voice/ に置き、ファイル名（中身から作る）を index.html に書く。前のファイルは消す
        vdir = os.path.join(HERE, '..', 'asobi', 'voice')
        name = 'chui-' + hashlib.sha256(data).hexdigest()[:8] + '.mp3'
        for old in glob.glob(os.path.join(vdir, 'chui-*.mp3')):
            os.remove(old)
        open(os.path.join(vdir, name), 'wb').write(data)
        page = os.path.join(HERE, '..', 'asobi', 'index.html')
        s = open(page, encoding='utf-8').read()
        s2, k = re.subn(r"^var CHUI='[^']*';", f"var CHUI='{name}';", s, flags=re.M)
        if k == 1:
            open(page, 'w', encoding='utf-8').write(s2)
        print(f'asobi/voice/{name}：{dur:.2f}秒・{len(data)}バイト・{i2:.1f} LUFS・山 {tp2:.1f} dB' + ('・asobi/index.html の CHUI を書きかえた' if k == 1 else '・asobi/index.html に CHUI の行がない（書きかえていない）'))
        return
    mp3 = os.path.join(HERE, 'chui.mp3')
    open(mp3, 'wb').write(data)
    b64 = base64.b64encode(data).decode()
    page = os.path.join(HERE, '..', 'index.html')
    s = open(page, encoding='utf-8').read()
    s2, k = re.subn(r"^const CHUI_KOE = '[A-Za-z0-9+/=]*';$", f"const CHUI_KOE = '{b64}';", s, flags=re.M)
    if k == 1:
        open(page, 'w', encoding='utf-8').write(s2)
    print(f'chui.mp3：{dur:.2f}秒・{len(data)}バイト（base64 で {len(b64)}文字）・{i2:.1f} LUFS・山 {tp2:.1f} dB' + ('・index.html の CHUI_KOE を書きかえた' if k == 1 else '・index.html に CHUI_KOE の行がない（書きかえていない）'))


if __name__ == '__main__':
    main()
