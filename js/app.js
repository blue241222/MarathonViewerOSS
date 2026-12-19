/**
 * MarathonViewerOSS - 汎用マラソンコース・エイド・リプレイビューア メインロジック
 */
(function () {
  'use strict';

  const Geo = window.MarathonGeoHelper;
  const Ouen = window.MarathonOuenHelper;
  const Mascot = window.MarathonMascotHelper;

  const TILE_DEFS = {
    gsi_pale: {
      url: 'https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png',
      attr: '&copy; 国土地理院'
    },
    gsi_photo: {
      url: 'https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg',
      attr: '&copy; 国土地理院'
    },
    osm: {
      url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
      attr: '&copy; OpenStreetMap contributors'
    }
  };

  const initialBundle = Array.isArray(window.MARATHON_EVENTS) ? JSON.parse(JSON.stringify(window.MARATHON_EVENTS)) : [];
  const initialIndex = Array.isArray(window.MARATHON_EVENTS_INDEX)
    ? JSON.parse(JSON.stringify(window.MARATHON_EVENTS_INDEX))
    : initialBundle.map((ev) => ({
        id: ev.id,
        name: ev.name,
        englishName: ev.englishName || '',
        date: ev.date,
        prefecture: ev.prefecture || '',
        city: ev.city || '',
        distanceKm: ev.distanceKm,
        startTime: ev.startTime,
        ouenNaviSupported: Boolean(ev.ouenNaviSupported)
      }));

  function getLocalTodayStr() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function sortEventsByNearestDate(events) {
    const today = getLocalTodayStr();
    return events.slice().sort((a, b) => {
      const da = a.date || '';
      const db = b.date || '';
      const aUpcoming = da >= today;
      const bUpcoming = db >= today;
      if (aUpcoming !== bUpcoming) return aUpcoming ? -1 : 1;
      if (aUpcoming) {
        if (da !== db) return da < db ? -1 : 1;
        const ta = a.startTime || '';
        const tb = b.startTime || '';
        if (ta !== tb) return ta < tb ? -1 : 1;
      } else {
        if (da !== db) return da > db ? -1 : 1;
        const ta = a.startTime || '';
        const tb = b.startTime || '';
        if (ta !== tb) return ta > tb ? -1 : 1;
      }
      return (a.id || '').localeCompare(b.id || '');
    });
  }

  const initialCache = {};
  initialBundle.forEach((ev) => {
    initialCache[ev.id] = ev;
  });

  const state = {
    eventIndex: sortEventsByNearestDate(initialIndex),
    eventCache: initialCache,
    filters: {
      prefecture: '',
      keyword: ''
    },
    currentEventId: null,
    activePhase: 'pre',
    activeTab: 'map',
    lastPostTab: 'replay',
    sideTab: 'spots',
    pacerSubTab: 'gates',
    currentTile: 'gsi_pale',
    spotFilter: 'all',
    runners: [],
    courseSim: {
      running: false,
      km: 0,
      speed: 1.0,
      rafId: null,
      lastTs: null,
      phase: 0
    },
    replay: {
      playing: false,
      elapsedSec: 0,
      maxSec: 21600,
      speed: 300,
      rafId: null,
      lastFrameTs: null,
      prevRanks: {},
      overtakeLogs: [],
      animPhase: 0.75,
      focusKm: null,
      zoom: { mode: 'pack', span: 5 },
      view: { ready: false, center: 8, span: 12, maxEle: 40 }
    },
    maps: {
      course: null,
      courseTileLayer: null,
      courseRouteLayer: null,
      courseMarkersLayer: null,
      courseMarkerById: {},
      courseHoverMarker: null,
      replay: null,
      replayTileLayer: null,
      replayRouteLayer: null,
      replayRunnersLayer: null,
      replayRunnerMarkers: {},
      routeBounds: null,
      centerFallback: null
    },
    courseHover: {
      km: null,
      pinned: false,
      routePts: [],
      spots: [],
      svgMeta: null
    },
    pacer: {
      targetTimeSec: 14340, // 3:59:00 (サブ4)
      startLossMin: 0,
      strategy: 'even',
      customName: '',
      lastPlan: null
    }
  };

  const dom = {};

  function $(id) {
    return document.getElementById(id);
  }

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getCurrentEvent() {
    if (state.currentEventId && state.eventCache[state.currentEventId]) {
      return state.eventCache[state.currentEventId];
    }
    return null;
  }

  function getRunnerStorageKey(eventId) {
    return `marathon_oss_runners_${eventId}_v1`;
  }

  function loadRunnersForEvent(ev) {
    if (!ev) return [];
    let list = null;
    try {
      const saved = localStorage.getItem(getRunnerStorageKey(ev.id));
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          list = parsed;
        }
      }
    } catch (e) {
      // localStorage無効時はフォールバック
    }
    if (!list) {
      list = JSON.parse(JSON.stringify(ev.sampleRunners || []));
    }
    return list.map((r, idx) => ({
      ...r,
      selected: r.selected !== false,
      mascot: Mascot ? Mascot.resolveMascotId(r, ev.id, idx) : (r.mascot || 'rabbit')
    }));
  }

  function getRunnerMascotId(runner, idx) {
    const ev = getCurrentEvent();
    return Mascot ? Mascot.resolveMascotId(runner, ev?.id, idx) : (runner?.mascot || 'rabbit');
  }

  function getShortRunnerName(name) {
    const raw = String(name || '');
    const stripped = raw.replace(/[（(][^）)]*[）)]/g, '').trim();
    const base = stripped || raw;
    return base.length > 9 ? base.slice(0, 8) + '…' : base;
  }

  function saveRunnersForEvent(ev) {
    if (!ev) return;
    try {
      localStorage.setItem(getRunnerStorageKey(ev.id), JSON.stringify(state.runners));
    } catch (e) {
      // ignore storage quota errors
    }
  }

  function getSelectedRunners() {
    return state.runners.filter((r) => r.selected !== false);
  }

  function calcMaxReplayTime(ev) {
    const times = [];
    getSelectedRunners().forEach((r) => {
      if (r.splits && typeof r.splits.finish === 'number') times.push(r.splits.finish);
    });
    const limitSec = (ev?.timeLimitMinutes || 360) * 60;
    const maxFinish = times.length > 0 ? Math.max(...times) : limitSec;
    return Math.max(3600, Math.min(limitSec + 1800, Math.ceil(maxFinish / 300) * 300));
  }

  // ========================================================
  // コース・スポット統合データ生成（距離から座標自動補間）
  // ========================================================
  function buildUnifiedSpots(ev) {
    const routePts = Geo.getRoutePointsFromEvent(ev);
    const items = [];

    (ev.aidStations || []).forEach((aid) => {
      let lat = aid.lat;
      let lng = aid.lng;
      if ((lat === undefined || lng === undefined || lat === null || lng === null) && typeof aid.distanceKm === 'number') {
        const pos = Geo.interpolateLatLngAtKm(routePts, aid.distanceKm);
        if (pos) {
          lat = pos[0];
          lng = pos[1];
        }
      }
      items.push({
        uid: `aid_${aid.id || aid.name}`,
        type: 'aid',
        icon: aid.isSpecial ? '🍱' : '🥤',
        badgeLabel: aid.isSpecial ? '給食エイド' : '給水所',
        name: aid.name,
        distanceKm: aid.distanceKm,
        lat,
        lng,
        foods: aid.items || [],
        desc: aid.note || ''
      });
    });

    (ev.gates || []).forEach((g) => {
      let lat = g.lat;
      let lng = g.lng;
      if ((lat === undefined || lng === undefined || lat === null || lng === null) && typeof g.distanceKm === 'number') {
        const pos = Geo.interpolateLatLngAtKm(routePts, g.distanceKm);
        if (pos) {
          lat = pos[0];
          lng = pos[1];
        }
      }
      items.push({
        uid: `gate_${g.gateNo}`,
        type: 'gate',
        icon: '⏱️',
        badgeLabel: '関門',
        name: `${g.name}（${g.location}）`,
        distanceKm: g.distanceKm,
        lat,
        lng,
        closingTime: g.closingTime,
        desc: `閉鎖時刻 ${g.closingTime}${g.intervalKm ? ` / 区間 ${g.intervalKm}km` : ''}`
      });
    });

    items.sort((a, b) => {
      const da = typeof a.distanceKm === 'number' ? a.distanceKm : 999;
      const db = typeof b.distanceKm === 'number' ? b.distanceKm : 999;
      return da - db;
    });
    return items;
  }

  // ========================================================
  // Leaflet 地図初期化 ＆ 更新
  // ========================================================
  function initMaps() {
    if (typeof L === 'undefined') return;

    const tileCfg = TILE_DEFS[state.currentTile];

    state.maps.course = L.map('course-map', { zoomControl: true }).setView([34.648, 135.83], 12);
    state.maps.courseTileLayer = L.tileLayer(tileCfg.url, { attribution: tileCfg.attr, maxZoom: 18 }).addTo(state.maps.course);
    state.maps.courseRouteLayer = L.layerGroup().addTo(state.maps.course);
    state.maps.courseMarkersLayer = L.layerGroup().addTo(state.maps.course);

    state.maps.replay = L.map('replay-map', { zoomControl: true }).setView([34.648, 135.83], 12);
    state.maps.replayTileLayer = L.tileLayer(tileCfg.url, { attribution: tileCfg.attr, maxZoom: 18 }).addTo(state.maps.replay);
    state.maps.replayRouteLayer = L.layerGroup().addTo(state.maps.replay);
    state.maps.replayRunnersLayer = L.layerGroup().addTo(state.maps.replay);
  }

  function switchMapTile(tileKey) {
    if (!TILE_DEFS[tileKey]) return;
    state.currentTile = tileKey;
    const cfg = TILE_DEFS[tileKey];

    document.querySelectorAll('#map-tile-buttons .chip-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tile === tileKey);
    });

    if (state.maps.course && state.maps.courseTileLayer) {
      state.maps.course.removeLayer(state.maps.courseTileLayer);
      state.maps.courseTileLayer = L.tileLayer(cfg.url, { attribution: cfg.attr, maxZoom: 18 }).addTo(state.maps.course);
    }
    if (state.maps.replay && state.maps.replayTileLayer) {
      state.maps.replay.removeLayer(state.maps.replayTileLayer);
      state.maps.replayTileLayer = L.tileLayer(cfg.url, { attribution: cfg.attr, maxZoom: 18 }).addTo(state.maps.replay);
    }
  }

  function renderCourseMapAndList() {
    const ev = getCurrentEvent();
    if (!ev) return;

    const routePts = Geo.getRoutePointsFromEvent(ev);
    const latlngs = routePts.map((p) => [p.lat, p.lng]);

    // ルート警告・案内バナー
    if (ev.route?.sourceType === 'waypoints') {
      dom.courseNotice.style.display = 'block';
      dom.courseNotice.innerHTML =
        `ℹ️ <strong>${escapeHtml(ev.name)}</strong> は主要通過拠点（${routePts.length}点）をベースに表示中です。詳細道路線・細かな高低差を出すには、上部の「📂 GPX読込」からコースGPXを読み込めます。`;
    } else {
      dom.courseNotice.style.display = 'none';
    }

    // 地図ルート描画（course-map & replay-map 両方）
    state.courseHover.routePts = routePts;
    state.courseHover.pinned = false;
    state.courseHover.km = null;
    if (state.maps.course && state.maps.courseHoverMarker) {
      state.maps.course.removeLayer(state.maps.courseHoverMarker);
      state.maps.courseHoverMarker = null;
    }

    if (state.maps.course && state.maps.replay) {
      state.maps.courseRouteLayer.clearLayers();
      state.maps.replayRouteLayer.clearLayers();

      if (latlngs.length >= 2) {
        const isWaypointOnly = ev.route?.sourceType === 'waypoints';
        const lineOpts = {
          color: '#2563eb',
          weight: isWaypointOnly ? 3 : 5,
          opacity: 0.85,
          dashArray: isWaypointOnly ? '6 6' : null
        };
        const poly1 = L.polyline(latlngs, lineOpts).addTo(state.maps.courseRouteLayer);
        L.polyline(latlngs, lineOpts).addTo(state.maps.replayRouteLayer);

        // 地図 ⇔ 高低差グラフ ホバー連動用の広め透明ヒットライン
        const hitPoly = L.polyline(latlngs, {
          color: '#2563eb',
          weight: 24,
          opacity: 0,
          interactive: true
        }).addTo(state.maps.courseRouteLayer);

        hitPoly.on('mousemove', (e) => {
          if (state.courseHover.pinned) return;
          const nearest = Geo.findNearestKmOnRoute(state.courseHover.routePts, e.latlng.lat, e.latlng.lng);
          if (nearest) updateCourseHoverAtKm(nearest.km, 'map');
        });
        hitPoly.on('mouseout', () => {
          if (!state.courseHover.pinned) clearCourseHover();
        });
        hitPoly.on('click', (e) => {
          const nearest = Geo.findNearestKmOnRoute(state.courseHover.routePts, e.latlng.lat, e.latlng.lng);
          if (nearest) {
            state.courseHover.pinned = true;
            updateCourseHoverAtKm(nearest.km, 'map');
          }
        });

        // Start / Goal マーカー
        const startIcon = L.divIcon({
          className: 'custom-div-icon',
          html: '<div style="background:#059669;color:#fff;font-weight:800;font-size:11px;padding:2px 6px;border-radius:6px;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,0.3);white-space:nowrap;">START</div>',
          iconSize: [48, 22],
          iconAnchor: [24, 11]
        });
        L.marker(latlngs[0], { icon: startIcon }).addTo(state.maps.courseRouteLayer);
        L.marker(latlngs[0], { icon: startIcon }).addTo(state.maps.replayRouteLayer);

        const bounds = poly1.getBounds();
        state.maps.routeBounds = bounds;
        state.maps.centerFallback = null;
        if (state.activeTab === 'map') {
          state.maps.course.fitBounds(bounds, { padding: [24, 24] });
        }
        if (state.activeTab === 'replay') {
          state.maps.replay.fitBounds(bounds, { padding: [24, 24] });
        }
      } else if (ev.mapConfig?.center) {
        state.maps.routeBounds = null;
        state.maps.centerFallback = { center: ev.mapConfig.center, zoom: ev.mapConfig.zoom || 12 };
        if (state.activeTab === 'map') {
          state.maps.course.setView(ev.mapConfig.center, ev.mapConfig.zoom || 12);
        }
        if (state.activeTab === 'replay') {
          state.maps.replay.setView(ev.mapConfig.center, ev.mapConfig.zoom || 12);
        }
      }
    }

    // スポット抽出＆フィルタリング
    const allSpots = buildUnifiedSpots(ev);
    state.courseHover.spots = allSpots;
    const filtered = state.spotFilter === 'all'
      ? allSpots
      : allSpots.filter((s) => s.type === state.spotFilter);

    dom.spotCountBadge.textContent = `${filtered.length}件`;

    // ピン配置
    if (state.maps.course) {
      state.maps.courseMarkersLayer.clearLayers();
      state.maps.courseMarkerById = {};
      filtered.forEach((sp) => {
        if (typeof sp.lat !== 'number' || typeof sp.lng !== 'number') return;
        const bg =
          sp.type === 'aid' ? '#0284c7' :
          sp.type === 'gate' ? '#dc2626' :
          sp.type === 'medical' ? '#059669' : '#64748b';
        const markerIcon = L.divIcon({
          className: 'custom-pin',
          html: `<div style="background:${bg};color:#fff;width:24px;height:24px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:13px;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,0.35);">${sp.icon}</div>`,
          iconSize: [24, 24],
          iconAnchor: [12, 12]
        });
        const distLabel = typeof sp.distanceKm === 'number' ? `${sp.distanceKm} km` : '距離未定';
        const popupHtml = `
          <div style="min-width:180px;font-size:12px;">
            <div style="font-weight:700;margin-bottom:4px;">${sp.icon} ${escapeHtml(sp.name)}</div>
            <div style="color:#2563eb;font-weight:700;margin-bottom:4px;">地点: ${escapeHtml(distLabel)}</div>
            ${sp.foods && sp.foods.length ? `<div style="margin-bottom:4px;">提供: ${escapeHtml(sp.foods.join('・'))}</div>` : ''}
            ${sp.desc ? `<div style="color:#475569;">${escapeHtml(sp.desc)}</div>` : ''}
          </div>
        `;
        const marker = L.marker([sp.lat, sp.lng], { icon: markerIcon })
          .bindPopup(popupHtml)
          .addTo(state.maps.courseMarkersLayer);
        if (typeof sp.distanceKm === 'number') {
          marker.on('mouseover', () => {
            if (!state.courseHover.pinned) updateCourseHoverAtKm(sp.distanceKm, 'marker');
          });
          marker.on('mouseout', () => {
            if (!state.courseHover.pinned) clearCourseHover();
          });
        }
        state.maps.courseMarkerById[sp.uid] = marker;
      });
    }

    // リスト描画
    dom.spotList.innerHTML = filtered.map((sp) => {
      const distStr = typeof sp.distanceKm === 'number' ? `${sp.distanceKm} km` : '会場/コース上';
      const foodsHtml = (sp.foods || []).map((f) => `<span class="food-tag">${escapeHtml(f)}</span>`).join('');
      const gateHtml = sp.closingTime ? `<span class="gate-tag">閉鎖 ${escapeHtml(sp.closingTime)}</span>` : '';
      return `
        <div class="spot-item" data-uid="${escapeHtml(sp.uid)}">
          <div class="spot-item-top">
            <span class="spot-name">${sp.icon} ${escapeHtml(sp.name)}</span>
            <span class="spot-dist">${escapeHtml(distStr)}</span>
          </div>
          ${sp.desc ? `<div class="spot-desc">${escapeHtml(sp.desc)}</div>` : ''}
          ${(foodsHtml || gateHtml) ? `<div class="spot-tags">${gateHtml}${foodsHtml}</div>` : ''}
        </div>
      `;
    }).join('');

    dom.spotList.querySelectorAll('.spot-item').forEach((el) => {
      const spotObj = filtered.find((s) => s.uid === el.dataset.uid);
      el.addEventListener('mouseenter', () => {
        if (!state.courseHover.pinned && spotObj && typeof spotObj.distanceKm === 'number') {
          updateCourseHoverAtKm(spotObj.distanceKm, 'list');
        }
      });
      el.addEventListener('mouseleave', () => {
        if (!state.courseHover.pinned) clearCourseHover();
      });
      el.addEventListener('click', () => {
        const marker = state.maps.courseMarkerById[el.dataset.uid];
        if (marker && state.maps.course) {
          state.maps.course.setView(marker.getLatLng(), Math.max(state.maps.course.getZoom(), 14), { animate: true });
          marker.openPopup();
        }
        if (spotObj && typeof spotObj.distanceKm === 'number') {
          state.courseHover.pinned = true;
          updateCourseHoverAtKm(spotObj.distanceKm, 'list');
        }
      });
    });
  }

  // ========================================================
  // 高低差プロファイル SVG描画
  // ========================================================
  function getElevationAtKm(ev, targetKm) {
    const pts = ev.elevationSummary?.keyPoints || [];
    if (pts.length === 0) return 0;
    if (targetKm <= pts[0].km) return pts[0].elevationM;
    if (targetKm >= pts[pts.length - 1].km) return pts[pts.length - 1].elevationM;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      if (targetKm >= a.km && targetKm <= b.km) {
        const ratio = b.km - a.km > 0 ? (targetKm - a.km) / (b.km - a.km) : 0;
        return a.elevationM + (b.elevationM - a.elevationM) * ratio;
      }
    }
    return pts[0].elevationM;
  }

  // 滑らかな標高（コサイン補間）: コース進捗シミュレーターの丘・橋の表現用
  function smoothElevationAtKm(ev, targetKm) {
    const pts = ev.elevationSummary?.keyPoints || [];
    if (pts.length === 0) return 0;
    if (targetKm <= pts[0].km) return pts[0].elevationM;
    if (targetKm >= pts[pts.length - 1].km) return pts[pts.length - 1].elevationM;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      if (targetKm >= a.km && targetKm <= b.km) {
        const t = b.km - a.km > 0 ? (targetKm - a.km) / (b.km - a.km) : 0;
        const s = (1 - Math.cos(Math.PI * t)) / 2;
        return a.elevationM + (b.elevationM - a.elevationM) * s;
      }
    }
    return pts[0].elevationM;
  }

  function slopeColor(pct) {
    if (pct > 3) return '#ef4444';
    if (pct > 1.2) return '#f97316';
    if (pct < -1.2) return '#38bdf8';
    return '#22c55e';
  }

  // ========================================================
  // コース進捗シミュレーター（海峡シミュレーター型・関節可動ランナー）
  // ========================================================
  function renderTrackSimulator(targetEl, ev, ranked) {
    if (!targetEl || !ev) return;

    const total = ev.distanceKm || 42.195;
    const W = Math.max(320, Math.min(1160, (targetEl.clientWidth || 920)));
    const H = 400;
    const padL = 48;
    const padR = 18;
    const trackW = W - padL - padR;
    const groundY = H - 68;
    const terrainTopY = 128;
    const clamp = (val, lo, hi) => Math.max(lo, Math.min(hi, val));

    if (state.replay.playing) {
      state.replay.animPhase = performance.now() / 105;
    }
    const nowSec = performance.now() / 1000;

    // ズーム範囲の決定
    const dists = ranked.map((r) => clamp(r.km, 0, total));
    const minD = dists.length ? Math.min(...dists) : 0;
    const maxD = dists.length ? Math.max(...dists) : 0;
    let tSpan;
    let tCenter;
    if (state.replay.zoom.mode === 'full') {
      tSpan = total;
      tCenter = total / 2;
    } else if (state.replay.zoom.mode === 'event') {
      tSpan = state.replay.zoom.span;
      tCenter = state.replay.focusKm !== null ? state.replay.focusKm : (minD + maxD) / 2;
    } else {
      tSpan = Math.max(3, (maxD - minD) * 1.45 + 1.4);
      tCenter = (minD + maxD) / 2;
    }
    tSpan = Math.min(total, tSpan);
    tCenter = clamp(tCenter, tSpan / 2, total - tSpan / 2);

    const v = state.replay.view;
    const k = state.replay.playing && v.ready ? 0.14 : 1;
    v.center = v.ready ? v.center + (tCenter - v.center) * k : tCenter;
    v.span = v.ready ? v.span + (tSpan - v.span) * k : tSpan;
    const vStart = clamp(v.center - v.span / 2, 0, total - v.span);
    const vEnd = vStart + v.span;
    const xOf = (km) => padL + ((km - vStart) / v.span) * trackW;

    // 標高サンプル
    const N = 180;
    const samples = [];
    let minWin = Infinity;
    let maxWin = -Infinity;
    for (let i = 0; i <= N; i++) {
      const km = vStart + (i / N) * v.span;
      const e = smoothElevationAtKm(ev, km);
      samples.push({ km, e });
      if (e < minWin) minWin = e;
      if (e > maxWin) maxWin = e;
    }
    const baseEle = Math.max(0, Math.floor(Math.min(minWin, ev.elevationSummary?.minElevationM ?? 0) / 5) * 5);
    const fullMaxEle = ev.elevationSummary?.maxElevationM ?? maxWin;
    const targetSpanEle = state.replay.zoom.mode === 'full'
      ? Math.max(16, (fullMaxEle - baseEle) * 1.18)
      : Math.max(14, (maxWin - baseEle) * 1.25);
    v.maxEle = v.ready ? v.maxEle + (targetSpanEle - v.maxEle) * k : targetSpanEle;
    v.ready = true;
    const eleY = (e) => groundY - (Math.max(0, e - baseEle) / v.maxEle) * (groundY - terrainTopY);

    let svg = `<svg viewBox="0 0 ${W} ${H}" width="100%" style="display:block;height:auto;">`;
    svg += `
      <defs>
        <linearGradient id="mvSky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#7dd3fc"/><stop offset="100%" stop-color="#e0f2fe"/>
        </linearGradient>
        <linearGradient id="mvHill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#2dd4bf"/><stop offset="100%" stop-color="#0f766e"/>
        </linearGradient>
        <linearGradient id="mvBase" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#0284c7"/><stop offset="100%" stop-color="#0c4a6e"/>
        </linearGradient>
      </defs>
      <rect x="0" y="0" width="${W}" height="${groundY}" fill="url(#mvSky)"/>
      <rect x="0" y="${groundY}" width="${W}" height="${H - groundY}" fill="url(#mvBase)"/>
      <circle cx="${W - 64}" cy="40" r="19" fill="#fde68a" opacity="0.95"/>
      <circle cx="${W - 64}" cy="40" r="30" fill="#fde68a" opacity="0.28"/>`;

    // 雲（ゆっくり流れる）
    for (let i = 0; i < 3; i++) {
      const cx = ((i * 320 + nowSec * 6) % (W + 240)) - 120;
      const cy = 28 + i * 22;
      svg += `<g opacity="0.8" fill="#ffffff"><ellipse cx="${cx.toFixed(1)}" cy="${cy}" rx="34" ry="8"/><ellipse cx="${(cx + 20).toFixed(1)}" cy="${cy - 6}" rx="22" ry="8"/></g>`;
    }

    // 遠景の山（パララックス）
    const off = vStart * 36;
    [
      { base: 92, a1: 30, a2: 14, f1: 150, f2: 57, col: '#a5c8e4', op: 0.72 },
      { base: 58, a1: 22, a2: 10, f1: 110, f2: 41, col: '#86b3d6', op: 0.84 }
    ].forEach((m) => {
      let d = `M 0 ${groundY}`;
      for (let x = 0; x <= W; x += 20) {
        const y = groundY - m.base - m.a1 * Math.sin((x + off) / m.f1) - m.a2 * Math.sin((x + off) / m.f2 + 1.3);
        d += ` L ${x} ${y.toFixed(1)}`;
      }
      d += ` L ${W} ${groundY} Z`;
      svg += `<path d="${d}" fill="${m.col}" opacity="${m.op}"/>`;
    });

    // 標高グリッド
    const eStep = v.maxEle > 160 ? 50 : (v.maxEle > 70 ? 20 : (v.maxEle > 32 ? 10 : (v.maxEle > 16 ? 5 : 2)));
    for (let e = baseEle + eStep; e < baseEle + v.maxEle; e += eStep) {
      const y = eleY(e);
      svg += `
        <line x1="${padL}" y1="${y.toFixed(1)}" x2="${padL + trackW}" y2="${y.toFixed(1)}" stroke="rgba(15,23,42,0.16)" stroke-dasharray="4,4"/>
        <text x="${padL - 6}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="#0f172a" font-size="10.5" font-weight="700">${Math.round(e)}m</text>`;
    }

    // 丘の塗り＋舗装路＋勾配色
    let area = `M ${padL} ${groundY}`;
    let ridge = '';
    samples.forEach((s, i) => {
      const x = padL + (i / N) * trackW;
      const y = eleY(s.e);
      area += ` L ${x.toFixed(1)} ${y.toFixed(1)}`;
      ridge += `${i === 0 ? 'M' : ' L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
    });
    area += ` L ${padL + trackW} ${groundY} Z`;
    svg += `<path d="${area}" fill="url(#mvHill)"/>`;
    svg += `<path d="${ridge}" fill="none" stroke="#0f172a" stroke-width="9" stroke-linecap="round" stroke-linejoin="round" opacity="0.86"/>`;

    for (let i = 0; i < N; i++) {
      const a = samples[i];
      const b = samples[i + 1];
      const pct = ((b.e - a.e) / Math.max(1, (b.km - a.km) * 1000)) * 100;
      const x1 = padL + (i / N) * trackW;
      const x2 = padL + ((i + 1) / N) * trackW;
      svg += `<line x1="${x1.toFixed(1)}" y1="${eleY(a.e).toFixed(1)}" x2="${x2.toFixed(1)}" y2="${eleY(b.e).toFixed(1)}" stroke="${slopeColor(pct)}" stroke-width="5"/>`;
    }

    // kmメモリ
    const kmStep = v.span <= 3 ? 0.5 : (v.span <= 7 ? 1 : (v.span <= 14 ? 2 : 5));
    for (let km = Math.ceil(vStart / kmStep) * kmStep; km <= vEnd + 1e-6; km += kmStep) {
      const x = xOf(km);
      const label = Number.isInteger(km) ? `${km}km` : `${km.toFixed(1)}km`;
      svg += `
        <line x1="${x.toFixed(1)}" y1="${(eleY(smoothElevationAtKm(ev, km)) + 5).toFixed(1)}" x2="${x.toFixed(1)}" y2="${groundY}" stroke="rgba(255,255,255,0.18)"/>
        <line x1="${x.toFixed(1)}" y1="${groundY}" x2="${x.toFixed(1)}" y2="${groundY + 6}" stroke="#e0f2fe" stroke-width="1.5"/>
        <text x="${x.toFixed(1)}" y="${groundY + 20}" text-anchor="middle" fill="#e0f2fe" font-size="10.5" font-weight="700">${label}</text>`;
    }

    // 水面・ベースラインの波
    let wave = `M ${padL} ${groundY + 5}`;
    for (let x = padL; x <= padL + trackW; x += 10) {
      wave += ` L ${x} ${(groundY + 5 + 2.2 * Math.sin((x + nowSec * 40) / 16)).toFixed(1)}`;
    }
    svg += `<path d="${wave}" fill="none" stroke="rgba(224,242,254,0.5)" stroke-width="1.4"/>`;

    // 主要チェックポイント（Start / Half / Goal / 5km毎）
    [
      { km: 0, label: 'Start', edge: true },
      { km: 5, label: '5k', edge: false },
      { km: 10, label: '10k', edge: false },
      { km: 15, label: '15k', edge: false },
      { km: 20, label: '20k', edge: false },
      { km: 21.0975, label: 'Half', edge: true },
      { km: 25, label: '25k', edge: false },
      { km: 30, label: '30k', edge: false },
      { km: 35, label: '35k', edge: false },
      { km: 40, label: '40k', edge: false },
      { km: total, label: 'Goal', edge: true }
    ].forEach((cp) => {
      if (cp.km < vStart || cp.km > vEnd || cp.km > total) return;
      const cx = xOf(cp.km);
      const cy = eleY(smoothElevationAtKm(ev, cp.km));
      svg += `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${cp.edge ? 6 : 4}" fill="${cp.edge ? '#ef4444' : '#ffffff'}" stroke="#0f172a" stroke-width="1.8"/>`;
      if (cp.edge) {
        svg += `<text x="${cx.toFixed(1)}" y="${groundY + 38}" text-anchor="middle" fill="#fde68a" font-size="10.5" font-weight="800">${cp.label}</text>`;
      }
    });

    // ランナーの分類（画面内 / 左外 / 右外）
    const vis = [];
    const leftOut = [];
    const rightOut = [];
    ranked.forEach((item, idx) => {
      const d = clamp(item.km, 0, total);
      const rank = idx + 1;
      if (d < vStart - 0.001) leftOut.push({ item, rank, gap: vStart - d });
      else if (d > vEnd + 0.001) rightOut.push({ item, rank, gap: d - vEnd });
      else vis.push({ item, rank, d, idx });
    });
    vis.sort((a, b) => a.d - b.d);

    const figs = [];
    vis.forEach((o) => {
      const x = xOf(o.d);
      const y = eleY(smoothElevationAtKm(ev, o.d));
      const d2 = Math.min(total, o.d + 0.05);
      const x2 = xOf(d2);
      const y2 = eleY(smoothElevationAtKm(ev, d2));
      const ang = d2 > o.d ? clamp(Math.atan2(y2 - y, x2 - x), -0.55, 0.55) : 0;
      const slopePct = d2 > o.d
        ? ((smoothElevationAtKm(ev, d2) - smoothElevationAtKm(ev, o.d)) / ((d2 - o.d) * 1000)) * 100
        : 0;
      const lean = 0.28 + (-ang) * 0.45;
      const pose = o.item.finished ? 'finish' : (state.replay.elapsedSec <= 0 ? 'stand' : 'run');
      const ph = state.replay.animPhase + o.idx * 0.9;
      const styleId = getRunnerMascotId(o.item.runner, o.idx);
      figs.push({ ...o, x, y, slopePct });

      if (Mascot && typeof Mascot.renderRunnerFigureGroup === 'function') {
        svg += `<g transform="translate(${x.toFixed(1)}, ${y.toFixed(1)}) rotate(${(ang * 57.3).toFixed(1)}) scale(1.25)">${Mascot.renderRunnerFigureGroup(styleId, o.item.runner.color, ph, lean, pose)}</g>`;
      }
    });

    // ラベル（重なり回避）
    const placed = [];
    const hit = (r) => placed.some((p) => !(r.x2 < p.x1 || r.x1 > p.x2 || r.y2 < p.y1 || r.y1 > p.y2));
    let labels = '';
    figs.forEach((f) => {
      const name = getShortRunnerName(f.item.runner.name).slice(0, 6);
      const mark = f.item.finished ? '🏁' : (f.slopePct > 1.5 ? '🔥' : (f.slopePct < -1.5 ? '💨' : ''));
      const w = Math.max(72, name.length * 11 + 42 + (mark ? 15 : 0));
      const lx = clamp(f.x, padL + w / 2, W - padR - w / 2);
      const base = f.y - 72;
      const tries = [];
      for (let s = 0; s < 6; s++) tries.push(base - s * 26);
      for (let s = 0; s < 6; s++) tries.push(8 + s * 26);
      let ly = Math.max(8, base);
      for (const cand of tries) {
        if (cand < 6) continue;
        const r = { x1: lx - w / 2 - 2, x2: lx + w / 2 + 2, y1: cand - 2, y2: cand + 24 };
        if (!hit(r)) {
          ly = cand;
          break;
        }
      }
      placed.push({ x1: lx - w / 2 - 2, x2: lx + w / 2 + 2, y1: ly - 2, y2: ly + 24 });
      const col = f.item.runner.color;
      labels += `
        <line x1="${lx.toFixed(1)}" y1="${(ly + 22).toFixed(1)}" x2="${f.x.toFixed(1)}" y2="${(f.y - 52).toFixed(1)}" stroke="${col}" stroke-width="1.6" stroke-dasharray="3,3" opacity="0.9"/>
        <g transform="translate(${(lx - w / 2).toFixed(1)}, ${ly.toFixed(1)})">
          <rect width="${w}" height="22" rx="11" fill="#0f172a" stroke="${col}" stroke-width="1.8"/>
          <circle cx="12" cy="11" r="8" fill="${col}"/>
          <text x="12" y="14.5" text-anchor="middle" fill="#ffffff" font-size="10.5" font-weight="800">${f.rank}</text>
          <text x="25" y="15" fill="#ffffff" font-size="11.5" font-weight="800">${escapeHtml(name)}${mark ? ' ' + mark : ''}</text>
        </g>`;
    });
    svg += labels;

    // 画面外のランナー（左右端にチップ表示）
    const chip = (list, side) => {
      let out = '';
      list.sort((a, b) => a.gap - b.gap).forEach((o, i) => {
        const name = getShortRunnerName(o.item.runner.name).slice(0, 6);
        const txt = side === 'L' ? `◀ ${name} -${o.gap.toFixed(1)}km` : `${name} +${o.gap.toFixed(1)}km ▶`;
        const w = txt.length * 10 + 16;
        const y = groundY - 30 - i * 24;
        const x = side === 'L' ? padL + 6 : W - padR - 6 - w;
        out += `
          <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w}" height="20" rx="10" fill="#0f172a" opacity="0.88" stroke="${o.item.runner.color}" stroke-width="1.8"/>
          <text x="${(x + w / 2).toFixed(1)}" y="${(y + 13.5).toFixed(1)}" text-anchor="middle" fill="#ffffff" font-size="10.5" font-weight="700">${escapeHtml(txt)}</text>`;
      });
      return out;
    };
    svg += chip(leftOut, 'L') + chip(rightOut, 'R');

    // フッターインジケーター
    svg += `<text x="${W - padR}" y="${H - 10}" text-anchor="end" fill="#e0f2fe" font-size="10.5" font-weight="700">🔍 表示 ${vStart.toFixed(1)}〜${vEnd.toFixed(1)}km（幅 ${v.span.toFixed(1)}km）</text>`;
    if (W >= 520) {
      svg += `<text x="${padL}" y="${H - 10}" fill="#e0f2fe" font-size="10.5" font-weight="700">⛰️ ${escapeHtml(ev.name)}（基準標高 ${baseEle}m）</text>`;
    }

    if (ranked.length === 0) {
      svg += `<text x="${W / 2}" y="${H / 2}" text-anchor="middle" fill="#0f172a" font-size="13" font-weight="700">比較するランナーを「ランナー＆DB手順」タブで選択してください</text>`;
    }

    svg += '</svg>';
    targetEl.innerHTML = svg;
  }

  function renderElevationSvg(targetEl, ev, withRunners) {
    const totalKm = ev.distanceKm || 42.195;
    const pts = ev.elevationSummary?.keyPoints || [
      { km: 0, elevationM: 10, label: 'Start' },
      { km: totalKm, elevationM: 10, label: 'Finish' }
    ];

    const W = 760;
    const H = 170;
    const padL = 42;
    const padR = 16;
    const padT = 22;
    const padB = 28;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const elevVals = pts.map((p) => p.elevationM);
    const minE = Math.min(...elevVals);
    const maxE = Math.max(...elevVals, minE + 20);
    const spanE = maxE - minE || 20;

    const xOf = (km) => padL + (Math.max(0, Math.min(totalKm, km)) / totalKm) * plotW;
    const yOf = (e) => padT + plotH - ((e - minE) / spanE) * plotH;

    const polyPoints = pts.map((p) => `${xOf(p.km).toFixed(1)},${yOf(p.elevationM).toFixed(1)}`).join(' ');
    const areaPoints = `${xOf(pts[0].km).toFixed(1)},${(padT + plotH).toFixed(1)} ${polyPoints} ${xOf(pts[pts.length - 1].km).toFixed(1)},${(padT + plotH).toFixed(1)}`;

    let gridSvg = '';
    [0, 10, 20, 21.0975, 30, 40, totalKm].forEach((km) => {
      if (km > totalKm) return;
      const x = xOf(km).toFixed(1);
      const label = km === 21.0975 ? 'Half' : km === totalKm ? 'Goal' : `${km}k`;
      gridSvg += `<line x1="${x}" y1="${padT}" x2="${x}" y2="${padT + plotH}" stroke="#e2e8f0" stroke-dasharray="3"/>`;
      gridSvg += `<text x="${x}" y="${H - 8}" text-anchor="middle" fill="#64748b" font-size="10">${label}</text>`;
    });

    let runnerSvg = '';
    if (withRunners) {
      getSelectedRunners().forEach((r, idx) => {
        const pos = Ouen.getRunnerDistanceAtTime(r, state.replay.elapsedSec, totalKm);
        const rx = Number(xOf(pos.km).toFixed(1));
        const re = getElevationAtKm(ev, pos.km);
        const ry = Number(yOf(re).toFixed(1));
        const mascotId = getRunnerMascotId(r, idx);
        if (Mascot) {
          runnerSvg += Mascot.renderElevationMascotGroup(mascotId, r.color, rx, ry);
        } else {
          const initial = escapeHtml((r.name || '?').slice(0, 1));
          runnerSvg += `
            <g>
              <circle cx="${rx}" cy="${ry}" r="8" fill="${r.color}" stroke="#ffffff" stroke-width="2"/>
              <text x="${rx}" y="${ry + 3.5}" text-anchor="middle" fill="#ffffff" font-size="9" font-weight="bold">${initial}</text>
            </g>
          `;
        }
      });
    }

    let spotTicksSvg = '';
    if (!withRunners) {
      (ev.aidStations || []).forEach((a) => {
        if (typeof a.distanceKm !== 'number' || a.distanceKm > totalKm) return;
        const ax = xOf(a.distanceKm).toFixed(1);
        spotTicksSvg += `<line x1="${ax}" y1="${padT + plotH - 5}" x2="${ax}" y2="${padT + plotH}" stroke="#0284c7" stroke-width="1.8" opacity="0.7"/>`;
      });
      (ev.gates || []).forEach((g) => {
        if (typeof g.distanceKm !== 'number' || g.distanceKm > totalKm) return;
        const gx = xOf(g.distanceKm).toFixed(1);
        const gy = yOf(getElevationAtKm(ev, g.distanceKm)).toFixed(1);
        spotTicksSvg += `<circle cx="${gx}" cy="${gy}" r="3" fill="#dc2626" stroke="#ffffff" stroke-width="1" opacity="0.85"/>`;
      });
    }

    const hoverOverlaySvg = !withRunners
      ? `
        <line id="elev-hover-line" x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + plotH}" stroke="#1d4ed8" stroke-width="1.6" stroke-dasharray="4,3" style="display:none;pointer-events:none;"/>
        <circle id="elev-hover-dot" cx="${padL}" cy="${padT + plotH}" r="5.5" fill="#2563eb" stroke="#ffffff" stroke-width="2" style="display:none;pointer-events:none;"/>
        <g id="elev-sim-runner" style="display:none;pointer-events:none;"></g>
        <rect class="elev-hit-area" x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="transparent"/>
      `
      : '';

    targetEl.innerHTML = `
      <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">
        <defs>
          <linearGradient id="elevFill-${targetEl.id}" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#3b82f6" stop-opacity="0.35"/>
            <stop offset="100%" stop-color="#3b82f6" stop-opacity="0.04"/>
          </linearGradient>
        </defs>
        ${gridSvg}
        <text x="${padL - 6}" y="${padT + 4}" text-anchor="end" fill="#64748b" font-size="10">${Math.round(maxE)}m</text>
        <text x="${padL - 6}" y="${padT + plotH}" text-anchor="end" fill="#64748b" font-size="10">${Math.round(minE)}m</text>
        <polygon points="${areaPoints}" fill="url(#elevFill-${targetEl.id})" />
        <polyline points="${polyPoints}" fill="none" stroke="#2563eb" stroke-width="2.5" stroke-linejoin="round" />
        ${spotTicksSvg}
        ${runnerSvg}
        ${hoverOverlaySvg}
      </svg>
    `;

    if (!withRunners && targetEl === dom.courseElevSvg) {
      state.courseHover.svgMeta = { padL, plotW, padT, plotH, minE, spanE, totalKm, W, H };
      const svgEl = targetEl.querySelector('svg');
      const hitEl = targetEl.querySelector('.elev-hit-area');
      const clientXToKm = (clientX) => {
        const rect = svgEl.getBoundingClientRect();
        if (!rect.width) return 0;
        const svgX = ((clientX - rect.left) / rect.width) * W;
        const clampedX = Math.max(padL, Math.min(padL + plotW, svgX));
        return ((clampedX - padL) / plotW) * totalKm;
      };

      if (svgEl && hitEl) {
        hitEl.addEventListener('pointermove', (e) => {
          if (state.courseSim.running) return;
          if (state.courseHover.pinned && e.pointerType !== 'touch') return;
          updateCourseHoverAtKm(clientXToKm(e.clientX), 'elev');
        });
        hitEl.addEventListener('pointerleave', () => {
          if (state.courseSim.running) return;
          if (!state.courseHover.pinned) clearCourseHover();
        });
        hitEl.addEventListener('click', (e) => {
          if (state.courseSim.running) pauseCourseSim();
          const km = clientXToKm(e.clientX);
          state.courseSim.km = km;
          state.courseHover.pinned = true;
          updateCourseHoverAtKm(km, 'elev');
          const pos = Geo.interpolateLatLngAtKm(state.courseHover.routePts, km);
          if (pos && state.maps.course) {
            state.maps.course.panTo(pos, { animate: true });
          }
        });
      }
      resetCourseHoverReadout();
    }
  }

  function resetCourseHoverReadout() {
    if (!dom.elevHoverReadout) return;
    dom.elevHoverReadout.innerHTML =
      '<span class="elev-hover-hint">💡 「▶ 走る」でコースを事前シミュレーション再生、またはグラフ・地図をなぞると標高・勾配・最寄りエイドが連動します</span>';
  }

  function clearCourseHover() {
    state.courseHover.km = null;
    state.courseHover.pinned = false;
    const lineEl = $('elev-hover-line');
    const dotEl = $('elev-hover-dot');
    const simRunnerEl = $('elev-sim-runner');
    if (lineEl) lineEl.style.display = 'none';
    if (dotEl) dotEl.style.display = 'none';
    if (simRunnerEl) simRunnerEl.style.display = 'none';
    if (state.maps.course && state.maps.courseHoverMarker) {
      state.maps.course.removeLayer(state.maps.courseHoverMarker);
      state.maps.courseHoverMarker = null;
    }
    resetCourseHoverReadout();
  }

  function updateCourseHoverAtKm(rawKm, source) {
    const ev = getCurrentEvent();
    const meta = state.courseHover.svgMeta;
    if (!ev || !meta) return;

    const totalKm = meta.totalKm || ev.distanceKm || 42.195;
    const km = Math.max(0, Math.min(totalKm, Number(rawKm) || 0));
    state.courseHover.km = km;
    const isSim = source === 'sim';

    const elev = smoothElevationAtKm(ev, km);
    const dPrev = Math.max(0, km - 0.15);
    const dNext = Math.min(totalKm, km + 0.15);
    const slopePct = dNext > dPrev
      ? ((smoothElevationAtKm(ev, dNext) - smoothElevationAtKm(ev, dPrev)) / ((dNext - dPrev) * 1000)) * 100
      : 0;
    const sCol = slopeColor(slopePct);
    const slopeLabel = slopePct > 3 ? '激坂' : slopePct > 1.2 ? '登り' : slopePct < -1.2 ? '下り' : '平坦';

    // 1. 高低差SVGクロスヘア ＆ 走行ランナー更新
    const lineEl = $('elev-hover-line');
    const dotEl = $('elev-hover-dot');
    const simRunnerEl = $('elev-sim-runner');
    const sx = meta.padL + (km / totalKm) * meta.plotW;
    const sy = meta.padT + meta.plotH - ((elev - meta.minE) / (meta.spanE || 20)) * meta.plotH;
    const clampedSy = Math.max(meta.padT, Math.min(meta.padT + meta.plotH, sy));
    if (lineEl) {
      lineEl.setAttribute('x1', sx.toFixed(1));
      lineEl.setAttribute('x2', sx.toFixed(1));
      lineEl.style.display = '';
    }
    if (dotEl) {
      dotEl.setAttribute('cx', sx.toFixed(1));
      dotEl.setAttribute('cy', clampedSy.toFixed(1));
      dotEl.setAttribute('fill', sCol);
      dotEl.style.display = isSim ? 'none' : '';
    }
    if (simRunnerEl) {
      if (isSim && Mascot && typeof Mascot.renderRunnerFigureGroup === 'function') {
        const km2 = Math.min(totalKm, km + 0.3);
        const sx2 = meta.padL + (km2 / totalKm) * meta.plotW;
        const elev2 = smoothElevationAtKm(ev, km2);
        const sy2 = Math.max(meta.padT, Math.min(meta.padT + meta.plotH, meta.padT + meta.plotH - ((elev2 - meta.minE) / (meta.spanE || 20)) * meta.plotH));
        const angRad = km2 > km ? Math.max(-0.5, Math.min(0.5, Math.atan2(sy2 - clampedSy, sx2 - sx))) : 0;
        const pose = km >= totalKm - 0.02 ? 'finish' : (state.courseSim.running ? 'run' : 'stand');
        simRunnerEl.setAttribute('transform', `translate(${sx.toFixed(1)}, ${clampedSy.toFixed(1)}) rotate(${(angRad * 57.3).toFixed(1)}) scale(0.75)`);
        simRunnerEl.innerHTML = Mascot.renderRunnerFigureGroup('cap', '#2563eb', state.courseSim.phase, 0.28 + (-angRad) * 0.4, pose);
        simRunnerEl.style.display = '';
      } else {
        simRunnerEl.style.display = 'none';
      }
    }

    // 2. 地図上の連動マーカー更新
    if (state.maps.course && typeof L !== 'undefined') {
      const pos = Geo.interpolateLatLngAtKm(state.courseHover.routePts, km);
      if (pos) {
        const badgePrefix = isSim ? '🏃 ' : '';
        const iconHtml = `
          <div class="course-hover-pin">
            <div class="course-hover-dot" style="background:${sCol};"></div>
            <div class="course-hover-label">${badgePrefix}${km.toFixed(1)}km · ${elev.toFixed(0)}m</div>
          </div>
        `;
        const icon = L.divIcon({
          className: 'custom-div-icon',
          html: iconHtml,
          iconSize: [110, 38],
          iconAnchor: [55, 8]
        });
        if (!state.maps.courseHoverMarker) {
          state.maps.courseHoverMarker = L.marker(pos, {
            icon,
            interactive: false,
            zIndexOffset: 900
          }).addTo(state.maps.course);
        } else {
          state.maps.courseHoverMarker.setLatLng(pos);
          state.maps.courseHoverMarker.setIcon(icon);
        }
        if (isSim && state.courseSim.running) {
          const b = state.maps.course.getBounds();
          if (b && !b.pad(-0.18).contains(pos)) {
            state.maps.course.panTo(pos, { animate: false });
          }
        }
      }
    }

    // 3. 最寄りスポット＆仮想ペーサー通過予想を読み出しバーへ表示
    let nearestSpot = null;
    let nearestDist = Infinity;
    (state.courseHover.spots || []).forEach((sp) => {
      if (typeof sp.distanceKm !== 'number') return;
      const diff = Math.abs(sp.distanceKm - km);
      if (diff < nearestDist) {
        nearestDist = diff;
        nearestSpot = sp;
      }
    });

    const spotText = nearestSpot && nearestDist <= 1.5
      ? `<span class="elev-hover-spot">最寄り: ${nearestSpot.icon} ${escapeHtml(nearestSpot.name)} (${nearestSpot.distanceKm}km${nearestSpot.closingTime ? ' / 閉鎖' + escapeHtml(nearestSpot.closingTime) : ''})</span>`
      : '';

    let pacerText = '';
    if (state.pacer.lastPlan && typeof state.pacer.lastPlan.grossTimeAtKm === 'function') {
      const grossSec = Math.round(state.pacer.lastPlan.grossTimeAtKm(km));
      const clockStr = Ouen.formatClockTime(ev.startTime, grossSec).slice(0, 5);
      pacerText = `<span class="elev-hover-spot">⏱️ ペース試算 ${clockStr} (${Ouen.formatSecondsToTime(Math.round(state.pacer.lastPlan.netTimeAtKm(km)))})</span>`;
    }

    const pinBtn = state.courseHover.pinned && !isSim
      ? '<button type="button" id="btn-unpin-hover" class="elev-hover-unpin">✕ 固定解除</button>'
      : '';

    if (dom.elevHoverReadout) {
      dom.elevHoverReadout.innerHTML = `
        <span class="elev-hover-pill">${isSim ? '🏃 走行中' : '📍'} ${km.toFixed(1)} km</span>
        <span class="elev-hover-pill">⛰️ ${elev.toFixed(1)} m</span>
        <span class="elev-hover-grade" style="background:${sCol};">${slopeLabel} ${slopePct >= 0 ? '+' : ''}${slopePct.toFixed(1)}%</span>
        ${spotText}
        ${pacerText}
        ${pinBtn}
      `;
      const unpinEl = $('btn-unpin-hover');
      if (unpinEl) {
        unpinEl.addEventListener('click', () => clearCourseHover());
      }
    }
  }

  // ========================================================
  // レース前：高低差プロファイル 走行シミュレーション再生
  // ========================================================
  function updateCourseSimBtnLabel(stateLabel) {
    if (!dom.btnCourseSimToggle) return;
    dom.btnCourseSimToggle.classList.toggle('is-running', state.courseSim.running);
    dom.btnCourseSimToggle.textContent = stateLabel;
  }

  function startCourseSim(resetIfFinished = true) {
    const ev = getCurrentEvent();
    if (!ev) return;
    const totalKm = ev.distanceKm || 42.195;
    if (resetIfFinished && state.courseSim.km >= totalKm - 0.05) {
      state.courseSim.km = 0;
    }
    state.courseHover.pinned = false;
    state.courseSim.running = true;
    state.courseSim.lastTs = performance.now();
    updateCourseSimBtnLabel('⏸️ 一時停止');

    const posStart = Geo.interpolateLatLngAtKm(state.courseHover.routePts, state.courseSim.km);
    if (posStart && state.maps.course) {
      state.maps.course.setView(posStart, Math.max(state.maps.course.getZoom(), 13), { animate: true });
    }

    const step = (ts) => {
      if (!state.courseSim.running) return;
      const dtSec = Math.min(0.12, (ts - state.courseSim.lastTs) / 1000);
      state.courseSim.lastTs = ts;
      state.courseSim.phase += dtSec * 11 * Math.max(0.7, state.courseSim.speed);

      const kmCur = state.courseSim.km;
      const dNext = Math.min(totalKm, kmCur + 0.15);
      const slopePct = dNext > kmCur
        ? ((smoothElevationAtKm(ev, dNext) - smoothElevationAtKm(ev, kmCur)) / ((dNext - kmCur) * 1000)) * 100
        : 0;
      let slopeFactor = 1.0;
      if (slopePct > 2.5) slopeFactor = 0.68;
      else if (slopePct > 1.0) slopeFactor = 0.85;
      else if (slopePct < -1.5) slopeFactor = 1.22;

      state.courseSim.km += dtSec * 0.85 * state.courseSim.speed * slopeFactor;
      if (state.courseSim.km >= totalKm) {
        state.courseSim.km = totalKm;
        updateCourseHoverAtKm(totalKm, 'sim');
        stopCourseSim(true);
        return;
      }
      updateCourseHoverAtKm(state.courseSim.km, 'sim');
      state.courseSim.rafId = requestAnimationFrame(step);
    };

    if (state.courseSim.rafId) cancelAnimationFrame(state.courseSim.rafId);
    state.courseSim.rafId = requestAnimationFrame(step);
  }

  function pauseCourseSim() {
    state.courseSim.running = false;
    if (state.courseSim.rafId) {
      cancelAnimationFrame(state.courseSim.rafId);
      state.courseSim.rafId = null;
    }
    updateCourseSimBtnLabel('▶ 再開');
    if (state.courseSim.km > 0) {
      updateCourseHoverAtKm(state.courseSim.km, 'sim');
    }
  }

  function stopCourseSim(isFinished = false) {
    state.courseSim.running = false;
    if (state.courseSim.rafId) {
      cancelAnimationFrame(state.courseSim.rafId);
      state.courseSim.rafId = null;
    }
    updateCourseSimBtnLabel(isFinished ? '🎉 もう一度走る' : '▶ 走る');
  }

  function resetCourseSim() {
    stopCourseSim(false);
    state.courseSim.km = 0;
    clearCourseHover();
    if (state.maps.course) {
      fitMapToRoute(state.maps.course);
    }
  }

  // ========================================================
  // レースリプレイ更新（バーチャート + 地図上マーカー + 高低差 + 追い抜きログ）
  // ========================================================
  function updateReplayView() {
    const ev = getCurrentEvent();
    if (!ev) return;

    const totalKm = ev.distanceKm || 42.195;
    const t = state.replay.elapsedSec;

    dom.replayElapsed.textContent = Ouen.formatSecondsToTime(t);
    dom.replayClock.textContent = `現地 ${Ouen.formatClockTime(ev.startTime, t)}`;
    dom.replaySlider.value = String(Math.round(t));

    const selected = getSelectedRunners();
    dom.replayRunnerCount.textContent = `${selected.length}名`;

    const ranked = selected
      .map((r) => {
        const prog = Ouen.getRunnerDistanceAtTime(r, t, totalKm);
        return { runner: r, km: prog.km, finished: prog.finished, finishTime: prog.finishTime };
      })
      .sort((a, b) => {
        if (b.km !== a.km) return b.km - a.km;
        return (a.finishTime || 999999) - (b.finishTime || 999999);
      });

    // 追い抜き判定
    const currentRanks = {};
    ranked.forEach((item, idx) => {
      const rank = idx + 1;
      const rId = item.runner.id;
      currentRanks[rId] = rank;
      if (t > 60 && state.replay.prevRanks[rId] && state.replay.prevRanks[rId] > rank && state.replay.playing) {
        const msg = `${Ouen.formatSecondsToTime(t)} (${item.km.toFixed(1)}km地点): ${item.runner.name} が ${rank}位へ浮上！`;
        if (state.replay.overtakeLogs[0] !== msg) {
          state.replay.focusKm = item.km;
          state.replay.overtakeLogs.unshift(msg);
          if (state.replay.overtakeLogs.length > 30) state.replay.overtakeLogs.pop();
        }
      }
    });
    state.replay.prevRanks = currentRanks;

    // バーチャート描画（並び順が同じ時はDOMを再利用し走行アニメーションを維持）
    if (ranked.length === 0) {
      dom.barchartContainer.innerHTML = '<div style="color:var(--text-muted);font-size:0.86rem;">比較するランナーを「ランナー＆DB手順」タブで選択してください。</div>';
    } else {
      const existingRows = Array.from(dom.barchartContainer.querySelectorAll('.bar-row'));
      const orderMatches =
        existingRows.length === ranked.length &&
        ranked.every((item, i) => existingRows[i].dataset.runnerId === String(item.runner.id));

      if (orderMatches) {
        ranked.forEach((item, idx) => {
          const row = existingRows[idx];
          const pct = Math.min(100, Math.max(2, (item.km / totalKm) * 100));
          const rightText = item.finished
            ? `🏁 ${Ouen.formatSecondsToTime(item.finishTime)}`
            : `${item.km.toFixed(2)} km`;
          const fillEl = row.querySelector('.bar-fill');
          const valEl = row.querySelector('.bar-val');
          const mascotEl = row.querySelector('.bar-mascot');
          if (fillEl) fillEl.style.width = `${pct.toFixed(1)}%`;
          if (valEl) valEl.textContent = rightText;
          if (mascotEl) {
            mascotEl.classList.toggle('mascot-running', state.replay.playing && !item.finished);
            mascotEl.classList.toggle('mascot-finished', item.finished);
          }
        });
      } else {
        dom.barchartContainer.innerHTML = ranked.map((item, idx) => {
          const rank = idx + 1;
          const pct = Math.min(100, Math.max(2, (item.km / totalKm) * 100));
          const rankCls = rank <= 3 ? `top${rank}` : '';
          const rightText = item.finished
            ? `🏁 ${Ouen.formatSecondsToTime(item.finishTime)}`
            : `${item.km.toFixed(2)} km`;
          const mascotId = getRunnerMascotId(item.runner, idx);
          const animCls = item.finished ? 'mascot-finished' : (state.replay.playing ? 'mascot-running' : '');
          const mascotHtml = Mascot
            ? `<span class="bar-mascot ${animCls}">${Mascot.renderRunningMascotSvg(mascotId, item.runner.color, 22)}</span>`
            : '';
          return `
            <div class="bar-row" data-runner-id="${escapeHtml(item.runner.id)}">
              <div class="bar-rank ${rankCls}">${rank}</div>
              <div class="bar-name-wrap">
                ${mascotHtml}
                <div class="bar-name" title="${escapeHtml(item.runner.name)}">${escapeHtml(item.runner.name)}</div>
              </div>
              <div class="bar-track">
                <div class="bar-fill" style="width:${pct.toFixed(1)}%;background:${item.runner.color};"></div>
              </div>
              <div class="bar-val">${escapeHtml(rightText)}</div>
            </div>
          `;
        }).join('');
      }
    }

    // コース進捗シミュレーターSVG（高低差＆勾配＆関節可動ランナー）
    renderTrackSimulator(dom.replayElevSvg, ev, ranked);

    // 追い抜きログ描画
    if (state.replay.overtakeLogs.length === 0) {
      dom.overtakeLog.innerHTML = '<div class="overtake-item">再生すると追い抜きや順位入れ替わりイベントがここに表示されます。</div>';
    } else {
      dom.overtakeLog.innerHTML = state.replay.overtakeLogs
        .map((m) => `<div class="overtake-item">⚡ ${escapeHtml(m)}</div>`)
        .join('');
    }

    // 地図上のマスコットランナーマーカー更新（再利用して滑らかにアニメーション）
    if (state.maps.replay) {
      const routePts = Geo.getRoutePointsFromEvent(ev);
      const activeIds = new Set(ranked.map((item) => String(item.runner.id)));

      Object.keys(state.maps.replayRunnerMarkers).forEach((cachedId) => {
        if (!activeIds.has(cachedId)) {
          state.maps.replayRunnersLayer.removeLayer(state.maps.replayRunnerMarkers[cachedId].marker);
          delete state.maps.replayRunnerMarkers[cachedId];
        }
      });

      let leaderLatLng = null;
      ranked.forEach((item, idx) => {
        const pos = Geo.interpolateLatLngAtKm(routePts, item.km);
        if (!pos) return;
        if (idx === 0) leaderLatLng = pos;

        const rId = String(item.runner.id);
        const mascotId = getRunnerMascotId(item.runner, idx);
        const pAhead = Geo.interpolateLatLngAtKm(routePts, Math.min(totalKm, item.km + 0.05));
        const pBehind = Geo.interpolateLatLngAtKm(routePts, Math.max(0, item.km - 0.05));
        const isFacingLeft = pAhead && pBehind && (pAhead[1] - pBehind[1]) < -0.00001;
        const isRunning = state.replay.playing && !item.finished;
        const pose = item.finished ? 'finish' : (t <= 0 ? 'stand' : 'run');
        const runnerPhase = state.replay.animPhase + idx * 0.9;
        const tooltipText = `${idx + 1}位 ${item.runner.name} (${item.km.toFixed(1)}km)`;

        let entry = state.maps.replayRunnerMarkers[rId];
        if (!entry || entry.mascotId !== mascotId || entry.color !== item.runner.color || entry.name !== item.runner.name) {
          if (entry) {
            state.maps.replayRunnersLayer.removeLayer(entry.marker);
          }
          const shortName = escapeHtml(getShortRunnerName(item.runner.name));
          const spriteHtml = Mascot
            ? Mascot.renderRunningMascotSvg(mascotId, item.runner.color, 38, runnerPhase, pose)
            : `<div style="background:${item.runner.color};color:#fff;width:26px;height:26px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:12px;border:2px solid #fff;">${escapeHtml((item.runner.name || '?').slice(0, 1))}</div>`;
          const icon = L.divIcon({
            className: 'runner-map-pin',
            html: `
              <div class="mascot-pin-wrap" style="--runner-color:${item.runner.color};">
                <div class="mascot-sprite">${spriteHtml}</div>
                <div class="mascot-name-pill">${shortName}</div>
              </div>
            `,
            iconSize: [58, 56],
            iconAnchor: [29, 42]
          });
          const marker = L.marker(pos, { icon, zIndexOffset: 500 - idx })
            .bindTooltip(tooltipText, { direction: 'top', offset: [0, -30] })
            .addTo(state.maps.replayRunnersLayer);
          entry = { marker, mascotId, color: item.runner.color, name: item.runner.name, lastPose: pose };
          state.maps.replayRunnerMarkers[rId] = entry;
        } else {
          entry.marker.setLatLng(pos);
          entry.marker.setZIndexOffset(500 - idx);
          entry.marker.setTooltipContent(tooltipText);
        }

        const el = entry.marker.getElement();
        if (el) {
          const wrap = el.querySelector('.mascot-pin-wrap');
          if (wrap) {
            wrap.classList.toggle('mascot-finished', item.finished);
            wrap.classList.toggle('mascot-flip', Boolean(isFacingLeft));
            if (Mascot && (isRunning || entry.lastPose !== pose)) {
              const spriteEl = wrap.querySelector('.mascot-sprite');
              if (spriteEl) {
                spriteEl.innerHTML = Mascot.renderRunningMascotSvg(mascotId, item.runner.color, 38, runnerPhase, pose);
              }
              entry.lastPose = pose;
            }
          }
        }
      });

      if (leaderLatLng && dom.chkFollowLeader.checked && state.activeTab === 'replay' && state.replay.playing) {
        state.maps.replay.panTo(leaderLatLng, { animate: false });
      }
    }
  }

  function startReplay() {
    if (state.replay.playing) return;
    if (state.replay.elapsedSec >= state.replay.maxSec) {
      state.replay.elapsedSec = 0;
      state.replay.overtakeLogs = [];
      state.replay.prevRanks = {};
    }
    state.replay.playing = true;
    state.replay.lastFrameTs = performance.now();
    dom.btnReplayToggle.textContent = '⏸️ 一時停止';

    const tick = (now) => {
      if (!state.replay.playing) return;
      const dtSec = (now - state.replay.lastFrameTs) / 1000;
      state.replay.lastFrameTs = now;
      state.replay.elapsedSec += dtSec * state.replay.speed;

      if (state.replay.elapsedSec >= state.replay.maxSec) {
        state.replay.elapsedSec = state.replay.maxSec;
        stopReplay();
      }
      updateReplayView();
      if (state.replay.playing) {
        state.replay.rafId = requestAnimationFrame(tick);
      }
    };
    state.replay.rafId = requestAnimationFrame(tick);
  }

  function stopReplay() {
    state.replay.playing = false;
    if (state.replay.rafId) {
      cancelAnimationFrame(state.replay.rafId);
      state.replay.rafId = null;
    }
    dom.btnReplayToggle.textContent = '▶️ 再生';
    document.querySelectorAll('.mascot-running').forEach((el) => el.classList.remove('mascot-running'));
  }

  function resetReplay() {
    stopReplay();
    state.replay.elapsedSec = 0;
    state.replay.prevRanks = {};
    state.replay.overtakeLogs = [];
    state.replay.focusKm = null;
    state.replay.view.ready = false;
    updateReplayView();
  }

  // ========================================================
  // 順位推移バンプチャート & ラップ比較表
  // ========================================================
  function renderStatsTab() {
    const ev = getCurrentEvent();
    if (!ev) return;

    const selected = getSelectedRunners();
    const cps = Ouen.CHECKPOINT_ORDER.slice(1); // 5km .. finish
    const cpLabels = {
      cp5k: '5k', cp10k: '10k', cp15k: '15k', cp20k: '20k', half: 'Half',
      cp25k: '25k', cp30k: '30k', cp35k: '35k', cp40k: '40k', finish: 'Goal'
    };

    if (selected.length === 0) {
      dom.bumpChartSvg.innerHTML = '<div style="color:var(--text-muted);font-size:0.86rem;">ランナーが選択されていません。</div>';
      dom.splitTable.innerHTML = '';
      return;
    }

    // 各地点の順位計算
    const rankMap = {};
    cps.forEach((k) => {
      const valid = selected
        .filter((r) => typeof r.splits?.[k] === 'number')
        .sort((a, b) => a.splits[k] - b.splits[k]);
      rankMap[k] = {};
      valid.forEach((r, idx) => {
        rankMap[k][r.id] = idx + 1;
      });
    });

    // バンプチャートSVG
    const W = 760;
    const N = selected.length;
    const H = Math.max(180, N * 32 + 56);
    const padL = 42;
    const padR = 110;
    const padT = 26;
    const padB = 30;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const xOf = (idx) => padL + (idx / (cps.length - 1)) * plotW;
    const yOf = (rank) => N === 1 ? padT + plotH / 2 : padT + ((rank - 1) / (N - 1)) * plotH;

    let svg = '';
    cps.forEach((k, idx) => {
      const x = xOf(idx).toFixed(1);
      svg += `<line x1="${x}" y1="${padT}" x2="${x}" y2="${padT + plotH}" stroke="#e2e8f0"/>`;
      svg += `<text x="${x}" y="${H - 8}" text-anchor="middle" fill="#64748b" font-size="11">${cpLabels[k]}</text>`;
    });

    selected.forEach((r) => {
      const coords = [];
      cps.forEach((k, idx) => {
        const rank = rankMap[k][r.id];
        if (rank) coords.push({ x: xOf(idx), y: yOf(rank), rank });
      });
      if (coords.length >= 2) {
        const d = coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ');
        svg += `<path d="${d}" fill="none" stroke="${r.color}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`;
      }
      coords.forEach((c) => {
        svg += `<circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="5" fill="${r.color}" stroke="#fff" stroke-width="1.5"/>`;
      });
      if (coords.length > 0) {
        const last = coords[coords.length - 1];
        svg += `<text x="${(last.x + 8).toFixed(1)}" y="${(last.y + 4).toFixed(1)}" fill="${r.color}" font-size="11" font-weight="700">${escapeHtml(r.name)}</text>`;
      }
    });

    dom.bumpChartSvg.innerHTML = `<svg viewBox="0 0 ${W} ${H}">${svg}</svg>`;

    // ラップ比較表（各地点の区間ラップ＋最速ハイライト）
    const totalKm = ev.distanceKm || 42.195;
    const distOf = (k) => (k === 'finish' ? totalKm : Ouen.CHECKPOINT_DISTANCES[k]);

    const fastestLapByCp = {};
    cps.forEach((k, idx) => {
      const prevKey = idx === 0 ? 'start' : cps[idx - 1];
      const segDist = distOf(k) - distOf(prevKey);
      let bestPace = Infinity;
      selected.forEach((r) => {
        const curT = r.splits?.[k];
        const prevT = prevKey === 'start' ? (typeof r.splits?.start === 'number' ? r.splits.start : 0) : r.splits?.[prevKey];
        if (typeof curT === 'number' && typeof prevT === 'number' && segDist > 0) {
          const pace = (curT - prevT) / segDist;
          if (pace < bestPace) bestPace = pace;
        }
      });
      fastestLapByCp[k] = bestPace;
    });

    const thead = `<thead><tr><th>ランナー</th>${cps.map((k) => `<th>${cpLabels[k]}</th>`).join('')}</tr></thead>`;
    const tbody = selected.map((r) => {
      const tds = cps.map((k, idx) => {
        const prevKey = idx === 0 ? 'start' : cps[idx - 1];
        const curT = r.splits?.[k];
        const prevT = prevKey === 'start' ? (typeof r.splits?.start === 'number' ? r.splits.start : 0) : r.splits?.[prevKey];
        if (typeof curT !== 'number') return '<td>--</td>';

        const segDist = distOf(k) - distOf(prevKey);
        let paceHtml = '';
        let cellCls = '';
        if (typeof prevT === 'number' && segDist > 0) {
          const pace = (curT - prevT) / segDist;
          paceHtml = `<div style="font-size:0.72rem;color:#475569;">(${Ouen.formatPace(pace)})</div>`;
          if (Math.abs(pace - fastestLapByCp[k]) < 0.05) cellCls = ' class="fastest-cell"';
        }
        return `<td${cellCls}><div>${Ouen.formatSecondsToTime(curT)}</div>${paceHtml}</td>`;
      }).join('');
      return `<tr><td><span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${r.color};margin-right:6px;"></span>${escapeHtml(r.name)}</td>${tds}</tr>`;
    }).join('');

    dom.splitTable.innerHTML = `${thead}<tbody>${tbody}</tbody>`;
  }

  // ========================================================
  // ランナー管理タブ & モーダル
  // ========================================================
  function renderRunnerCards() {
    dom.runnerCards.innerHTML = state.runners.map((r, idx) => {
      const finishStr = r.splits?.finish ? Ouen.formatSecondsToTime(r.splits.finish) : '記録なし';
      const mascotId = getRunnerMascotId(r, idx);
      const mascotIconHtml = Mascot
        ? `<span class="runner-mascot-icon">${Mascot.renderRunningMascotSvg(mascotId, r.color, 26)}</span>`
        : `<span class="color-dot" style="background:${r.color};"></span>`;
      return `
        <div class="runner-card ${r.selected !== false ? 'selected' : ''}">
          <div class="runner-card-head">
            <label class="runner-check-label">
              <input type="checkbox" class="runner-toggle-chk" data-id="${escapeHtml(r.id)}" ${r.selected !== false ? 'checked' : ''}>
              ${mascotIconHtml}
              <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(r.name)}</span>
            </label>
            <span class="meta-chip">${escapeHtml(finishStr)}</span>
          </div>
          <div style="font-size:0.78rem;color:var(--text-muted);">
            ${r.bib ? `ゼッケン: #${escapeHtml(r.bib)} / ` : ''}${escapeHtml(r.note || 'メモなし')}
          </div>
          <div style="display:flex;gap:6px;justify-content:flex-end;">
            <button type="button" class="btn btn-sm btn-edit-runner" data-id="${escapeHtml(r.id)}">✏️ 編集</button>
            <button type="button" class="btn btn-sm btn-danger btn-del-runner" data-id="${escapeHtml(r.id)}">🗑️</button>
          </div>
        </div>
      `;
    }).join('');

    dom.runnerCards.querySelectorAll('.runner-toggle-chk').forEach((chk) => {
      chk.addEventListener('change', (e) => {
        const r = state.runners.find((x) => x.id === e.target.dataset.id);
        if (r) {
          r.selected = e.target.checked;
          saveRunnersForEvent(getCurrentEvent());
          refreshDynamicViews();
        }
      });
    });

    dom.runnerCards.querySelectorAll('.btn-edit-runner').forEach((btn) => {
      btn.addEventListener('click', () => openRunnerModal(btn.dataset.id));
    });

    dom.runnerCards.querySelectorAll('.btn-del-runner').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.runners = state.runners.filter((x) => x.id !== btn.dataset.id);
        saveRunnersForEvent(getCurrentEvent());
        refreshDynamicViews();
      });
    });
  }

  function openRunnerModal(runnerId) {
    const rIdx = runnerId ? state.runners.findIndex((x) => x.id === runnerId) : -1;
    const r = rIdx >= 0 ? state.runners[rIdx] : null;
    $('edit-runner-id').value = r ? r.id : '';
    $('edit-runner-name').value = r ? r.name : '';
    $('edit-runner-bib').value = r ? (r.bib || '') : '';
    $('edit-runner-note').value = r ? (r.note || '') : '';
    $('modal-runner-title').textContent = r ? 'ランナー情報の編集' : 'ランナーの新規追加';

    const mascotSel = $('edit-runner-mascot');
    if (mascotSel && Mascot) {
      mascotSel.innerHTML = Mascot.MASCOT_CATALOG
        .map((m) => `<option value="${escapeHtml(m.id)}">${escapeHtml(m.label)}</option>`)
        .join('');
      const defaultId = getRunnerMascotId(r, rIdx >= 0 ? rIdx : state.runners.length);
      mascotSel.value = defaultId;
    }

    const grid = $('edit-splits-grid');
    const cps = Ouen.CHECKPOINT_ORDER.slice(1);
    const labels = {
      cp5k: '5km', cp10k: '10km', cp15k: '15km', cp20k: '20km', half: '中間点',
      cp25k: '25km', cp30k: '30km', cp35k: '35km', cp40k: '40km', finish: 'Finish'
    };

    grid.innerHTML = cps.map((k) => {
      const val = r && typeof r.splits?.[k] === 'number' ? Ouen.formatSecondsToTime(r.splits[k]) : '';
      return `
        <div class="form-field">
          <label for="edit-sp-${k}">${labels[k]} (hh:mm:ss)</label>
          <input type="text" id="edit-sp-${k}" data-cp="${k}" value="${escapeHtml(val)}" placeholder="00:00:00">
        </div>
      `;
    }).join('');

    $('modal-runner').classList.add('open');
  }

  function saveRunnerFromModal() {
    const ev = getCurrentEvent();
    const id = $('edit-runner-id').value;
    const name = $('edit-runner-name').value.trim();
    if (!name) {
      alert('ランナー名を入力してください');
      return;
    }

    const splits = { start: 0 };
    $('edit-splits-grid').querySelectorAll('input[data-cp]').forEach((inp) => {
      const sec = Ouen.parseTimeToSeconds(inp.value);
      splits[inp.dataset.cp] = sec !== null ? sec : null;
    });

    const mascotVal = $('edit-runner-mascot') ? $('edit-runner-mascot').value : undefined;
    if (id) {
      const existing = state.runners.find((r) => r.id === id);
      if (existing) {
        existing.name = name;
        existing.bib = $('edit-runner-bib').value.trim();
        existing.note = $('edit-runner-note').value.trim();
        if (mascotVal) existing.mascot = mascotVal;
        existing.splits = splits;
      }
    } else {
      const color = Ouen.RUNNER_COLORS[state.runners.length % Ouen.RUNNER_COLORS.length];
      state.runners.push({
        id: 'runner_' + Date.now(),
        name,
        bib: $('edit-runner-bib').value.trim(),
        color,
        mascot: mascotVal || (Mascot ? Mascot.getDefaultMascotId(ev?.id, state.runners.length) : 'rabbit'),
        selected: true,
        note: $('edit-runner-note').value.trim(),
        splits
      });
    }

    saveRunnersForEvent(ev);
    $('modal-runner').classList.remove('open');
    refreshDynamicViews();
  }

  // ========================================================
  // 大会切替 & ファイル読み込み (GPX / 大会JSON)
  // ========================================================
  function getFilteredEventIndex() {
    const pref = state.filters.prefecture;
    const kw = (state.filters.keyword || '').trim().toLowerCase();
    return state.eventIndex.filter((e) => {
      if (pref && (e.prefecture || '') !== pref) return false;
      if (kw) {
        const hay = `${e.name || ''} ${e.englishName || ''} ${e.prefecture || ''} ${e.city || ''} ${e.id || ''}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });
  }

  function renderPrefectureFilter() {
    if (!dom.filterPrefecture) return;
    const prefs = Array.from(new Set(state.eventIndex.map((e) => e.prefecture).filter(Boolean)));
    const cur = state.filters.prefecture;
    dom.filterPrefecture.innerHTML =
      `<option value="">全国 (${state.eventIndex.length})</option>` +
      prefs.map((p) => `<option value="${escapeHtml(p)}" ${p === cur ? 'selected' : ''}>${escapeHtml(p)}</option>`).join('');
  }

  function renderEventSelector() {
    const filtered = getFilteredEventIndex();
    if (filtered.length === 0) {
      dom.eventSelector.innerHTML = '<option value="">該当する大会がありません</option>';
      return filtered;
    }
    dom.eventSelector.innerHTML = filtered
      .map((e) => {
        const prefLabel = e.prefecture ? `[${escapeHtml(e.prefecture)}] ` : '';
        return `<option value="${escapeHtml(e.id)}" ${e.id === state.currentEventId ? 'selected' : ''}>${prefLabel}${escapeHtml(e.name)} (${escapeHtml(e.date)})</option>`;
      })
      .join('');
    return filtered;
  }

  function upsertEventIndex(ev) {
    const meta = {
      id: ev.id,
      name: ev.name,
      englishName: ev.englishName || '',
      date: ev.date || '',
      prefecture: ev.prefecture || '',
      city: ev.city || '',
      distanceKm: ev.distanceKm,
      startTime: ev.startTime,
      ouenNaviSupported: Boolean(ev.ouenNaviSupported)
    };
    const idx = state.eventIndex.findIndex((item) => item.id === ev.id);
    if (idx >= 0) state.eventIndex[idx] = meta;
    else state.eventIndex.push(meta);
    state.eventIndex = sortEventsByNearestDate(state.eventIndex);
    renderPrefectureFilter();
  }

  function loadEventScriptFallback(eventId) {
    return new Promise((resolve, reject) => {
      const prevHandler = window.__onMarathonEventLoaded;
      const script = document.createElement('script');
      let settled = false;

      window.__onMarathonEventLoaded = (loadedId, data) => {
        if (loadedId === eventId && !settled) {
          settled = true;
          window.__onMarathonEventLoaded = prevHandler;
          resolve(data);
        }
      };

      script.src = `dist/events/${encodeURIComponent(eventId)}.js`;
      script.async = true;
      script.onerror = () => {
        if (!settled) {
          settled = true;
          window.__onMarathonEventLoaded = prevHandler;
          reject(new Error('Script load failed'));
        }
      };
      document.head.appendChild(script);
    });
  }

  async function selectEvent(eventId) {
    if (!eventId) return;
    stopReplay();
    stopCourseSim(false);
    state.courseSim.km = 0;
    if (state.maps.replayRunnersLayer) {
      state.maps.replayRunnersLayer.clearLayers();
    }
    state.maps.replayRunnerMarkers = {};
    state.currentEventId = eventId;

    let ev = state.eventCache[eventId];
    if (!ev) {
      try {
        if (dom.courseNotice) {
          dom.courseNotice.style.display = 'none';
          dom.courseNotice.textContent = '';
        }
        const res = await fetch(`events/${encodeURIComponent(eventId)}.json`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        ev = await res.json();
        state.eventCache[eventId] = ev;
      } catch (fetchErr) {
        try {
          ev = await loadEventScriptFallback(eventId);
          state.eventCache[eventId] = ev;
        } catch (scriptErr) {
          if (dom.courseNotice) {
            dom.courseNotice.style.display = 'block';
            dom.courseNotice.textContent = `大会データ（events/${eventId}.json）の読み込みに失敗しました。右上の「📂 大会JSON」から読み込んでください。`;
          }
          return;
        }
      }
    }

    if (dom.courseNotice) {
      dom.courseNotice.style.display = 'none';
      dom.courseNotice.textContent = '';
    }

    state.runners = loadRunnersForEvent(ev);
    state.replay.elapsedSec = 0;
    state.replay.overtakeLogs = [];
    state.replay.prevRanks = {};
    state.replay.focusKm = null;
    state.replay.view.ready = false;
    state.replay.maxSec = calcMaxReplayTime(ev);

    dom.replaySlider.max = String(state.replay.maxSec);
    dom.mapCardTitle.textContent = `${ev.name} コースマップ`;
    dom.eventMetaChips.innerHTML = `
      <span class="meta-chip">${ev.distanceKm} km</span>
      <span class="meta-chip">${escapeHtml(ev.startTime)} Start</span>
      <span class="meta-chip">${ev.ouenNaviSupported ? '応援navi対応' : '手動記録'}</span>
    `;

    if (ev.elevationSummary) {
      const ascPart = typeof ev.elevationSummary.totalAscentM === 'number'
        ? ` / 累積上昇 +${ev.elevationSummary.totalAscentM}m`
        : '';
      dom.elevSummaryText.textContent = `最低 ${ev.elevationSummary.minElevationM}m / 最高 ${ev.elevationSummary.maxElevationM}m (高低差 ${ev.elevationSummary.elevationDiffM}m${ascPart})`;
    } else {
      dom.elevSummaryText.textContent = '高低差データなし';
    }

    // 地点ジャンプボタン生成
    dom.checkpointJumps.innerHTML = Ouen.CHECKPOINT_ORDER.map((k) => {
      const label = k === 'start' ? 'Start' : k === 'half' ? 'Half' : k === 'finish' ? 'Goal' : k.replace('cp', '').replace('k', 'km');
      return `<button type="button" class="chip-btn btn-jump-cp" data-cp="${k}">${label}</button>`;
    }).join('');

    dom.checkpointJumps.querySelectorAll('.btn-jump-cp').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cpKey = btn.dataset.cp;
        const selected = getSelectedRunners();
        const times = selected.map((r) => r.splits?.[cpKey]).filter((v) => typeof v === 'number');
        const targetSec = times.length > 0 ? Math.min(...times) : 0;
        stopReplay();
        state.replay.elapsedSec = targetSec;
        updateReplayView();
      });
    });

    renderEventSelector();
    renderPacerTab();
    renderCourseMapAndList();
    renderElevationSvg(dom.courseElevSvg, ev, false);
    refreshDynamicViews();
  }

  // ========================================================
  // 目標タイム＆関門余裕シミュレーター（仮想ペーサー）
  // ========================================================
  const PACER_STRATEGY_LABELS = {
    even: 'イーブン',
    grade: '勾配考慮',
    negative: 'ネガティブ',
    positive: '前半貯金'
  };

  function getDefaultPacerName() {
    const t = state.pacer.targetTimeSec;
    const h = Math.floor(t / 3600);
    const m = String(Math.floor((t % 3600) / 60)).padStart(2, '0');
    const s = t % 60;
    const timeLabel = s > 0 ? `${h}:${m}:${String(s).padStart(2, '0')}` : `${h}:${m}`;
    const stratSuffix = state.pacer.strategy === 'even' ? '' : `・${PACER_STRATEGY_LABELS[state.pacer.strategy] || ''}`;
    return `ペーサー(${timeLabel}${stratSuffix})`;
  }

  function syncPacerInputsFromState() {
    const t = Math.max(3600, Math.round(state.pacer.targetTimeSec || 14340));
    const h = Math.floor(t / 3600);
    const m = Math.floor((t % 3600) / 60);
    const s = t % 60;
    if (dom.pacerHours) dom.pacerHours.value = String(h);
    if (dom.pacerMinutes) dom.pacerMinutes.value = String(m);
    if (dom.pacerSeconds) dom.pacerSeconds.value = String(s);
    if (dom.pacerStartLoss) dom.pacerStartLoss.value = String(state.pacer.startLossMin);
    if (dom.pacerStartLossRange) dom.pacerStartLossRange.value = String(Math.min(30, state.pacer.startLossMin));
    if (dom.pacerStrategy) dom.pacerStrategy.value = state.pacer.strategy;
    if (dom.pacerRunnerName && !state.pacer.customName) {
      dom.pacerRunnerName.placeholder = `例: ${getDefaultPacerName()}`;
    }
    document.querySelectorAll('#pacer-preset-buttons .chip-btn').forEach((btn) => {
      const val = btn.dataset.presetSec;
      btn.classList.toggle('active', val !== 'limit' && Number(val) === t);
    });
  }

  function readPacerStateFromInputs() {
    const h = Math.max(1, Math.min(10, parseInt(dom.pacerHours?.value, 10) || 0));
    const m = Math.max(0, Math.min(59, parseInt(dom.pacerMinutes?.value, 10) || 0));
    const s = Math.max(0, Math.min(59, parseInt(dom.pacerSeconds?.value, 10) || 0));
    state.pacer.targetTimeSec = Math.max(3600, h * 3600 + m * 60 + s);
    state.pacer.startLossMin = Math.max(0, Math.min(60, parseInt(dom.pacerStartLoss?.value, 10) || 0));
    if (dom.pacerStartLossRange) {
      dom.pacerStartLossRange.value = String(Math.min(30, state.pacer.startLossMin));
    }
    if (dom.pacerStrategy) {
      state.pacer.strategy = dom.pacerStrategy.value || 'even';
    }
    if (dom.pacerRunnerName) {
      state.pacer.customName = dom.pacerRunnerName.value.trim();
      if (!state.pacer.customName) {
        dom.pacerRunnerName.placeholder = `例: ${getDefaultPacerName()}`;
      }
    }
    document.querySelectorAll('#pacer-preset-buttons .chip-btn').forEach((btn) => {
      const val = btn.dataset.presetSec;
      btn.classList.toggle('active', val !== 'limit' && Number(val) === state.pacer.targetTimeSec);
    });
  }

  function renderPacerTab() {
    const ev = getCurrentEvent();
    if (!ev || !dom.pacerSummaryBanner) return;

    const totalKm = ev.distanceKm || 42.195;
    const plan = Ouen.buildVirtualPacerPlan({
      totalKm,
      targetTimeSec: state.pacer.targetTimeSec,
      startLossSec: state.pacer.startLossMin * 60,
      strategy: state.pacer.strategy,
      elevationKeyPoints: ev.elevationSummary?.keyPoints || null,
      extraDistancesKm: (ev.gates || []).map((g) => g.distanceKm)
    });
    state.pacer.lastPlan = plan;

    const evalRes = Ouen.evaluateGateMargins(ev, plan);
    const finishClock = Ouen.formatClockTime(ev.startTime, plan.grossFinishSec).slice(0, 5);

    if (dom.pacerEventBadge) {
      const limitStr = ev.finishDeadline
        ? ` / 制限 ${ev.finishDeadline}`
        : (ev.timeLimitMinutes ? ` / 制限 ${Math.floor(ev.timeLimitMinutes / 60)}時間${ev.timeLimitMinutes % 60 ? (ev.timeLimitMinutes % 60) + '分' : ''}` : '');
      dom.pacerEventBadge.textContent = `${ev.name} (${ev.startTime} スタート${limitStr})`;
    }

    if (dom.pacerAvgPaceBadge) {
      dom.pacerAvgPaceBadge.textContent = Ouen.formatPace(plan.avgPaceSecPerKm);
    }

    if (dom.pacerGateBadge) {
      dom.pacerGateBadge.textContent = evalRes.totalCount > 0
        ? `${evalRes.passedCount}/${evalRes.totalCount}`
        : '-';
    }

    // サマリーバナー
    const statusLabel =
      evalRes.overallStatus === 'out'
        ? '⛔ 関門閉鎖に間に合わない区間があります'
        : evalRes.overallStatus === 'warn'
          ? '⚠️ 余裕10分未満の関門があります（ペース配分・スタートロス要注意）'
          : '✅ 全関門を余裕をもって通過見込み';
    dom.pacerSummaryBanner.className = `pacer-summary-banner status-${evalRes.overallStatus}`;

    const tightText = evalRes.tightestGate
      ? `最厳関門: ${escapeHtml(evalRes.tightestGate.name)} (${evalRes.tightestGate.distanceKm}km) ${escapeHtml(Ouen.formatSignedDuration(evalRes.tightestGate.marginSec))}`
      : '';
    const finMarginText = evalRes.finishMarginSec !== null
      ? `制限余裕: ${escapeHtml(Ouen.formatSignedDuration(evalRes.finishMarginSec))}`
      : '';

    dom.pacerSummaryBanner.innerHTML = `
      <div class="pacer-summary-main">${statusLabel}</div>
      <div class="pacer-summary-metrics">
        <span>ネット ${Ouen.formatSecondsToTime(plan.targetTimeSec)}</span>
        <span>グロス ${Ouen.formatSecondsToTime(plan.grossFinishSec)} (現地 ${finishClock})</span>
        <span>平均 ${Ouen.formatPace(plan.avgPaceSecPerKm)}</span>
        ${tightText ? `<span>${tightText}</span>` : ''}
        ${finMarginText ? `<span>${finMarginText}</span>` : ''}
      </div>
    `;

    // 関門余裕テーブル
    if (dom.pacerGateTable) {
      if (evalRes.gates.length === 0) {
        dom.pacerGateTable.innerHTML = '<tbody><tr><td style="color:var(--text-muted);text-align:center;padding:16px;">この大会には関門時刻データが登録されていません。</td></tr></tbody>';
      } else {
        const gHead = '<thead><tr><th>距離</th><th style="text-align:left;">関門</th><th>通過予想</th><th>閉鎖</th><th>余裕時間</th><th>判定</th></tr></thead>';
        const gBody = evalRes.gates.map((g) => {
          const badgeText = g.status === 'out' ? '⛔ 超過' : g.status === 'warn' ? '⚠️ 注意' : '✅ 余裕';
          const barPct = g.marginSec === null ? 0 : Math.max(4, Math.min(100, (Math.max(0, g.marginSec) / 3600) * 100));
          const barColor = g.status === 'out' ? '#dc2626' : g.status === 'warn' ? '#d97706' : '#059669';
          const locSub = g.location ? `<div style="font-size:0.72rem;color:var(--text-muted);">${escapeHtml(g.location)}</div>` : '';
          return `
            <tr class="pacer-gate-row" data-gate-no="${escapeHtml(g.gateNo)}" data-gate-km="${g.distanceKm}" title="クリックしてコースマップの関門位置を表示">
              <td><strong>${g.distanceKm}km</strong></td>
              <td style="text-align:left;"><div>${escapeHtml(g.name)}</div>${locSub}</td>
              <td><div>${escapeHtml(g.predictedClock.slice(0, 5))}</div><div style="font-size:0.72rem;color:var(--text-muted);">${Ouen.formatSecondsToTime(g.predictedNetSec)}</div></td>
              <td><strong>${escapeHtml(g.closingTime)}</strong></td>
              <td>
                <div style="font-weight:700;color:${barColor};">${escapeHtml(Ouen.formatSignedDuration(g.marginSec))}</div>
                <div class="pacer-margin-bar-bg"><div class="pacer-margin-bar-fill" style="width:${barPct.toFixed(0)}%;background:${barColor};"></div></div>
              </td>
              <td><span class="pacer-status-badge ${g.status}">${badgeText}</span></td>
            </tr>
          `;
        }).join('');
        dom.pacerGateTable.innerHTML = `${gHead}<tbody>${gBody}</tbody>`;

        dom.pacerGateTable.querySelectorAll('.pacer-gate-row').forEach((row) => {
          row.addEventListener('click', () => {
            if (state.courseSim.running) pauseCourseSim();
            const gateUid = `gate_${row.dataset.gateNo}`;
            const gateKm = Number(row.dataset.gateKm);
            const marker = state.maps.courseMarkerById[gateUid];
            if (marker && state.maps.course) {
              state.maps.course.setView(marker.getLatLng(), Math.max(state.maps.course.getZoom(), 14), { animate: true });
              marker.openPopup();
            } else if (!Number.isNaN(gateKm) && state.maps.course) {
              const pos = Geo.interpolateLatLngAtKm(state.courseHover.routePts, gateKm);
              if (pos) state.maps.course.setView(pos, Math.max(state.maps.course.getZoom(), 14), { animate: true });
            }
            if (!Number.isNaN(gateKm)) {
              state.courseHover.pinned = true;
              updateCourseHoverAtKm(gateKm, 'pacer');
            }
          });
        });
      }
    }

    // 5kmごとの目標スプリットテーブル
    if (dom.pacerSplitTable) {
      const cpLabels = {
        cp5k: '5km', cp10k: '10km', cp15k: '15km', cp20k: '20km', half: '中間点',
        cp25k: '25km', cp30k: '30km', cp35k: '35km', cp40k: '40km', finish: 'Finish'
      };
      const sHead = '<thead><tr><th>地点</th><th>区間ラップ</th><th>ペース</th><th>ネット</th><th>現地時刻</th><th>高低差</th></tr></thead>';
      const sBody = plan.checkpoints.map((cp) => {
        const clockStr = Ouen.formatClockTime(ev.startTime, cp.grossSec).slice(0, 5);
        let elevHtml = '--';
        if (cp.elevDiffM !== null) {
          if (cp.elevDiffM > 2) elevHtml = `<span class="elev-diff-up">+${cp.elevDiffM}m</span>`;
          else if (cp.elevDiffM < -2) elevHtml = `<span class="elev-diff-down">${cp.elevDiffM}m</span>`;
          else elevHtml = `${cp.elevDiffM >= 0 ? '+' : ''}${cp.elevDiffM}m`;
        }
        return `
          <tr>
            <td><strong>${cpLabels[cp.key] || `${cp.km}km`}</strong></td>
            <td>${Ouen.formatSecondsToTime(cp.segSec, false)}</td>
            <td><strong>${Ouen.formatPace(cp.paceSecPerKm)}</strong></td>
            <td>${Ouen.formatSecondsToTime(cp.netSec)}</td>
            <td>${clockStr}</td>
            <td>${elevHtml}</td>
          </tr>
        `;
      }).join('');
      dom.pacerSplitTable.innerHTML = `${sHead}<tbody>${sBody}</tbody>`;
    }
  }

  function addVirtualPacerToRunners(jumpToReplay) {
    const ev = getCurrentEvent();
    if (!ev) return;
    readPacerStateFromInputs();
    renderPacerTab();

    const plan = state.pacer.lastPlan;
    if (!plan) return;

    const name = state.pacer.customName || getDefaultPacerName();
    const stratLabel = PACER_STRATEGY_LABELS[plan.strategy] || plan.strategy;
    const note = `仮想ペーサー / 目標ネット ${Ouen.formatSecondsToTime(plan.targetTimeSec)} / ロス${state.pacer.startLossMin}分 / ${stratLabel}`;

    if (jumpToReplay) {
      const existing = state.runners.find((r) => r.id === 'virtual_pacer_main');
      if (existing) {
        existing.name = name;
        existing.note = note;
        existing.selected = true;
        existing.splits = { ...plan.grossSplits };
      } else {
        state.runners.push({
          id: 'virtual_pacer_main',
          name,
          bib: 'PACE',
          color: '#7c3aed',
          mascot: 'visor',
          selected: true,
          note,
          splits: { ...plan.grossSplits }
        });
      }
      saveRunnersForEvent(ev);
      refreshDynamicViews();
      switchTab('replay');
      resetReplay();
      startReplay();
    } else {
      const color = Ouen.RUNNER_COLORS[state.runners.length % Ouen.RUNNER_COLORS.length];
      state.runners.push({
        id: 'virtual_pacer_' + Date.now(),
        name,
        bib: 'PACE',
        color,
        mascot: 'aero',
        selected: true,
        note,
        splits: { ...plan.grossSplits }
      });
      saveRunnersForEvent(ev);
      refreshDynamicViews();
      alert(`「${name}」を比較ランナーに追加しました。レースリプレイや順位表で比較できます。`);
    }
  }

  function refreshDynamicViews() {
    const ev = getCurrentEvent();
    if (!ev) return;
    state.replay.maxSec = calcMaxReplayTime(ev);
    dom.replaySlider.max = String(state.replay.maxSec);
    renderRunnerCards();
    updateReplayView();
    renderStatsTab();
  }

  function fitMapToRoute(map) {
    if (!map) return;
    if (state.maps.routeBounds) {
      map.fitBounds(state.maps.routeBounds, { padding: [24, 24] });
    } else if (state.maps.centerFallback) {
      map.setView(state.maps.centerFallback.center, state.maps.centerFallback.zoom);
    }
  }

  function switchSideTab(sideTab) {
    state.sideTab = sideTab === 'pacer' ? 'pacer' : 'spots';
    document.querySelectorAll('.side-tab-btn').forEach((btn) => {
      const isActive = btn.dataset.sideTab === state.sideTab;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
    });
    document.querySelectorAll('.side-pane').forEach((pane) => {
      pane.classList.toggle('active', pane.id === `side-pane-${state.sideTab}`);
    });
    if (state.sideTab === 'pacer') {
      renderPacerTab();
    }
  }

  function switchPacerSubTab(subTab) {
    state.pacerSubTab = subTab === 'splits' ? 'splits' : 'gates';
    document.querySelectorAll('.pacer-subtab-btn').forEach((btn) => {
      const isActive = btn.dataset.pacerSubtab === state.pacerSubTab;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
    });
    document.querySelectorAll('.pacer-subpane').forEach((pane) => {
      pane.classList.toggle('active', pane.id === `pacer-subpane-${state.pacerSubTab}`);
    });
  }

  function switchTab(tabName) {
    const isPre = tabName === 'map' || tabName === 'pacer';
    state.activePhase = isPre ? 'pre' : 'post';

    if (dom.phaseBtnPre) {
      dom.phaseBtnPre.classList.toggle('active', isPre);
      dom.phaseBtnPre.setAttribute('aria-selected', isPre ? 'true' : 'false');
    }
    if (dom.phaseBtnPost) {
      dom.phaseBtnPost.classList.toggle('active', !isPre);
      dom.phaseBtnPost.setAttribute('aria-selected', !isPre ? 'true' : 'false');
    }
    if (dom.postSubtabs) {
      dom.postSubtabs.style.display = isPre ? 'none' : 'flex';
    }

    if (isPre) {
      stopReplay();
      state.activeTab = 'map';
      document.querySelectorAll('.tab-panel').forEach((p) => {
        p.classList.toggle('active', p.id === 'tab-map');
      });
      if (tabName === 'pacer') {
        switchSideTab('pacer');
      }
      if (state.maps.course) {
        setTimeout(() => {
          state.maps.course.invalidateSize(true);
          if (!state.courseSim.running) fitMapToRoute(state.maps.course);
        }, 80);
      }
      return;
    }

    stopCourseSim(false);
    state.activeTab = tabName;
    state.lastPostTab = tabName;
    document.querySelectorAll('#post-subtabs .tab-btn').forEach((b) => {
      const isActive = b.dataset.tab === tabName;
      b.classList.toggle('active', isActive);
      b.setAttribute('aria-selected', isActive ? 'true' : 'false');
    });
    document.querySelectorAll('.tab-panel').forEach((p) => {
      p.classList.toggle('active', p.id === `tab-${tabName}`);
    });

    if (tabName === 'replay' && state.maps.replay) {
      setTimeout(() => {
        state.maps.replay.invalidateSize(true);
        if (!state.replay.playing) {
          fitMapToRoute(state.maps.replay);
        }
        updateReplayView();
      }, 80);
    }
  }

  function downloadTextFile(content, filename, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  // ========================================================
  // イベントバインド & 起動
  // ========================================================
  function bindEvents() {
    if (dom.phaseBtnPre) {
      dom.phaseBtnPre.addEventListener('click', () => switchTab('map'));
    }
    if (dom.phaseBtnPost) {
      dom.phaseBtnPost.addEventListener('click', () => switchTab(state.lastPostTab || 'replay'));
    }

    document.querySelectorAll('#post-subtabs .tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    document.querySelectorAll('.side-tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchSideTab(btn.dataset.sideTab));
    });

    const btnQuickPacer = $('btn-quick-open-pacer');
    if (btnQuickPacer) {
      btnQuickPacer.addEventListener('click', () => switchSideTab('pacer'));
    }

    document.querySelectorAll('.pacer-subtab-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchPacerSubTab(btn.dataset.pacerSubtab));
    });

    // レース前：高低差シミュレーション再生操作
    if (dom.btnCourseSimToggle) {
      dom.btnCourseSimToggle.addEventListener('click', () => {
        if (state.courseSim.running) pauseCourseSim();
        else startCourseSim(true);
      });
    }
    if (dom.btnCourseSimReset) {
      dom.btnCourseSimReset.addEventListener('click', () => resetCourseSim());
    }
    document.querySelectorAll('#course-sim-speed-group [data-sim-speed]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.courseSim.speed = parseFloat(btn.dataset.simSpeed) || 1.0;
        document.querySelectorAll('#course-sim-speed-group [data-sim-speed]').forEach((b) => {
          b.classList.toggle('active', b === btn);
        });
      });
    });

    const btnPacerSimCourse = $('btn-pacer-sim-course');
    if (btnPacerSimCourse) {
      btnPacerSimCourse.addEventListener('click', () => {
        readPacerStateFromInputs();
        renderPacerTab();
        state.courseSim.km = 0;
        startCourseSim(true);
        if (dom.courseElevSvg) {
          dom.courseElevSvg.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      });
    }

    dom.eventSelector.addEventListener('change', (e) => selectEvent(e.target.value));

    document.querySelectorAll('#map-tile-buttons .chip-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchMapTile(btn.dataset.tile));
    });

    document.querySelectorAll('#map-filter-buttons .chip-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.spotFilter = btn.dataset.filter;
        document.querySelectorAll('#map-filter-buttons .chip-btn').forEach((b) => b.classList.toggle('active', b === btn));
        renderCourseMapAndList();
      });
    });

    dom.btnReplayToggle.addEventListener('click', () => {
      if (state.replay.playing) stopReplay();
      else startReplay();
    });

    dom.btnReplayReset.addEventListener('click', resetReplay);

    dom.replaySlider.addEventListener('input', (e) => {
      stopReplay();
      state.replay.elapsedSec = Number(e.target.value);
      updateReplayView();
    });

    document.querySelectorAll('.speed-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.replay.speed = Number(btn.dataset.speed);
        document.querySelectorAll('.speed-btn').forEach((b) => b.classList.toggle('active', b === btn));
      });
    });

    // コース進捗シミュレーター ズーム操作
    const syncTrackZoomButtons = () => {
      document.querySelectorAll('[data-zoom-mode]').forEach((b) => {
        b.classList.toggle('active', b.dataset.zoomMode === state.replay.zoom.mode);
      });
      document.querySelectorAll('[data-zoom-span]').forEach((b) => {
        b.classList.toggle('active', Number(b.dataset.zoomSpan) === state.replay.zoom.span && state.replay.zoom.mode === 'event');
      });
    };
    document.querySelectorAll('[data-zoom-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.replay.zoom.mode = btn.dataset.zoomMode;
        state.replay.view.ready = false;
        syncTrackZoomButtons();
        updateReplayView();
      });
    });
    document.querySelectorAll('[data-zoom-span]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.replay.zoom.span = Number(btn.dataset.zoomSpan);
        state.replay.zoom.mode = 'event';
        state.replay.view.ready = false;
        syncTrackZoomButtons();
        updateReplayView();
      });
    });

    // ランナー操作
    $('btn-select-all').addEventListener('click', () => {
      state.runners.forEach((r) => (r.selected = true));
      saveRunnersForEvent(getCurrentEvent());
      refreshDynamicViews();
    });

    $('btn-deselect-all').addEventListener('click', () => {
      state.runners.forEach((r) => (r.selected = false));
      saveRunnersForEvent(getCurrentEvent());
      refreshDynamicViews();
    });

    $('btn-reset-runners').addEventListener('click', () => {
      const ev = getCurrentEvent();
      if (!ev) return;
      try { localStorage.removeItem(getRunnerStorageKey(ev.id)); } catch (e) {}
      state.runners = loadRunnersForEvent(ev);
      refreshDynamicViews();
    });

    $('btn-add-runner').addEventListener('click', () => openRunnerModal(null));
    $('btn-save-runner').addEventListener('click', saveRunnerFromModal);

    // 応援naviモーダル
    $('btn-open-ouen-modal').addEventListener('click', () => {
      $('ouen-runner-name').value = '';
      $('ouen-raw-text').value = '';
      $('modal-ouen').classList.add('open');
    });

    $('btn-submit-ouen').addEventListener('click', () => {
      const ev = getCurrentEvent();
      const raw = $('ouen-raw-text').value.trim();
      const parsed = Ouen.parseOuenNaviText(raw);
      const validCnt = parsed ? Object.values(parsed).filter((v) => typeof v === 'number' && v > 0).length : 0;
      if (validCnt < 2) {
        alert('タイムを読み取れませんでした。「5km 00:25:30」のような形式で貼り付けてください。');
        return;
      }
      const name = $('ouen-runner-name').value.trim() || `追加ランナー${state.runners.length + 1}`;
      const color = Ouen.RUNNER_COLORS[state.runners.length % Ouen.RUNNER_COLORS.length];
      state.runners.push({
        id: 'runner_' + Date.now(),
        name,
        bib: '',
        color,
        mascot: Mascot ? Mascot.getDefaultMascotId(ev?.id, state.runners.length) : 'rabbit',
        selected: true,
        note: '応援naviテキストから取込',
        splits: parsed
      });
      saveRunnersForEvent(ev);
      $('modal-ouen').classList.remove('open');
      refreshDynamicViews();
    });

    // モーダル閉じる
    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => $(btn.dataset.closeModal).classList.remove('open'));
    });

    // エクスポート
    $('btn-export-csv').addEventListener('click', () => {
      const ev = getCurrentEvent();
      const headers = ['名前', 'ゼッケン', 'Start', '5km', '10km', '15km', '20km', 'Half', '25km', '30km', '35km', '40km', 'Finish'];
      const rows = [headers.join(',')];
      state.runners.forEach((r) => {
        const cols = [r.name, r.bib || ''];
        Ouen.CHECKPOINT_ORDER.forEach((k) => {
          cols.push(typeof r.splits?.[k] === 'number' ? Ouen.formatSecondsToTime(r.splits[k]) : '');
        });
        rows.push(cols.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','));
      });
      downloadTextFile('\uFEFF' + rows.join('\r\n'), `${ev.id}_splits.csv`, 'text/csv;charset=utf-8;');
    });

    $('btn-export-runners-json').addEventListener('click', () => {
      const ev = getCurrentEvent();
      downloadTextFile(JSON.stringify(state.runners, null, 2), `${ev.id}_runners.json`, 'application/json');
    });

    $('btn-download-current-event').addEventListener('click', () => {
      const ev = getCurrentEvent();
      downloadTextFile(JSON.stringify(ev, null, 2), `${ev.id}.json`, 'application/json');
    });

    // GPXファイル読込
    $('btn-upload-gpx').addEventListener('click', () => $('input-gpx-file').click());
    $('input-gpx-file').addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const ev = getCurrentEvent();
          const parsed = Geo.parseGPX(reader.result, ev.distanceKm);
          ev.route = {
            sourceType: 'gpx',
            gpxFile: file.name,
            points: parsed.points
          };
          if (parsed.elevationKeyPoints.length >= 2) {
            const elevs = parsed.elevationKeyPoints.map((p) => p.elevationM);
            const minE = Math.min(...elevs);
            const maxE = Math.max(...elevs);
            ev.elevationSummary = {
              minElevationM: Math.round(minE),
              maxElevationM: Math.round(maxE),
              elevationDiffM: Math.round(maxE - minE),
              notes: `GPX (${file.name}) から自動生成`,
              keyPoints: parsed.elevationKeyPoints
            };
          }
          selectEvent(ev.id);
          alert(`GPX「${file.name}」を取り込みました（${parsed.pointCount}座標点）。`);
        } catch (err) {
          alert(`GPX読込エラー: ${err.message}`);
        }
      };
      reader.readAsText(file, 'utf-8');
      e.target.value = '';
    });

    // 大会JSON読込
    $('btn-upload-event-json').addEventListener('click', () => $('input-event-json-file').click());
    $('input-event-json-file').addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(reader.result);
          if (!parsed.id || !parsed.name) {
            throw new Error('id と name は必須です');
          }
          state.eventCache[parsed.id] = parsed;
          upsertEventIndex(parsed);
          selectEvent(parsed.id);
          alert(`大会データ「${parsed.name}」を読み込みました。`);
        } catch (err) {
          alert(`JSON読込エラー: ${err.message}`);
        }
      };
      reader.readAsText(file, 'utf-8');
      e.target.value = '';
    });

    function onFilterChanged() {
      state.filters.prefecture = dom.filterPrefecture ? dom.filterPrefecture.value : '';
      state.filters.keyword = dom.filterKeyword ? dom.filterKeyword.value : '';
      const filtered = renderEventSelector();
      if (filtered.length > 0 && !filtered.some((ev) => ev.id === state.currentEventId)) {
        selectEvent(filtered[0].id);
      }
    }

    if (dom.filterPrefecture) {
      dom.filterPrefecture.addEventListener('change', onFilterChanged);
    }
    if (dom.filterKeyword) {
      dom.filterKeyword.addEventListener('input', onFilterChanged);
    }

    // 目標タイム＆関門余裕シミュレーター操作
    const onPacerInputChanged = () => {
      readPacerStateFromInputs();
      renderPacerTab();
      if (state.courseHover.km !== null) {
        updateCourseHoverAtKm(state.courseHover.km, 'pacer');
      }
    };

    [dom.pacerHours, dom.pacerMinutes, dom.pacerSeconds, dom.pacerStartLoss, dom.pacerStrategy, dom.pacerRunnerName]
      .filter(Boolean)
      .forEach((el) => el.addEventListener('input', onPacerInputChanged));

    if (dom.pacerStrategy) {
      dom.pacerStrategy.addEventListener('change', onPacerInputChanged);
    }

    if (dom.pacerStartLossRange) {
      dom.pacerStartLossRange.addEventListener('input', () => {
        if (dom.pacerStartLoss) dom.pacerStartLoss.value = dom.pacerStartLossRange.value;
        onPacerInputChanged();
      });
    }

    document.querySelectorAll('#pacer-preset-buttons .chip-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = btn.dataset.presetSec;
        if (val === 'limit') {
          const ev = getCurrentEvent();
          let limitSec = 21600; // default 6h
          if (ev?.finishDeadline) {
            const cSec = Ouen.computeGateClosingElapsedSec(ev.startTime, ev.finishDeadline);
            if (cSec && cSec > 3600) limitSec = cSec;
          } else if (ev?.timeLimitMinutes) {
            limitSec = ev.timeLimitMinutes * 60;
          }
          const lossSec = state.pacer.startLossMin * 60;
          state.pacer.targetTimeSec = Math.max(3600, limitSec - lossSec - 300);
        } else {
          state.pacer.targetTimeSec = Number(val) || 14340;
        }
        syncPacerInputsFromState();
        if (val === 'limit') {
          document.querySelectorAll('#pacer-preset-buttons .chip-btn').forEach((b) => {
            b.classList.toggle('active', b === btn);
          });
        }
        renderPacerTab();
      });
    });

    if (dom.btnPacerReplay) {
      dom.btnPacerReplay.addEventListener('click', () => addVirtualPacerToRunners(true));
    }
    if (dom.btnPacerAdd) {
      dom.btnPacerAdd.addEventListener('click', () => addVirtualPacerToRunners(false));
    }

    // 初回ガイド・アプリ紹介の表示切替＆クイック導線
    const WELCOME_STORAGE_KEY = 'marathonViewerOSS_welcomeDismissed_v1';
    const setWelcomeVisible = (visible, persistDismiss = false) => {
      if (!dom.welcomeGuide) return;
      dom.welcomeGuide.classList.toggle('is-collapsed', !visible);
      if (dom.btnToggleWelcome) {
        dom.btnToggleWelcome.classList.toggle('btn-primary', visible);
      }
      if (persistDismiss) {
        try {
          if (visible) localStorage.removeItem(WELCOME_STORAGE_KEY);
          else localStorage.setItem(WELCOME_STORAGE_KEY, '1');
        } catch (e) {}
      }
    };

    if (dom.welcomeEventCount && state.eventIndex.length > 0) {
      dom.welcomeEventCount.textContent = String(state.eventIndex.length);
    }

    let welcomeDismissed = false;
    try {
      welcomeDismissed = localStorage.getItem(WELCOME_STORAGE_KEY) === '1';
    } catch (e) {}
    setWelcomeVisible(!welcomeDismissed, false);

    if (dom.btnCloseWelcome) {
      dom.btnCloseWelcome.addEventListener('click', () => setWelcomeVisible(false, true));
    }
    if (dom.btnToggleWelcome) {
      dom.btnToggleWelcome.addEventListener('click', () => {
        const isHidden = dom.welcomeGuide && dom.welcomeGuide.classList.contains('is-collapsed');
        setWelcomeVisible(isHidden, true);
        if (isHidden && dom.welcomeGuide) {
          dom.welcomeGuide.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });
    }

    document.querySelectorAll('[data-welcome-action]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const action = btn.dataset.welcomeAction;
        setWelcomeVisible(false, true);
        if (action === 'replay') {
          switchTab('replay');
          resetReplay();
          startReplay();
        } else if (action === 'pacer') {
          switchTab('pacer');
        } else {
          switchTab('map');
          switchSideTab('spots');
        }
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    });

    document.querySelectorAll('[data-lightbox-src]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const modal = $('modal-guide-image');
        const img = $('guide-lightbox-img');
        const cap = $('modal-guide-caption');
        if (!modal || !img) return;
        img.src = btn.dataset.lightboxSrc;
        if (cap) cap.textContent = btn.dataset.lightboxCaption || '画面プレビュー';
        modal.classList.add('open');
      });
    });

    const guideModal = $('modal-guide-image');
    if (guideModal) {
      guideModal.addEventListener('click', (e) => {
        if (e.target === guideModal) guideModal.classList.remove('open');
      });
    }
  }

  function init() {
    dom.welcomeGuide = $('welcome-guide');
    dom.welcomeEventCount = $('welcome-event-count');
    dom.btnCloseWelcome = $('btn-close-welcome');
    dom.btnToggleWelcome = $('btn-toggle-welcome');
    dom.phaseBtnPre = $('phase-btn-pre');
    dom.phaseBtnPost = $('phase-btn-post');
    dom.postSubtabs = $('post-subtabs');
    dom.btnCourseSimToggle = $('btn-course-sim-toggle');
    dom.btnCourseSimReset = $('btn-course-sim-reset');
    dom.filterPrefecture = $('filter-prefecture');
    dom.filterKeyword = $('filter-keyword');
    dom.eventSelector = $('event-selector');
    dom.eventMetaChips = $('event-meta-chips');
    dom.courseNotice = $('course-notice');
    dom.mapCardTitle = $('map-card-title');
    dom.spotCountBadge = $('spot-count-badge');
    dom.spotList = $('spot-list');
    dom.elevSummaryText = $('elev-summary-text');
    dom.elevHoverReadout = $('elev-hover-readout');
    dom.courseElevSvg = $('course-elev-svg');

    dom.pacerEventBadge = $('pacer-event-badge');
    dom.pacerHours = $('pacer-hours');
    dom.pacerMinutes = $('pacer-minutes');
    dom.pacerSeconds = $('pacer-seconds');
    dom.pacerStartLoss = $('pacer-start-loss');
    dom.pacerStartLossRange = $('pacer-start-loss-range');
    dom.pacerStrategy = $('pacer-strategy');
    dom.pacerRunnerName = $('pacer-runner-name');
    dom.btnPacerReplay = $('btn-pacer-replay');
    dom.btnPacerAdd = $('btn-pacer-add');
    dom.pacerSummaryBanner = $('pacer-summary-banner');
    dom.pacerGateBadge = $('pacer-gate-badge');
    dom.pacerGateTable = $('pacer-gate-table');
    dom.pacerAvgPaceBadge = $('pacer-avg-pace-badge');
    dom.pacerSplitTable = $('pacer-split-table');

    dom.btnReplayToggle = $('btn-replay-toggle');
    dom.btnReplayReset = $('btn-replay-reset');
    dom.replayElapsed = $('replay-elapsed');
    dom.replayClock = $('replay-clock');
    dom.replaySlider = $('replay-slider');
    dom.checkpointJumps = $('checkpoint-jumps');
    dom.chkFollowLeader = $('chk-follow-leader');
    dom.replayRunnerCount = $('replay-runner-count');
    dom.barchartContainer = $('barchart-container');
    dom.replayElevSvg = $('replay-elev-svg');
    dom.overtakeLog = $('overtake-log');

    dom.bumpChartSvg = $('bump-chart-svg');
    dom.splitTable = $('split-table');
    dom.runnerCards = $('runner-cards');

    initMaps();
    syncPacerInputsFromState();
    bindEvents();
    renderPrefectureFilter();
    renderEventSelector();

    if (state.eventIndex.length > 0) {
      const urlParamId = new URLSearchParams(window.location.search).get('event');
      const hasParam = urlParamId && state.eventIndex.some((e) => e.id === urlParamId);
      selectEvent(hasParam ? urlParamId : state.eventIndex[0].id);
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
