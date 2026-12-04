"""
OSRMバッチルート生成＆距離検証スクリプト

定義JSON形式:
{
  "targetKm": 42.195,
  "segments": [
    { "name": "out_west", "profile": "foot", "points": [["start", 34.69, 135.82], ...] },
    { "name": "in_east", "reverseOffsetFrom": "out_west", "sliceStartIdx": 0, "latOffset": -0.00010, "lngOffset": 0 }
  ]
}
"""
import json
import math
import sys
import urllib.request


def haversine(lat1, lng1, lat2, lng2):
    """2点間の球面距離（km）を算出する。"""
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = math.radians(lat2 - lat1), math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return r * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def osrm_batch(pts, profile="driving"):
    """OSRMルートAPIに複数経由点を一括送信して道路ルートを取得する。"""
    coords = ";".join(f"{lng},{lat}" for _, lat, lng in pts)
    url = f"https://router.project-osrm.org/route/v1/{profile}/{coords}?overview=full&geometries=geojson"
    req = urllib.request.Request(url, headers={"User-Agent": "MarathonViewerOSS-RouteBuilder/1.0"})
    with urllib.request.urlopen(req, timeout=25) as res:
        return json.loads(res.read().decode("utf-8"))["routes"][0]


def main():
    if len(sys.argv) < 3:
        print("Usage: python build_osrm_route.py <spec.json> <out_points.json>")
        sys.exit(1)
    with open(sys.argv[1], "r", encoding="utf-8") as f:
        spec = json.load(f)

    target_km = float(spec.get("targetKm", 42.195))
    cache = {}
    all_raw = []

    for seg in spec["segments"]:
        name = seg["name"]
        if "reverseOffsetFrom" in seg:
            src = cache[seg["reverseOffsetFrom"]]
            start_idx = int(seg.get("sliceStartIdx", 0))
            dlat = float(seg.get("latOffset", 0.0))
            dlng = float(seg.get("lngOffset", 0.0))
            coords = [(lat + dlat, lng + dlng) for (lat, lng) in reversed(src[start_idx:])]
            cache[name] = coords
        else:
            pts = seg["points"]
            profile = seg.get("profile", "driving")
            route = osrm_batch(pts, profile)
            for idx, leg in enumerate(route["legs"]):
                n1, lat1, lng1 = pts[idx]
                n2, lat2, lng2 = pts[idx + 1]
                d = leg["distance"] / 1000.0
                st = haversine(lat1, lng1, lat2, lng2)
                ratio = d / st if st > 0.05 else 1.0
                warn = " [WARN: DETOUR > 1.55]" if ratio > 1.55 and st > 0.2 else ""
                print(f"[{name}] {n1} -> {n2}: {d:.2f}km (str={st:.2f}, x{ratio:.2f}){warn}")
            coords = [(lat, lng) for lng, lat in route["geometry"]["coordinates"]]
            cache[name] = coords

        for pt in cache[name]:
            if not all_raw or haversine(all_raw[-1][0], all_raw[-1][1], pt[0], pt[1]) > 0.004:
                all_raw.append(pt)

    cum = [0.0]
    for i in range(1, len(all_raw)):
        cum.append(cum[-1] + haversine(all_raw[i - 1][0], all_raw[i - 1][1], all_raw[i][0], all_raw[i][1]))
    measured = cum[-1]
    scale = target_km / measured if measured > 0 else 1.0
    out = [
        {"lat": round(lat, 5), "lng": round(lng, 5), "km": round(cum[i] * scale, 3)}
        for i, (lat, lng) in enumerate(all_raw)
    ]
    with open(sys.argv[2], "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False)
    print(f"Done: measured={measured:.3f}km -> scaled={target_km}km, points={len(out)}")


if __name__ == "__main__":
    main()
