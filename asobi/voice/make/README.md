# 読み上げの録音の作り方（asobi/voice/make）

アプリが読み上げる文（約1000）は、すべて前もって合成して `../`（`asobi/voice/`）に入れてある。ことばや文を足す・直すときに、このフォルダの道具で録音も作る。公開ページでは使わない。

- 日本語：VOICEVOX の「四国めたん（ノーマル）」。明るく高めの女の人の声。2026-12-22 に、依頼で No.7（読み聞かせ）から替えた。
- 英語：Kokoro-82M の af_heart。VOICEVOX は英語を読めないので、英語だけ別の声にしている。

## いつもの使い方

```
python asobi/voice/make/make.py --check        # 足りない文・いらない録音を見るだけ
python asobi/voice/make/make.py                # 足りない文だけ合成して入れる
python asobi/voice/make/make.py --redo りんご  # 読みやアクセントを直したとき、その語が入っている文を作り直す
python asobi/voice/make/make.py --ja           # 日本語を全部作り直す（声や設定を変えたとき）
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
4. make.py を動かす。

漢字が同じで発音がちがう文は、録音の目印（文の文字）が重なる。make.py が止まるので、`index.html` の `SAY` で書き方を分ける（例：雨は「雨！」、飴は「あめ！」）。

## 日本語の声の直し方（koe.py）

- `STYLE`・`MODEL`：声の番号と、声のデータのファイル。ほかの声に替えるときは、この2つと、下の高さと速さの値を変え、`--ja` で全部作り直す（20分ほど）。出典の表示も替える。
- `SLOW`（子音と母音を何倍にのばすか）、`PAUSE`（「、」の間）：速さ。3歳ごろ向けに、もとの声よりゆっくりにしている。
- `LOW`・`HIGH`・`END`・`TOP`：単語だけのときの高さ（Hz）。声によって合う高さがちがう。
- `PRAISE`：少し高く明るく読む文。
- 文は、声が決めた高さを生かし、アクセントの表と合わない所だけを直す（`fix`）。
- 単語だけのとき（物の名前・数・ほめことば）は、アクセントの表から高さを決める（`word`）。短い語は声にまかせると、「星」「椅子」「いち」などの高低が逆になることがあるため。
- 名前を言うときは、はじめの音を息だけにしない（きつね、した など）。
- 1音だけ（イ、ヌ、「き！」など）は、「〜から始まるのは」と読ませて、はじめの1音を切り出す（`single`）。1音だけを読ませると、息だけのささやき声になる音があるため。
- この声は、文のはじめの「う・い・え・ふ」などが、まれに消える（「うえ」が「え」に聞こえる）。作るたびに拍ごとの大きさを調べ（`ring`）、消えかけた拍があれば、長さや高さを少し変えて鳴るものをえらぶ（`revive`）。`make.py` の終わりに「消えかけた拍を直した」と出るのは、そのしらせ。「消えかけている拍がある」と出たら直っていないので、読みの書き方を変える（例：上は「うウェ」）。

## 中のファイル

| ファイル | 役目 |
|---|---|
| `make.py` | 全体を動かす |
| `lines.js` | アプリから、読み上げる文の一覧と束の分け方を取り出す |
| `yomi.py` | 日本語の文の読みとアクセント |
| `koe.py` | 日本語の声（VOICEVOX） |
| `eigo.py`・`eigo.json`・`kokoro-vocab.json` | 英語の声と発音記号 |
| `oto.py` | 大きさをそろえる、mp3 にする |

`../` の束は、文ごとの mp3 をつないだもの。`../index-*.json` に「文：[束, はじまり, バイト数, 長さ(ミリ秒)]」がある。ファイル名の英数字は中身から作っているので、中身が変わると名前も変わる（古い版のページが、ちがう音を鳴らすことはない）。

## 用意

python3（3.10 以上）、node、ffmpeg が要る。GitHub の Releases は、ページは開けなくてもファイルの URL なら取り寄せられる。

```
# 日本語の声（約70MB。場所を変えるときは環境変数 KOE_VV で渡す）
pip install pyopenjtalk-plus==0.4.1.post11 numpy scipy
mkdir -p /home/claude/vv/ort /home/claude/vv/vvms && cd /home/claude/vv
R=https://github.com/VOICEVOX
curl -sfLO $R/voicevox_core/releases/download/0.16.4/voicevox_core-0.16.4-cp310-abi3-manylinux_2_34_x86_64.whl
pip install ./voicevox_core-0.16.4-cp310-abi3-manylinux_2_34_x86_64.whl
curl -sfL $R/onnxruntime-builder/releases/download/voicevox_onnxruntime-1.17.3/voicevox_onnxruntime-linux-x64-1.17.3.tgz | tar xz -C ort
curl -sfL -o vvms/0.vvm $R/voicevox_vvm/releases/download/0.16.4/0.vvm      # 四国めたんは 0.vvm（No.7 は 6.vvm）

# 英語の声（英語を足す・直すときだけ。約330MB。場所を変えるときは環境変数 KOKORO_DIR で渡す）
pip install onnx onnxruntime
mkdir -p /home/claude/tts/kokoro /tmp/kk && cd /tmp/kk
for p in kokoro-fp32a-shards kokoro-fp32b-shards kokoro-fp32c-shards @somniumism/kokoro-js-ja; do npm pack $p; done
for f in *.tgz; do mkdir -p x/$f && tar xzf $f -C x/$f; done
for i in $(seq 0 18); do cat x/*/package/kokoro-fp32.part$i.bin; done > /home/claude/tts/kokoro/kokoro-fp32.onnx   # sha256 8fbea51e…a34cb
cp x/*/package/voices/af_heart.bin /home/claude/tts/kokoro/
```

## 声の利用条件（消さない）

- VOICEVOX「四国めたん」：「VOICEVOX:四国めたん」と出典を出せば使える。くわしい規約：https://zunko.jp/con_ongen_kiyaku.html 。アプリの「おとなの方へ」（`.credit`）に出典を出している。`../` の録音をほかで使うときも同じ条件に従う。声ごとの規約の一覧：https://github.com/VOICEVOX/voicevox_vvm の `TERMS.txt`
- Kokoro-82M：Apache License 2.0。同じ所に名前を出している。
