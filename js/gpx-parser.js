/**
 * MarathonViewerOSS - GPXパーサー & ルート距離補間ヘルパー
 * GPXファイル(.gpx)からコース座標(lat, lng, km)と標高(elev)を自動計算します。
 */
(function (window) {
  'use strict';

  function haversineKm(lat1, lng1, lat2, lng2) {
    const R = 6371;
    const toRad = (deg) => (deg * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  /**
   * GPX XML文字列をパースし、ポイント配列と標高キーポイントを返す
   */
  function parseGPX(xmlText, targetTotalKm) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(xmlText, 'application/xml');
    const parserErr = doc.querySelector('parsererror');
    if (parserErr) {
      throw new Error('GPXファイルのXML構文が正しくありません');
    }

    let nodes = Array.from(doc.querySelectorAll('trkpt'));
    if (nodes.length === 0) {
      nodes = Array.from(doc.querySelectorAll('rtept'));
    }
    if (nodes.length < 2) {
      throw new Error('GPX内に有効なコース座標（trkpt / rtept）が見つかりません');
    }

    const rawPoints = [];
    let cumKm = 0;

    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      const lat = parseFloat(n.getAttribute('lat'));
      const lng = parseFloat(n.getAttribute('lon'));
      if (Number.isNaN(lat) || Number.isNaN(lng)) continue;

      const eleNode = n.querySelector('ele');
      const elev = eleNode ? parseFloat(eleNode.textContent) : null;

      if (rawPoints.length > 0) {
        const prev = rawPoints[rawPoints.length - 1];
        cumKm += haversineKm(prev.lat, prev.lng, lat, lng);
      }

      rawPoints.push({
        lat: Number(lat.toFixed(6)),
        lng: Number(lng.toFixed(6)),
        km: Number(cumKm.toFixed(3)),
        elev: elev !== null && !Number.isNaN(elev) ? Number(elev.toFixed(1)) : null
      });
    }

    if (rawPoints.length < 2) {
      throw new Error('有効な緯度経度ポイントが2点未満です');
    }

    // 公称距離（例: 42.195km）が指定されていればkmをスケーリングして整合させる
    const measuredKm = rawPoints[rawPoints.length - 1].km;
    if (targetTotalKm && measuredKm > 0) {
      const scale = targetTotalKm / measuredKm;
      rawPoints.forEach((p) => {
        p.km = Number((p.km * scale).toFixed(3));
      });
    }

    // 間引き（描画負荷対策：最大1,500点程度に軽量化）
    const maxPts = 1500;
    let points = rawPoints;
    if (rawPoints.length > maxPts) {
      const step = Math.ceil(rawPoints.length / maxPts);
      points = rawPoints.filter((_, idx) => idx === 0 || idx === rawPoints.length - 1 || idx % step === 0);
    }

    // 標高キーポイント抽出（約40〜60点）
    const hasElev = points.some((p) => p.elev !== null);
    const keyPoints = [];
    if (hasElev) {
      const elevStep = Math.max(1, Math.floor(points.length / 50));
      points.forEach((p, idx) => {
        if ((idx === 0 || idx === points.length - 1 || idx % elevStep === 0) && p.elev !== null) {
          keyPoints.push({
            km: p.km,
            elevationM: p.elev,
            label: `${p.km.toFixed(1)}km`
          });
        }
      });
    }

    return {
      points: points.map(({ lat, lng, km }) => ({ lat, lng, km })),
      elevationKeyPoints: keyPoints,
      measuredTotalKm: Number(measuredKm.toFixed(2)),
      pointCount: points.length
    };
  }

  /**
   * 任意のイベントルート配列から、指定km地点の座標 [lat, lng] を補間算出する
   */
  function getRoutePointsFromEvent(ev) {
    if (!ev || !ev.route) return [];
    const pts = ev.route.points || ev.route.waypoints || [];
    if (pts.length === 0) return [];

    // すでにkmが揃っていればそれを使う。未計算のものがあれば距離計算
    const result = [];
    let cumKm = 0;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (typeof p.km === 'number' && !Number.isNaN(p.km)) {
        cumKm = p.km;
      } else if (i > 0) {
        cumKm += haversineKm(pts[i - 1].lat, pts[i - 1].lng, p.lat, p.lng);
      }
      result.push({ lat: p.lat, lng: p.lng, km: cumKm });
    }
    return result;
  }

  function interpolateLatLngAtKm(routePts, targetKm) {
    if (!routePts || routePts.length === 0) return null;
    if (targetKm === null || targetKm === undefined || Number.isNaN(targetKm)) return null;
    if (targetKm <= routePts[0].km) return [routePts[0].lat, routePts[0].lng];
    const last = routePts[routePts.length - 1];
    if (targetKm >= last.km) return [last.lat, last.lng];

    for (let i = 0; i < routePts.length - 1; i++) {
      const p1 = routePts[i];
      const p2 = routePts[i + 1];
      if (targetKm >= p1.km && targetKm <= p2.km) {
        const span = p2.km - p1.km;
        const ratio = span > 0 ? (targetKm - p1.km) / span : 0;
        return [
          p1.lat + (p2.lat - p1.lat) * ratio,
          p1.lng + (p2.lng - p1.lng) * ratio
        ];
      }
    }
    return [last.lat, last.lng];
  }

  /**
   * 地図上の任意座標 (lat, lng) からコースルート上の最近傍地点 (km, lat, lng, distKm) を算出
   */
  function findNearestKmOnRoute(routePts, lat, lng) {
    if (!routePts || routePts.length === 0) return null;
    if (typeof lat !== 'number' || typeof lng !== 'number' || Number.isNaN(lat) || Number.isNaN(lng)) return null;
    if (routePts.length === 1) {
      const p = routePts[0];
      return { km: p.km, lat: p.lat, lng: p.lng, distKm: haversineKm(lat, lng, p.lat, p.lng) };
    }

    const cosLat = Math.cos((lat * Math.PI) / 180) || 1;
    let bestSq = Infinity;
    let bestKm = routePts[0].km;
    let bestLat = routePts[0].lat;
    let bestLng = routePts[0].lng;

    for (let i = 0; i < routePts.length - 1; i++) {
      const a = routePts[i];
      const b = routePts[i + 1];
      const ax = a.lng * cosLat;
      const ay = a.lat;
      const bx = b.lng * cosLat;
      const by = b.lat;
      const px = lng * cosLat;
      const py = lat;

      const dx = bx - ax;
      const dy = by - ay;
      const lenSq = dx * dx + dy * dy;
      let t = lenSq > 0 ? ((px - ax) * dx + (py - ay) * dy) / lenSq : 0;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;

      const projX = ax + dx * t;
      const projY = ay + dy * t;
      const dSq = (px - projX) * (px - projX) + (py - projY) * (py - projY);

      if (dSq < bestSq) {
        bestSq = dSq;
        bestLat = a.lat + (b.lat - a.lat) * t;
        bestLng = a.lng + (b.lng - a.lng) * t;
        bestKm = a.km + (b.km - a.km) * t;
      }
    }

    return {
      km: bestKm,
      lat: bestLat,
      lng: bestLng,
      distKm: haversineKm(lat, lng, bestLat, bestLng)
    };
  }

  window.MarathonGeoHelper = {
    haversineKm,
    parseGPX,
    getRoutePointsFromEvent,
    interpolateLatLngAtKm,
    findNearestKmOnRoute
  };
})(window);
