"""
国土地理院 標高タイル（dem5a_png / dem_png）を用いて、
MarathonViewerOSS の大会JSON（route.points）に詳細高低差データ（elevationSummary）を自動付与するスクリプト。

使い方:
  python enrich_gsi_elevation.py <event_json_path> [--step-m 150] [--dry-run]
"""
import argparse
import io
import json
import math
import statistics
import urllib.error
import urllib.request
from PIL import Image


class GSIElevationFetcher:
    """国土地理院 標高PNGタイルをキャッシュ付きで取得・デコードする。"""

    LAYERS = [
        ("dem5a_png", 15),
        ("dem_png", 14),
    ]

    def __init__(self):
        self.tile_cache = {}
        self.tile_requests = 0

    @staticmethod
    def latlng_to_tile_pixel(lat, lng, z):
        n = 2 ** z
        xf = (lng + 180.0) / 360.0 * n
        lat_rad = math.radians(lat)
        yf = (1.0 - math.asinh(math.tan(lat_rad)) / math.pi) / 2.0 * n
        xt = int(xf)
        yt = int(yf)
        px = max(0, min(255, int((xf - xt) * 256)))
        py = max(0, min(255, int((yf - yt) * 256)))
        return xt, yt, px, py

    def _get_tile(self, layer, z, xt, yt):
        key = (layer, z, xt, yt)
        if key in self.tile_cache:
            return self.tile_cache[key]

        url = f"https://cyberjapandata.gsi.go.jp/xyz/{layer}/{z}/{xt}/{yt}.png"
        self.tile_requests += 1
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "MarathonViewerOSS-Elevation/1.0"})
            with urllib.request.urlopen(req, timeout=10) as res:
                img = Image.open(io.BytesIO(res.read())).convert("RGB")
                self.tile_cache[key] = img
                return img
        except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError):
            self.tile_cache[key] = None
            return None

    def get_elevation(self, lat, lng):
        for layer, z in self.LAYERS:
            xt, yt, px, py = self.latlng_to_tile_pixel(lat, lng, z)
            img = self._get_tile(layer, z, xt, yt)
            if img is None:
                continue
            r, g, b = img.getpixel((px, py))
            x = (r << 16) | (g << 8) | b
            if x == 8388608:  # 2^23 = NODATA
                continue
            if x > 8388608:
                x -= 16777216  # 2^24
            return x * 0.01
        return None


def sample_route_points(route_pts, step_km, total_km):
    """route.points から指定間隔（km）で補間した座標列を生成する。"""
    if not route_pts:
        return []
    sampled = []
    targets = []
    d = 0.0
    while d < total_km - 1e-6:
        targets.append(round(d, 3))
        d += step_km
    targets.append(round(total_km, 3))

    idx = 0
    n = len(route_pts)
    for t_km in targets:
        while idx < n - 2 and route_pts[idx + 1]["km"] < t_km:
            idx += 1
        p1 = route_pts[idx]
        p2 = route_pts[min(idx + 1, n - 1)]
        span = p2["km"] - p1["km"]
        if span > 1e-9 and p1["km"] <= t_km <= p2["km"]:
            ratio = (t_km - p1["km"]) / span
            lat = p1["lat"] + (p2["lat"] - p1["lat"]) * ratio
            lng = p1["lng"] + (p2["lng"] - p1["lng"]) * ratio
        else:
            lat, lng = p1["lat"], p1["lng"]
        sampled.append({"km": t_km, "lat": lat, "lng": lng})
    return sampled


def fill_and_smooth(elevs):
    """欠損値を前後補間し、橋・高架などの単発スパイクを抑える3点メディアン＋軽平滑を適用する。"""
    n = len(elevs)
    filled = list(elevs)
    # 先頭・末尾・中間のNone補間
    valid_indices = [i for i, v in enumerate(filled) if v is not None]
    if not valid_indices:
        return [0.0] * n
    for i in range(valid_indices[0]):
        filled[i] = filled[valid_indices[0]]
    for i in range(valid_indices[-1] + 1, n):
        filled[i] = filled[valid_indices[-1]]
    for k in range(len(valid_indices) - 1):
        i1, i2 = valid_indices[k], valid_indices[k + 1]
        if i2 - i1 > 1:
            v1, v2 = filled[i1], filled[i2]
            for j in range(i1 + 1, i2):
                ratio = (j - i1) / (i2 - i1)
                filled[j] = v1 + (v2 - v1) * ratio

    if n < 3:
        return filled

    # 3点メディアンで単発の川底・高架スパイクを除去
    med = [filled[0]]
    for i in range(1, n - 1):
        med.append(statistics.median([filled[i - 1], filled[i], filled[i + 1]]))
    med.append(filled[-1])

    # 軽い3点加重平均（端点は保持）
    smoothed = [med[0]]
    for i in range(1, n - 1):
        smoothed.append(0.25 * med[i - 1] + 0.5 * med[i] + 0.25 * med[i + 1])
    smoothed.append(med[-1])
    return smoothed


def calc_cumulative_elevation(elevs, threshold_m=0.8):
    """微小な計測揺らぎを無視しつつ累積上昇・下降標高（m）を算出する。"""
    ascent = 0.0
    descent = 0.0
    anchor = elevs[0]
    for v in elevs[1:]:
        diff = v - anchor
        if diff >= threshold_m:
            ascent += diff
            anchor = v
        elif diff <= -threshold_m:
            descent += -diff
            anchor = v
    return round(ascent), round(descent)


def main():
    parser = argparse.ArgumentParser(description="国土地理院標高タイルから大会JSONの高低差を自動生成")
    parser.add_argument("event_json", help="対象の events/*.json ファイルパス")
    parser.add_argument("--step-m", type=int, default=150, help="サンプリング間隔（メートル、既定: 150）")
    parser.add_argument("--interp-range", action="append", default=[], help="トンネル・橋梁などで線形補間する区間 (例: 31.4-32.7)")
    parser.add_argument("--pin", action="append", default=[], help="長大橋ピーク等で特定地点の標高(m)を固定補間基準にする (例: 21.6=49.0)")
    parser.add_argument("--no-smooth", action="store_true", help="スパイク平滑化を無効化")
    parser.add_argument("--dry-run", action="store_true", help="ファイルを書き換えずに結果のみ出力")
    args = parser.parse_args()

    interp_ranges = []
    for r_str in args.interp_range:
        parts = r_str.split("-")
        if len(parts) == 2:
            interp_ranges.append((float(parts[0]), float(parts[1])))

    pins = []
    for p_str in args.pin:
        parts = p_str.split("=")
        if len(parts) == 2:
            pins.append((float(parts[0]), float(parts[1])))

    with open(args.event_json, "r", encoding="utf-8") as f:
        ev = json.load(f)

    route_pts = ev.get("route", {}).get("points") or []
    if len(route_pts) < 2:
        raise ValueError("route.points が不足しています（先に実道路座標を生成してください）")

    total_km = float(ev.get("distanceKm") or route_pts[-1]["km"] or 42.195)
    step_km = max(0.02, args.step_m / 1000.0)
    samples = sample_route_points(route_pts, step_km, total_km)

    fetcher = GSIElevationFetcher()
    raw_elevs = [fetcher.get_elevation(s["lat"], s["lng"]) for s in samples]
    for s_km, e_km in interp_ranges:
        for idx, s in enumerate(samples):
            if s_km <= s["km"] <= e_km:
                raw_elevs[idx] = None
    for pin_km, pin_elev in pins:
        best_idx = min(range(len(samples)), key=lambda idx: abs(samples[idx]["km"] - pin_km))
        raw_elevs[best_idx] = pin_elev
    none_cnt = sum(1 for v in raw_elevs if v is None)
    final_elevs = raw_elevs if args.no_smooth else fill_and_smooth(raw_elevs)

    key_points = []
    for s, e in zip(samples, final_elevs):
        km = s["km"]
        label = "スタート" if km == 0 else ("フィニッシュ" if abs(km - total_km) < 0.01 else f"{km:.1f}km")
        key_points.append({
            "km": km,
            "elevationM": round(e, 1),
            "label": label,
        })

    min_e = round(min(final_elevs))
    max_e = round(max(final_elevs))
    diff_e = max_e - min_e
    asc_m, desc_m = calc_cumulative_elevation(final_elevs)

    print(
        f"[{ev.get('id')}] points={len(key_points)} (tiles={fetcher.tile_requests}, nodata={none_cnt}) | "
        f"min={min_e}m, max={max_e}m, diff={diff_e}m, ascent=+{asc_m}m, descent=-{desc_m}m"
    )

    if args.dry_run:
        for t in [0, 5, 10, 15, 18.8, 20, 21.1, 25, 29.4, 31, 35, 39.4, 42.195]:
            if t <= total_km + 0.01:
                best = min(key_points, key=lambda p: abs(p["km"] - t))
                print(f"  km={best['km']:6.2f}: {best['elevationM']:5.1f}m")
        return

    ev["elevationSummary"] = {
        "minElevationM": min_e,
        "maxElevationM": max_e,
        "elevationDiffM": diff_e,
        "totalAscentM": asc_m,
        "totalDescentM": desc_m,
        "notes": f"国土地理院 標高タイル（dem5a_png / dem_png, 約{args.step_m}m間隔 {len(key_points)}点）より自動算出。累積上昇 +{asc_m}m / 累積下降 -{desc_m}m。",
        "keyPoints": key_points,
    }

    with open(args.event_json, "w", encoding="utf-8") as f:
        json.dump(ev, f, ensure_ascii=False, indent=2)
    print(f"Updated: {args.event_json}")


if __name__ == "__main__":
    main()
