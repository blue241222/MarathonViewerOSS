# MarathonViewerOSS — オープンソース版マラソンコース・リプレイビューア

応援navi / ランナーズアップデートの通過タイムと、各大会のコース情報（マップ座標・エイド・関門・高低差）を組み合わせて楽しめるオープンソースのマラソンビューア＆大会データ基盤です。

- **ライブデモ（GitHub Pages）**: https://blue241222.github.io/MarathonViewerOSS/
- **コントリビューションガイド**: 新しい大会の追加・修正方法は [CONTRIBUTING.md](CONTRIBUTING.md) をご覧ください。

> **データ利用・免責に関する注意**
> - 本プロジェクトでは、応援naviやRUNNETへの自動スクレイピングは行いません。各大会の公式情報（コース図PDF・開催要項）からコース基盤データを作成し、ランナーの通過記録はユーザーが各自で応援navi等の画面からコピー＆ペーストして利用する前提です。
> - 収録データは有志による参考情報です。出場時は必ず各大会の最新の公式案内（開催要項・交通規制・関門時刻）をご確認ください。

---

## 収録サンプル大会

* 奈良マラソン 2026（`nara-2026`）
* 下関海響マラソン 2026（`kaikyo-2026`）
* 防府読売マラソン 2026（`hofu-2026`）
* みえ松阪マラソン 2026（`matsusaka-2026`）
* 第44回いぶすき菜の花マラソン 2027（`ibusuki-2027`）

---

## ディレクトリ構成

```text
MarathonViewerOSS/
├── index.html                 # 汎用マラソンビューアWebアプリ本体（静的HTMLで動作）
├── README.md                  # 本ドキュメント
├── CONTRIBUTING.md            # 大会追加PR・コントリビューション手順
├── LICENSE                    # MITライセンス
├── THIRD_PARTY_LICENSES.md    # 同梱ライブラリ・地図タイル等のライセンス表記
├── .github/                   # CIワークフロー・Issue / PRテンプレート
├── css/
│   ├── leaflet.css            # 地図ライブラリCSS (Leaflet 1.9.4, BSD-2-Clause)
│   └── app.css                # ビューアUIスタイル（ライト基調・スマホ対応）
├── js/
│   ├── leaflet.js             # 地図ライブラリ本体 (Leaflet 1.9.4, BSD-2-Clause)
│   ├── gpx-parser.js          # GPX解析・距離→緯度経度補間ヘルパー
│   ├── ouen-parser.js         # 応援naviテキスト解析・任意時刻距離/順位補間
│   ├── mascots.js             # 走るSVGマスコット定義・大会別割当
│   └── app.js                 # コースマップ・リプレイ・順位表・ランナー管理
├── schema/
│   └── event.schema.json      # 大会JSONデータの統一仕様（スキーマ）
├── events/                    # 大会ごとのJSONデータ（PR追加対象）
├── db/
│   ├── schema.sql             # RDB（SQLite / PostgreSQL / Supabase）テーブル定義
│   ├── seed.sql               # build_db.js により自動生成される投入用SQL
│   └── csv/                   # build_db.js により自動生成されるCSV群（スプレッドシート用）
├── dist/
│   ├── events_index.js        # 軽量な大会一覧メタデータ（アプリ初期表示用）
│   └── events_bundle.js       # 全大会統合バンドルJS（単一ファイル配布向け）
└── scripts/
    └── build_db.js            # JSON検証 ＋ SQL / CSV / JSバンドル自動生成スクリプト
```

---

## アプリの起動方法（ローカル確認・公開）

サーバーレスの静的構成のため、そのまま開くかローカル簡易HTTPサーバーで即座に動きます。

```bash
cd MarathonViewerOSS
python3 -m http.server 8000
# ブラウザで http://localhost:8000/ を開く
```

GitHub Pages / Cloudflare Workers Assets 等へフォルダごとアップロードすればそのまま公開できます。

---

## データベースの導入手順（用途別に3パターン）

本リポジトリでは、使う人の環境に合わせて **3通りのデータ運用** ができるように設計しています。

### パターンA：ファイルベースDBとしてそのまま使う（最も簡単・サーバー不要）
1. `events/` フォルダ内に大会ごとの `.json` ファイル（例：`nara-2026.json`）を置きます。
2. ビルドスクリプトを実行すると、`index.html` から直接読み込まれる `dist/events_bundle.js` が更新されます。
   ```bash
   node scripts/build_db.js
   ```
   また、アプリ上部の「📄 大会JSON読込」「📂 GPX読込」ボタンからブラウザ上で手元のファイルを読み込んで確認することもできます。

### パターンB：SQLite / PostgreSQL / Supabase に導入する（RDB運用）
1. データベースにテーブル定義（`db/schema.sql`）を作成します。
   - **SQLiteの例**:
     ```bash
     sqlite3 marathon.db < db/schema.sql
     sqlite3 marathon.db < db/seed.sql
     ```
   - **Supabase / PostgreSQLの例**:
     SQL Editor で `db/schema.sql`（必要に応じて `INTEGER PRIMARY KEY AUTOINCREMENT` を `SERIAL PRIMARY KEY` に置換）を実行し、続けて `db/seed.sql` を実行します。
2. `events/` に新しい大会JSONを追加したら `node scripts/build_db.js` を再実行するだけで `db/seed.sql` が更新されます。

### パターンC：Googleスプレッドシート / Excel で管理する（ノーコード運用）
1. `node scripts/build_db.js` を実行すると、`db/csv/` に `events.csv`・`gates.csv`・`aid_stations.csv` が生成されます。
2. Googleスプレッドシートにインポートすれば、表計算の画面上で関門時刻やエイド情報を編集・共有できます（GAS Webアプリ連携にも最適です）。

---

## 新しい大会データの追加手順

1. **公式資料を集める**
   - 大会公式サイトから「開催要項」「コースマップPDF」「参加のご案内PDF」を入手します。
2. **コースGPXを用意する（マップ線・高低差用）**
   - Runtrip / Strava / Garmin Connect / Ride with GPS 等でコースGPXを取得するか、公式コース図を見ながらルート作成ツールで `.gpx` を書き出します（近年のコース変更がないか必ず公式図と照合）。
3. **JSONを作成する**
   - `schema/event.schema.json` と `events/nara-2026.json` をテンプレートに、大会基本情報・計測ポイント・関門・エイド（距離km・提供物）・救護所を記入します。
   - ※エイドの緯度・経度は手入力不要です（距離kmからコースルート上の座標を補間する設計を推奨）。
4. **サンプル走者は必ずダミーにする**
   - `sampleRunners` に実在人物の氏名・ゼッケンを含めないでください。
5. **検証＆生成を実行する**
   ```bash
   npm test
   ```

---

## ライセンス・出典・免責事項

- **本体ライセンス**: [MIT License](LICENSE)（Copyright (c) 2026 MarathonViewerOSS Contributors）
- **サードパーティライセンス・出典**: [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md)（Leaflet 1.9.4 / 国土地理院タイル・標高タイル / OpenStreetMap / OSRM）
- **プライバシー・データ保存**: ユーザーがアプリ上で追加・編集したランナー記録や GPX データはお使いのブラウザ内（`localStorage` / メモリ）のみで処理され、外部サーバーへ送信・保存されません。
- **免責事項**: 収録されているコース・関門・エイド・高低差データは有志が公式資料等をもとに作成した参考情報であり、正確性・最新性・完全性を保証するものではありません。大会への参加・観戦にあたっては、必ず各大会公式サイトの最新の開催要項・交通規制・関門情報をご確認ください。本ソフトウェアおよびデータの利用により生じた損害について、開発者およびコントリビューターは一切の責任を負いません。

