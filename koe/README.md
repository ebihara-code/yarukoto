# 注意の声（koe/）

やることチェックリストのカードアルバム（ずかん）で、同じカードを5回つづけて押したときに鳴る声。2026-12-31 の依頼（出たカードを連続で押すのをやめさせたい。5回以上つづけて同じカードを押したら、気味の悪い声で注意する）。

- せりふ：「もう おさないで……、カードが おこってるよ……」（約5.6秒）
- `chui.mp3`：できあがった音（24kHz・モノラル・40kbps）。公開ページでは使わない。同じ中身を base64 にして `../index.html` の `CHUI_KOE` に入れてある（チェックリストは index.html 1つで動くようにしているため）。
- `make.py`：声を作って、`chui.mp3` と `../index.html` の `CHUI_KOE` の行を書きかえる。
- asobi（かず・ことば・えいご あそび）にも同じしくみがある（2027-01-02）。せりふは「もう おさないで……、シールが おこってるよ……」。`python3 koe/make.py seal` が `../asobi/voice/chui-<中身のしるし>.mp3` を作り、`../asobi/index.html` の `var CHUI='…';` の行を書きかえる（asobi は声をファイルで持つアプリなので、base64 にはしない。`../asobi/CLAUDE.md`）。

## 作り方

```
python3 koe/make.py          # チェックリスト用を作る（index.html の CHUI_KOE も書きかわる）
python3 koe/make.py --hear   # ことばが聞きとれるかを、音声認識で確かめる（4/4 ならよい）
python3 koe/make.py seal         # asobi 用を作る（asobi/voice/chui-*.mp3 と、asobi/index.html の CHUI）
python3 koe/make.py seal --hear
```

このあと、いつもの手順で `APP_VER` を上げて公開する。

- 声は VOICEVOX Nemo の「男声3」（asobi・eigo・sansu8 の読み上げと同じ声）。用意するものは `../asobi/voice/make/README.md` の「用意」と同じ（voicevox_core 0.16.4、voicevox_onnxruntime 1.17.3、`n0.vvm`、pyopenjtalk-plus、ffmpeg。場所は環境変数 `KOE_VV`）。
- 加工（ffmpeg）：ゆっくり・抑揚を小さく読ませた声を、高さ0.85倍に下げ、その下に0.55倍の声を重ねる。高さを少しゆらし、声の前に息の音、下にうすい不協和音（ソとソ♯）。ひびき（くりかえし）は、声が出ているあいだは小さくして、ことばの切れ目と終わりで聞こえるようにしている。
- ことばが聞きとれることを先にしている。高さを0.80倍より下げたり、ひびきを声にかぶせたりすると、音声認識（Whisper small）が書きとれなくなった。せりふも、「おしすぎだよ」は出だしの「お」が「ほ」に聞こえやすかったので、いまの文にした。せりふや加工を変えたら、`--hear` で確かめる（用意：`pip install sherpa-onnx`、`sherpa-onnx-whisper-small` を `KOE_VV/asr` にひらく。`make.py` の `hear` を見る）。
- Claude は音を耳で聞けない。確かめたのは、音声認識での聞きとり・長さ・大きさ・スペクトログラムまで。こわさの加減は、ユーザーに聞いてもらって決める。

## 声の利用条件（消さない）

- VOICEVOX Nemo：「VOICEVOX Nemo」と出典を出せば、商用でも非商用でも使える。公序良俗に著しく反する使い方、VOICEVOX や声の提供者のイメージを著しく損なう使い方、機械学習に使うことなどは禁止。規約：https://voicevox.hiroshiba.jp/nemo/term/
- 出典は、チェックリストの設定（おうちのかたへ）の「使い方」に「注意の声：VOICEVOX Nemo」と出している。消さない。asobi は「おとなの方へ」の「日本語の声：VOICEVOX Nemo」が出典になる。
