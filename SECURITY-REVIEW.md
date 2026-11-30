# セキュリティ確認記録

確認日: 2026年12月1日。対象: `attendance-invoice` の公開アプリと、修正前コミット `1ce21e9e9ef0caab60aaee8ba25fe5b2efb84658` からの変更。

## 結論と確認範囲

確認した実装・公開資産・合成データによる操作では、入力情報をサーバーや別端末へ送信する処理、入力から実行に至るXSS、他のサイトから保存情報を読み出す経路は見つからなかった。これは将来の脆弱性や端末・配信元の侵害まで含む絶対的な保証ではない。

プライバシーとデータフロー、XSSとブラウザの境界、Excelと画像と依存関係を3つの独立したレビューで確認し、主担当が公開環境のブラウザ検証と指摘の照合を行った。実際の氏名・口座・勤務データはテストに使用していない。

## 入力情報の行き先

| データ | 保存・処理先 | アプリによる外部送信 |
| --- | --- | --- |
| 登録情報・交通経路の画像 | このオリジンのlocalStorage。キーは `attendance-invoice.profile.v1` | なし |
| 勤怠CSV・集計 | ブラウザのメモリ | なし |
| 今月のAI金額・AI領収書画像 | ブラウザのメモリ。再読み込みで消える | なし |
| バックアップJSON・Excel | ブラウザで生成するローカルファイル | なし |

公開環境で保存、画像選択、CSV取込、金額入力、バックアップ保存、Excel出力、再読み込み、バックアップ復元を実行した。通信記録はHTTPSのGETが22件で、すべて同じ公開サイトの静的資産だった。リクエスト本文と入力した識別文字列は0件。別に記録された2件はブラウザの日付入力部品の `data:` 画像で、ネットワーク送信ではない。アプリにはAPI、解析用スクリプト、外部フォント、Cookie、Service Workerの利用はない。

## XSS・外部アクセス

- 氏名、住所、交通手段、CSV氏名、画像名、復元データはHTMLではなく文字列として扱われる。HTML・イベント属性を含むテスト入力は、保存・再読み込み・復元後にも実行されなかった。
- バックアップは許可したフィールドだけを取り出す。未知の送信先、月次データ、`__proto__` などを追加しても保存対象にならず、オブジェクト汚染は起きなかった。独立したモジュール検証20項目も通過した。
- 公開レスポンスのCSPは `connect-src 'none'`、`form-action 'none'`、`object-src 'none'`、`base-uri 'none'`、`frame-ancestors 'none'`。インラインスクリプトは許可されていない。
- 実ブラウザでfetch、XMLHttpRequest、WebSocket、sendBeaconの接続を試み、CSP違反と遮断を確認した。受信確認用のローカルサーバーに到達した件数も0だった。sendBeaconの戻り値がtrueでも送信完了の意味ではないため、戻り値だけでは判定していない。
- 別オリジンのページから開いたウィンドウのlocalStorageは `SecurityError` で読み取りを拒否された。同じURLを空の独立したブラウザプロファイルで開いても登録情報は存在しなかった。

## Excel・画像・公開物

- 数式風の銀行名などを入れて実際に生成したExcelを展開し、入力した6セルが `inlineStr` で、数式要素を持たないことを確認した。外部Relationshipは0件だった。
- 交通経路・AI領収書の計2画像がJPEGとして埋め込まれ、元PNGに入れたメタデータの識別文字列は残らなかった。画像はブラウザ内のCanvasで再生成される。
- 公開ひな形は8パーツ。個人情報、文書プロパティ、元の画像、外部リンク、VBA、OLE、接続情報は含まれない。全29数式要素は内部計算・共有数式で、文字列28個は固定見出しだった。
- 公開JSなどはローカルの配布資産と照合した。`.git/config`、`.env`、バックアップ、元XLSX、設定ファイルなど8パスはHTTP 404だった。
- 全ブランチのGit履歴83 blobを確認し、個人CSV・個人Excel・画像・バックアップの混入は見つからなかった。既知の主要トークン・秘密鍵形式への一致もなかった。この形式検査ですべての秘密を識別できるわけではない。
- ブラウザ用依存は固定版 `fflate 0.8.3` のみ。開発用を含む `npm audit` は報告された脆弱性0件。依存のintegrityと配布先も確認した。

## 今回の改善

1. ページ全体に `spellcheck="false"` と `translate="no"` を指定した。ブラウザ設定により拡張スペルチェックが機密入力を外部へ送る余地を抑え、対応する自動翻訳にも翻訳しない意図を伝える。実際の漏洩を観測したという指摘ではなく、ブラウザ機能に対する予防策である。
2. ビルドはpublicディレクトリ全体のコピーをやめ、公開するアプリ資産を列挙した。バックアップ・領収書・機微ファイルのディレクトリを誤ってpublicへ置いても配布されないことを、自動テストで確認する。既存12件と合わせて13件のテストが通過した。

## 保証できる範囲の境界

- **通信が一切ないサイトではない。** ページの取得にはCloudflareとの通信が必要で、配信事業者にはIPアドレス、アクセス先、ブラウザ等の通信情報が届く。実測ヘッダーにはCloudflareの `NEL` / `Report-To` もあり、対応ブラウザが通信障害のメタデータをCloudflareへ報告し得る。入力情報をURL・Cookie・本文に入れる処理はないため、請求情報の送信とは区別する。
- **保存情報と出力ファイルは平文。** 同じブラウザプロファイルを操作できる人、強い権限の拡張機能、侵害された端末から情報を隠す仕組みではない。バックアップ・Excelには意図した請求情報が含まれる。保存先をOSや別アプリがクラウド同期する動作は、このアプリでは制御できない。
- **配信元の信頼が必要。** GitHubまたはCloudflareの管理権限が侵害され、悪意あるJavaScriptに置き換えられると、次回アクセス時にlocalStorageが読まれ得る。今のCSPだけで、将来配信される悪意ある同一オリジンのコードを防ぐことはできない。
- `spellcheck` / `translate` はブラウザへの指定であり、任意の拡張機能、クラウド入力支援、利用者が明示的に実行する翻訳まで禁止する仕組みではない。

## 参照

- [MDN: spellcheckのセキュリティとプライバシー](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Global_attributes/spellcheck#security_and_privacy_concerns)
- [MDN: translate属性](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Global_attributes/translate)
- [MDN: 同一オリジンポリシー](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Same-origin_policy)
- [Cloudflare: Static Assets](https://developers.cloudflare.com/workers/static-assets/)
- [Cloudflare: セキュリティヘッダーの設定](https://developers.cloudflare.com/workers/static-assets/headers/)
- [Cloudflare: Network Error Logging](https://developers.cloudflare.com/network-error-logging/)
