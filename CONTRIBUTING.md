# コントリビューションガイド (CONTRIBUTING)

MarathonViewerOSS への大会データ追加・修正・機能改善の Pull Request（PR）を歓迎します。
全国のフルマラソン大会をカバーするため、以下の手順とルールに沿って作成してください。

---

## データ作成の基本ルール

1. **自動スクレイピングの禁止**
   - 応援navi・RUNNET などのWebサイトへの自動スクレイピングは行わないでください。
   - コース・関門・エイド情報は、各大会公式サイトの開催要項・コースマップPDF等の一次情報に基づいて作成してください。
2. **実在ランナーの個人情報を入れない**
   - `sampleRunners` には必ず架空のランナー名・ダミータイムのみを記載してください（実在人物の氏名・ゼッケン番号の記載は禁止です）。
3. **出典URLの明記**
   - `sources.officialUrl` や `sources.courseMapPdfUrl` に参照した公式URLを記載してください。

---

## 新しい大会を追加する手順

### 1. 大会JSONファイルを作成する
`events/` ディレクトリに `<大会スラッグ>-<開催年>.json`（例: `katsuta-2027.json`）を作成します。

* ID・ファイル名は **半角英小文字・数字・ハイフン**（`^[a-z0-9-]+$`）のみ使用できます。
* 仕様の詳細は [`schema/event.schema.json`](schema/event.schema.json) を、実例は [`events/nara-2026.json`](events/nara-2026.json) や [`events/kaikyo-2026.json`](events/kaikyo-2026.json) を参考にしてください。

#### 必須項目
* `id`, `name`, `date` (`YYYY-MM-DD`), `distanceKm`, `startTime` (`HH:MM`)
* `checkpoints`: 計測ポイント（5km毎・中間点・Finishなど）
* `gates`: 公式関門リスト
* `aidStations`: 給水・給食エイドリスト

#### コース座標と高低差
* `route.points`（または `route.waypoints`）にコース上の緯度経度（`lat`, `lng`, `km`）を設定します。
* 必要に応じて `elevationSummary` に最低/最高標高・高低差・`keyPoints`（距離 `km` と標高 `elevationM`）を設定すると高低差プロファイルが描画されます。

### 2. ビルド＆検証を実行する
Node.js がインストールされた環境で以下を実行し、JSON検証と自動生成ファイル（`dist/events_bundle.js`・`db/seed.sql`・`db/csv/*.csv`）を更新します。

```bash
node scripts/build_db.js
```

### 3. ローカルで動作確認する
```bash
python3 -m http.server 8000
```
ブラウザで `http://localhost:8000/` を開き、以下を確認してください。
* 追加した大会がプルダウンに表示され、地図上にコースとスポットが正しく描画されること
* 高低差プロファイル・レースリプレイがエラーなく動作すること
* ブラウザの開発者ツール（Console）にエラーが出ていないこと

### 4. Pull Request を作成する
`events/<id>.json` に加え、`node scripts/build_db.js` で更新された `dist/events_bundle.js`・`db/seed.sql`・`db/csv/*.csv` もあわせてコミットし、PR を作成してください。
CI（GitHub Actions）が自動でスキーマ検証とビルド整合性チェックを実行します。
