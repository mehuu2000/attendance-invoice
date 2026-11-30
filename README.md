# 請求書作成

勤怠CSVを読み込み、登録情報と組み合わせて請求書をExcelで出力する静的Webアプリです。

## 使い方

1. 「登録情報」を保存します。交通費を請求する場合は、交通手段と往復料金を登録します。
2. 「請求書を作る」で新勤怠アプリのCSVを選択します。
3. 集計を確認し、「Excelを保存」を選択します。

勤務時間はCSVの `勤務（分）` を合算します。同じ人・同じ日付の行が複数ある場合は日別に合算し、その日に「オフィス」の勤務を含み、合計勤務が240分以上であれば交通費を1日分計上します。Excelの書式・数式・印刷設定は旧請求書のひな形を使用します。2枚目のシート名は「交通費+AI」です。

登録情報は端末のブラウザに保存します。「設定のバックアップ」からJSONを保存、復元できます。バックアップには口座情報などが含まれます。CSVと出力するExcelはブラウザ内だけで処理し、サーバーへの送信や解析サービスの呼び出しはありません。

## 開発と配信

```sh
npm ci
npm test
npm run build
npm start
```

プレビューは http://127.0.0.1:4173/ です。本番サイトは https://attendance-invoice.mehuu2000.workers.dev/ です。

GitHub の `main` にコミットが入ると、Cloudflare Workers Builds が `npm run build` を実行し、`dist/` を Static Assets として自動デプロイします。ビルド結果は Cloudflare ダッシュボードの `attendance-invoice` の「デプロイ」で確認できます。レスポンスヘッダーはビルド時に `public/_headers` からコピーします。

ひな形を更新するときはローカルで `python3 scripts/sanitize-template.py 入力.xlsx public/invoice-template.xlsx` を実行します。生成されたひな形から入力値が除かれていることを確認してからコミットします。
