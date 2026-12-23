# 全国教科書採択一覧

市区町村・学校名、都道府県、学校の種別で小学校と中学校の教科書出版社を検索できます。

- `/` では2026年度版を表示します。
- `/2027/` では2027年度の一覧を表示します。2026年度版のヘッダーからも開けます。

## 2027年度データ

中央教育研究所が公開した[都道府県別教科書採択表](https://www.chuoh-kyouiku.co.jp/support/adoption.php)の2027年度版から、47都道府県の2,614件を収録しています。件数は市区町村・採択地区と学校を合わせた行数です。

`2027/adoptions.json` の `sources` に出典、`records` に各行の出典ID、PDFページと教科別発行者が入ります。2026年度から継続している地域・学校には `data/db.json` と同じIDを使用しています。2027年度から掲載された学校の基本情報は `additions` にあります。校名・自治体名が変わった場合は `schoolName` または `location` を使い、`aliases` に検索用の旧名を登録できます。

2027年度版の検索対象は、2027年度の採択表に掲載されている地域・学校です。

## 教科・出版社から逆引き

2027年度版の「教科・出版社から逆引き」で校種、教科、出版社を選ぶと、公立の地域数と私立の校数が都道府県別に表示されます。都道府県を開くと市区町村・採択地区名と私立学校名を確認できます。

公立は採択表に掲載された市区町村・採択地区の名称ごと、私立は選択した校種の校名と所在地ごとに集計します。「私立」の表記がない4校の設置区分は、[群馬県私立学校名簿](https://www.pref.gunma.jp/page/3563.html)、[千葉県私立小学校名簿](https://www.pref.chiba.lg.jp/gakuji/shiritsutou/shiritsugakkou/shougaku-meibo.html)、[文部科学省の学校コード検索](https://edu-data.jp/search/detail/21502)で確認しています。

## かな検索

漢字、ひらがな、カタカナで市区町村・採択地区・掲載校を検索できます。かなの全角・半角を区別しません。

`data/readings.json` に検索用の読みを収録しています。都道府県ごとの `locations` は市区町村・採択地区名、`schools` は設置区分の接頭語と空白を除いた校名をキーにしています。

- 地名の出典は[デジタル庁のアドレス・ベース・レジストリ](https://www.digital.go.jp/policies/base_registry_address)（CC BY 4.0）と[localgovjp](https://github.com/code4fukui/localgovjp)（CC0）です。検索用に採択表の地名を抽出し、ひらがなに統一して表記違いを補いました。
- 学校名の読みは[中学受験スタディ](https://www.study1.jp/)などで確認できた読みと、[Kuromoji](https://github.com/takuyaa/kuromoji.js)で生成・補正した検索用の読みを使用します。

## 起動

プロジェクトのルートをHTTPで配信します。Pythonが使える場合は `python -m http.server 8000` を実行し、2027年度版は `http://localhost:8000/2027/` を開きます。
