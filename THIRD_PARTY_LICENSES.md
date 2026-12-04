# サードパーティライセンス・出典表記 (Third-Party Licenses & Attributions)

MarathonViewerOSS は以下のオープンソースライブラリおよび外部地図・標高データを利用しています。

---

## 1. 同梱ライブラリ

### Leaflet (v1.9.4)
- **対象ファイル**: `js/leaflet.js`, `css/leaflet.css`
- **ライセンス**: BSD 2-Clause "Simplified" License
- **著作権表示**: Copyright (c) 2010-2023 Vladimir Agafonkin, Copyright (c) 2010-2011 CloudMade
- **公式サイト**: https://leafletjs.com/

---

## 2. 地図タイル・標高・ルートデータ出典

### 国土地理院（地理院タイル・標高タイル）
- **利用データ**: 淡色地図 (`pale`)、全国最新写真 (`seamlessphoto`)、標高タイル (`dem5a_png` / `dem_png`)
- **出典**: 国土地理院（https://maps.gsi.go.jp/development/ichiran.html）
- **利用条件**: 国土地理院コンテンツ利用規約に準拠

### OpenStreetMap
- **利用データ**: 標準地図タイル (`tile.openstreetmap.org`)
- **著作権表示**: © OpenStreetMap contributors
- **ライセンス**: Open Database License (ODbL) — https://www.openstreetmap.org/copyright

### OSRM (Open Source Routing Machine)
- **利用箇所**: 補助スクリプト `scripts/build_osrm_route.py`（道路形状に沿ったコース座標生成時のみ）
- **プロジェクト**: https://project-osrm.org/
