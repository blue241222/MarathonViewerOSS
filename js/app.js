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

  const initialCache = {};
  initialBundle.forEach((ev) => {
    initialCache[ev.id] = ev;
  });

  const state = {
    eventIndex: initialIndex,
    eventCache: initialCache,
    filters: {
      prefecture: '',
      keyword: ''
    },
    currentEventId: null,
    activeTab: 'map',
    currentTile: 'gsi_pale',
    spotFilter: 'all',
    runners: [],
    replay: {
      playing: false,
      elapsedSec: 0,
      maxSec: 21600,
      speed: 300,
      rafId: null,
      lastFrameTs: null,
      prevRanks: {},
      overtakeLogs: []
    },
    maps: {
      course: null,
      courseTileLayer: null,
      courseRouteLayer: null,
      courseMarkersLayer: null,
      courseMarkerById: {},
      replay: null,
      replayTileLayer: null,
      replayRouteLayer: null,
      replayRunnersLayer: null,
      replayRunnerMarkers: {},
      routeBounds: null,
      centerFallback: null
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
      el.addEventListener('click', () => {
        const marker = state.maps.courseMarkerById[el.dataset.uid];
        if (marker && state.maps.course) {
          state.maps.course.setView(marker.getLatLng(), Math.max(state.maps.course.getZoom(), 14), { animate: true });
          marker.openPopup();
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
        ${runnerSvg}
      </svg>
    `;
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

    // 高低差SVG
    renderElevationSvg(dom.replayElevSvg, ev, true);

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
        const tooltipText = `${idx + 1}位 ${item.runner.name} (${item.km.toFixed(1)}km)`;

        let entry = state.maps.replayRunnerMarkers[rId];
        if (!entry || entry.mascotId !== mascotId || entry.color !== item.runner.color || entry.name !== item.runner.name) {
          if (entry) {
            state.maps.replayRunnersLayer.removeLayer(entry.marker);
          }
          const shortName = escapeHtml(getShortRunnerName(item.runner.name));
          const spriteHtml = Mascot
            ? Mascot.renderRunningMascotSvg(mascotId, item.runner.color, 34)
            : `<div style="background:${item.runner.color};color:#fff;width:26px;height:26px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:12px;border:2px solid #fff;">${escapeHtml((item.runner.name || '?').slice(0, 1))}</div>`;
          const icon = L.divIcon({
            className: 'runner-map-pin',
            html: `
              <div class="mascot-pin-wrap" style="--runner-color:${item.runner.color};">
                <div class="mascot-sprite">${spriteHtml}</div>
                <div class="mascot-name-pill">${shortName}</div>
              </div>
            `,
            iconSize: [56, 52],
            iconAnchor: [28, 38]
          });
          const marker = L.marker(pos, { icon, zIndexOffset: 500 - idx })
            .bindTooltip(tooltipText, { direction: 'top', offset: [0, -28] })
            .addTo(state.maps.replayRunnersLayer);
          entry = { marker, mascotId, color: item.runner.color, name: item.runner.name };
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
            wrap.classList.toggle('mascot-running', isRunning);
            wrap.classList.toggle('mascot-finished', item.finished);
            wrap.classList.toggle('mascot-flip', Boolean(isFacingLeft));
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
        const prevT = prevKey === 'start' ? 0 : r.splits?.[prevKey];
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
        const prevT = prevKey === 'start' ? 0 : r.splits?.[prevKey];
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
    renderCourseMapAndList();
    renderElevationSvg(dom.courseElevSvg, ev, false);
    refreshDynamicViews();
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

  function switchTab(tabName) {
    state.activeTab = tabName;
    document.querySelectorAll('.tab-btn').forEach((b) => {
      const isActive = b.dataset.tab === tabName;
      b.classList.toggle('active', isActive);
      b.setAttribute('aria-selected', isActive ? 'true' : 'false');
    });
    document.querySelectorAll('.tab-panel').forEach((p) => {
      p.classList.toggle('active', p.id === `tab-${tabName}`);
    });

    if (tabName === 'map' && state.maps.course) {
      setTimeout(() => {
        state.maps.course.invalidateSize(true);
        fitMapToRoute(state.maps.course);
      }, 80);
    }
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
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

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
  }

  function init() {
    dom.filterPrefecture = $('filter-prefecture');
    dom.filterKeyword = $('filter-keyword');
    dom.eventSelector = $('event-selector');
    dom.eventMetaChips = $('event-meta-chips');
    dom.courseNotice = $('course-notice');
    dom.mapCardTitle = $('map-card-title');
    dom.spotCountBadge = $('spot-count-badge');
    dom.spotList = $('spot-list');
    dom.elevSummaryText = $('elev-summary-text');
    dom.courseElevSvg = $('course-elev-svg');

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
