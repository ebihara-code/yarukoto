# やることチェックリスト（yarukoto）

iPadのSafariで使うチェックリスト。GitHub Pages で公開している：https://ebihara-code.github.io/yarukoto/

iPadOS 18 のiPadではClaudeのアーティファクトが開けないため、ここに置いている。ページは index.html 1つで動き、記録はiPadの中（localStorage、キーの頭は `ycl:`）に保存される。

## 直すときの手順

1. 先に `git pull` で最新を取り込む。ブラウザからアップロードされることもある。
2. `index.html` を直す。
3. 行頭の `const APP_VER = '...';` を新しい値に変える（日付-6けたの英数字。例：`20261214-a1b2c3`）。iPadはこの値が変わったときだけ新しい版に切りかわる。この行の書き方は変えない（iPad側が正規表現で読んでいる）。

   ```
   sed -i -E "s/^const APP_VER = '[^']+';\$/const APP_VER = '$(TZ=Asia/Tokyo date +%Y%m%d)-$(openssl rand -hex 3)';/" index.html
   grep -n "^const APP_VER" index.html
   ```

   行頭（`^`）と行末（`;$`）をかならず付ける。付けないと、版を読みとる側の正規表現の行（`/const APP_VER = '([^']+)'/`）まで書きかわり、ページ全体が動かなくなる。書きかえたあと、ページのスクリプトがエラーなく読みこめるかを確かめてからプッシュする。

4. main にコミットしてプッシュする。
5. 反映を確かめる。GitHub Pages の反映は1分ほど。

   ```
   curl -s "https://api.github.com/repos/ebihara-code/yarukoto/actions/runs?per_page=1"
   ```

   `pages build and deployment` が `completed` / `success` になれば公開済み。

## iPadでの切りかわり

- 2分ごとと、画面を開いたときに新しい版があるかを確かめる。
- 子どもの画面がどちらもホームで、タイマーが動いておらず、1分さわっていないときに、自動で読み込みなおす。
- プッシュから数分で切りかわる。

## 気をつけること

- localStorage のキーの名前やデータの形を変えると、それまでの記録が読めなくなる。変えるときは、古い形を読みこんで移す処理を入れる。
- `STANDALONE`（Claudeの外で開いたとき）の分岐と、新しい版への自動切りかえの部分は消さない。
- 最後の `render();` の前にある「利用記録（」の部分（`window.KIROKU_HOOK` と kiroku.js の読みこみ）は消さない。`busy`（リストを進めているあいだ）・`who`（だれ）・`skip`（設定画面）は、`counting`・`P(k).view`・`activeSession`・`kidName`・`S.view` を使っているので、これらの名前や意味を変えるときは一緒に直す。

## ずかんの「おしすぎ」の注意（2026-12-31）

カードアルバムのずかんで、同じカードを5回つづけて押すと、5回めからキャラクターのえんしゅつを出さず、カードを暗くして「もう おさないで…」と出し、ぶきみな声（「もう おさないで……、カードが おこってるよ……」）で注意する。依頼は「出たカードを連続で押すのをやめさせたい。5回以上つづけて同じカードを押したら、気味の悪い声で注意する」。

- 数え方（`zukanTap`）：子ども（画面の左右）ごと。ほかのカードを押すか、そのカードを20秒押さなければ、1から数えなおす（`CHUI_N`・`CHUI_GAP`）。しんかのタップ（`zkEvolve`）は数えない。
- 声（`chuiPlay`）：鳴っているあいだ（`CHUI_MS`）は重ねない。音を消しているときは、見た目だけ。
- 声の中身は、行頭の `const CHUI_KOE = '…';`（mp3 を base64 にしたもの。約38,000文字の1行）。`koe/make.py` が作って書きかえるので、この行の書き方は変えない。作り方・せりふの決め方・声の利用条件は `koe/README.md`。
- 設定の「使い方」にある「注意の声：VOICEVOX Nemo」は、声の利用条件で必要なので消さない。
- 確かめるとき：同じカードを4回までは いつものえんしゅつ、5回めで注意、ほかのカードを押すと元にもどる。

## kiroku フォルダ（利用記録）

`kiroku/` には、アプリを使った日時と時間をGoogleスプレッドシートに送るしくみと、その設定のページが入っている：https://ebihara-code.github.io/yarukoto/kiroku/

- チェックリスト・asobi・eigo・sansu8（別のリポジトリ）は、Claudeの外で開くと `kiroku/kiroku.js?v=<APP_VER>` を読みこむ。送るのは iPad（ホーム画面のアプリも）と、設定のページで送り先を保存した端末だけ（kiroku.js が決める）。直すときは `kiroku/CLAUDE.md` を見る。
- 送り先のURLは `kiroku/kiroku.js` の `BUILTIN` に組みこんである（GitHubで公開されるが、記録を書きこめるだけで読めない）。ホーム画面のアプリは Safari と保存場所が別で、端末ごとの設定がとどかないため（2026-12-23）。
- kiroku.js か hozon.js を直したら、4つのアプリの `APP_VER` も上げる（iPadが読みこみなおして、新しい kiroku.js・hozon.js を使うように）。
- `kiroku/hozon.js`（2026-12-30）：アプリの中の記録（チェックリストは `ycl:` のキーぜんぶ）のバックアップを、同じスプレッドシートの「バックアップ」シートへ自動で送る。もどすときは、シートの「データ」のセルをコピーして、設定の「スプレッドシートのバックアップから もどす」にはりつける。localStorage のキーを足した・名前を変えたときは、`kiroku/hozon.js` の `DEFS` も合わせる。設定の「バックアップ」の `hozonText`・`hozonNow`・`hozonOpen` は `window.KIROKU_HOZON` を使う。

## asobi フォルダ（別のアプリ）

`asobi/` には「かず・ことば・えいご あそび」（3歳ごろ向けの学習アプリ）が入っている：https://ebihara-code.github.io/yarukoto/asobi/

- チェックリストとは別のアプリ。直すときは `asobi/CLAUDE.md` を見る。
- チェックリストを直すときは `asobi/` に触らない。上の手順の `index.html` と `APP_VER` は、直下のチェックリストのものを指す。
- 記録は別のキー（`kazukatachi-v1`）に保存していて、チェックリストの `ycl:` のキーには触らない。

## eigo フォルダ（別のアプリ）

`eigo/` には「えいご あそび」（6歳ごろ向けの英語アプリ）が入っている：https://ebihara-code.github.io/yarukoto/eigo/

- チェックリストや `asobi/` とは別のアプリ。直すときは `eigo/CLAUDE.md` を見る。
- チェックリストを直すときは `eigo/` に触らない。上の手順の `index.html` と `APP_VER` は、直下のチェックリストのものを指す。
- 「はなす」タブは、マイクで子どもの声を聞いて会話する（2027-01-01）。声はiPadの中だけで調べ、保存も送信もしない。聞き取りのモデルは `eigo/ear/`。
- 記録は別のキー（`eigo-v1`）に保存していて、チェックリストの `ycl:` と asobi の `kazukatachi-v1` のキーには触らない。
- 見た目・ごほうびは `asobi/` とそろえている。
- 読み上げは、`asobi/` も `eigo/` も、前もって作った声（`asobi/voice/`、`eigo/voice/`）を鳴らし、使えないときだけ端末の声で読む（2026-12-22）。声の種類・出典・作り方は、それぞれの `voice/` の README を見る。
  - 端末の声で読む部分（`asobi/` の `speakDevice`、`eigo/` の `devSpeak`）を直すときは、両方を同じように直す。
