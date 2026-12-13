# やることチェックリスト（yarukoto）

iPadのSafariで使うチェックリスト。GitHub Pages で公開している：https://ebihara-code.github.io/yarukoto/

iPadOS 18 のiPadではClaudeのアーティファクトが開けないため、ここに置いている。ページは index.html 1つで動き、記録はiPadの中（localStorage、キーの頭は `ycl:`）に保存される。

## 直すときの手順

1. 先に `git pull` で最新を取り込む。ブラウザからアップロードされることもある。
2. `index.html` を直す。
3. `const APP_VER = '...'` を新しい値に変える（日付-6けたの英数字。例：`20261214-a1b2c3`）。iPadはこの値が変わったときだけ新しい版に切りかわる。この行の書き方は変えない（iPad側が正規表現で読んでいる）。

   ```
   sed -i -E "s/const APP_VER = '[^']+'/const APP_VER = '$(TZ=Asia/Tokyo date +%Y%m%d)-$(openssl rand -hex 3)'/" index.html
   ```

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
