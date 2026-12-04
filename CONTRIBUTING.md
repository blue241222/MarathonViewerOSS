# コントリビューションガイド (CONTRIBUTING)

MarathonViewerOSS への大会データ追加・修正・機能改善の Pull Request（PR）を歓迎します。
全国のフルマラソン大会をカバーするため、以下の手順とルールに沿って作成してください。

---

## データ作成の基本ルール

1. **自動スクレイピングの禁止**
   - 応援navi・RUNNET などのWebサイトへの自動スクレイピングは行わないでください。
   - コース・関門・エイド情報は、各大会公式サイトの開催要項・コースマップPDF等の一次情報に基づいて作成してください。
2. **実在ランナーの個人情報を入れない**
   - `sampleRunners` には必ず「サンプルランナーA」など架空の名称・ダミータイムのみを記載してください（実在人物の氏名・ゼッケン番号・メールアドレス等の記載は禁止です）。
3. **出典URLの明記**
   - `sources.officialUrl` や `sources.courseMapPdfUrl` に参照した公式URLを記載してください。

---

## 新しい大会を追加する手順

### 1. テンプレートをコピーして大会JSONを作成する
[`schema/event.template.json`](schema/event.template.json) を `events/<大会スラッグ>-<開催年>.json`（例: `events/katsuta-2027.json`）にコピーして編集します。

* ファイル名と JSON 内の `id` は一致させ、**半角英小文字・数字・ハイフン**（`^[a-z0-9-]+$`）のみ使用してください。
* 仕様の詳細は [`schema/event.schema.json`](schema/event.schema.json)、実例は [`events/nara-2026.json`](events/nara-2026.json) 等を参考にしてください。

#### コース座標・標高の生成補助スクリプト（任意）
* `scripts/build_osrm_route.py`: 経由点JSONから OSRM 実道路ルート座標（`route.points`）を生成・距離正規化します。
* `scripts/enrich_gsi_elevation.py`: 国土地理院の標高タイルから `elevationSummary` を自動付与します（`Pillow` が必要）。

### 2. 検証＆ビルドを実行する
Node.js がインストールされた環境で以下を実行し、規約チェックと生成物（`dist/events_bundle.js`・`db/seed.sql`・`db/csv/*.csv`）の更新を行います。

```bash
npm test
# または個別に実行:
# node scripts/validate_events.js
# node scripts/build_db.js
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
`events/<id>.json` に加え、`npm test`（`build_db.js`）で更新された `dist/events_bundle.js`・`db/seed.sql`・`db/csv/*.csv` もあわせてコミットし、PR を作成してください。
CI（GitHub Actions）が自動でスキーマ・個人情報ガード・生成物整合性をチェックします。
