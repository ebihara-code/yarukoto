# 読み上げの録音の作り方（asobi/voice/make）

アプリが読み上げる文（約1000）は、すべて前もって合成して `../`（`asobi/voice/`）に入れてある。ことばや文を足す・直すときに、このフォルダの道具で録音も作る。公開ページでは使わない。

- 日本語：Open JTalk ＋ 東北大学の声「HTS voice tohoku-f01」の happy。算数検定アプリ（sansu8）の動画の声と同じ。
- 英語：Kokoro-82M の af_heart。東北大学の声は英語を読めないので、英語だけ別の声にしている。

## いつもの使い方

```
python asobi/voice/make/make.py --check        # 足りない文・いらない録音を見るだけ
python asobi/voice/make/make.py                # 足りない文だけ合成して入れる
python asobi/voice/make/make.py --redo りんご  # 読みやアクセントを直したとき、その語が入っている文を作り直す
```

できている録音は `../` の束から取り出してそのまま使うので、足した分だけ作れば済む。英語を足さないなら、英語の声の用意はいらない。
終わると `index.html` の `VOICE`（目次のファイル名）が新しくなる。このあと `APP_VER` を新しくし、`node asobi/check.js asobi/index.html` を通す（録音のない文が1つでもあると失敗する）。

## ことばを足すとき

1. `index.html` の表（`RAW`、`STK_RAW`、`ACTS` など）に足す。
2. `yomi.py` の `ACC`（はんたいことばは `VERB`、なかまは `CAT`、うごきは `ACT`）に、読みとアクセントを足す。足りないと make.py が止まって教える。
   - 書き方は `yomi.py` の先頭。例：`ひこうき ひこ＼ーき`（「こ」のあとで下がる）、`さかな さかな`（下がらない）。
   - アクセントは標準語（東京）のもの。いまの表は、Open JTalk と UniDic の2つの辞書をくらべて決めた。
   - 「〜の」「〜は、どれ？」などの続き方は、`yomi.py` が規則どおりに作る。
3. 英語は `eigo.json` に発音記号を足す（書き方は `eigo.py` の先頭と、いまある語を見る）。
4. make.py を動かす。「気になる所」が出たら、できた声の高さがアクセントのとおりになっていない。

漢字が同じで発音がちがう文は、録音の目印（文の文字）が重なる。make.py が止まるので、`index.html` の `SAY` で書き方を分ける（例：雨は「雨！」、飴は「あめ！」）。

## 中のファイル

| ファイル | 役目 |
|---|---|
| `make.py` | 全体を動かす |
| `lines.js` | アプリから、読み上げる文の一覧と束の分け方を取り出す |
| `yomi.py` | 日本語の文の読みとアクセント |
| `koe.py` | 日本語の声。速さ、語尾の高さの直し、できた声の点検 |
| `htsay.c` | 合成エンジンに、長さと高さを指定するための小さな道具 |
| `eigo.py`・`eigo.json`・`kokoro-vocab.json` | 英語の声と発音記号 |
| `oto.py` | 大きさをそろえる、mp3 にする |

`../` の束は、文ごとの mp3 をつないだもの。`../index-*.json` に「文：[束, はじまり, バイト数, 長さ(ミリ秒)]」がある。ファイル名の英数字は中身から作っているので、中身が変わると名前も変わる（古い版のページが、ちがう音を鳴らすことはない）。

## 用意

python3、node、gcc、ffmpeg が要る。

```
# 日本語の声と合成エンジン（場所を変えるときは環境変数 HTSAY・KOE_VOICE で渡す）
pip install pyopenjtalk-plus==0.4.1.post11 numpy scipy
mkdir -p /home/claude/koe/bin
git clone --depth 1 https://github.com/icn-lab/htsvoice-tohoku-f01.git /home/claude/koe/htsvoice-tohoku-f01
git clone --depth 1 https://github.com/r9y9/hts_engine_API.git /home/claude/koe/hts_engine_API
S=/home/claude/koe/hts_engine_API/src
gcc -O2 -DPACKAGE_VERSION='"1.10"' -I$S/include -I$S/lib asobi/voice/make/htsay.c $S/lib/HTS_*.c -lm -o /home/claude/koe/bin/htsay

# 英語の声（英語を足す・直すときだけ。約330MB。場所を変えるときは環境変数 KOKORO_DIR で渡す）
pip install onnx onnxruntime
mkdir -p /home/claude/tts/kokoro /tmp/kk && cd /tmp/kk
for p in kokoro-fp32a-shards kokoro-fp32b-shards kokoro-fp32c-shards @somniumism/kokoro-js-ja; do npm pack $p; done
for f in *.tgz; do mkdir -p x/$f && tar xzf $f -C x/$f; done
for i in $(seq 0 18); do cat x/*/package/kokoro-fp32.part$i.bin; done > /home/claude/tts/kokoro/kokoro-fp32.onnx   # sha256 8fbea51e…a34cb
cp x/*/package/voices/af_heart.bin /home/claude/tts/kokoro/
```

## 出典（消さない）

- HTS voice tohoku-f01：© 2015 Intelligent Communication Network (Ito-Nose) Laboratory, Tohoku University、CC BY 4.0。アプリの「おとなの方へ」（`.credit`）に、出典・利用条件・手を加えたこと（速さと高さの調整）を出している。
- Kokoro-82M：Apache License 2.0。同じ所に名前を出している。
- hts_engine API・Open JTalk：修正BSDライセンス（合成に使うだけで、このリポジトリには入れていない）。
