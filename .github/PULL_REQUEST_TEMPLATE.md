## 概要
<!-- 変更内容・追加した大会名を簡潔に書いてください -->

## 確認チェックリスト
- [ ] `node scripts/build_db.js` を実行し、`dist/events_bundle.js`・`db/seed.sql`・`db/csv/*.csv` を更新した
- [ ] 公式の開催要項・コースマップPDFと照合した（自動スクレイピングは行っていない）
- [ ] `sampleRunners` に実在人物の氏名・ゼッケンを含めていない（ダミーのみ）
- [ ] ローカルサーバー（`python3 -m http.server 8000`）で地図表示・高低差・リプレイにエラーがないことを確認した
