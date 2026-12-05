/**
 * MarathonViewerOSS - ランナーキャラクターSVG＆走行アニメーションヘルパー
 * 海峡コース進捗シミュレーター型の関節可動ランナー（脚・腕・前傾・フィニッシュポーズ）を
 * 複数のスタイルバリエーションで描画します。
 */
(function (window) {
  'use strict';

  const MASCOT_CATALOG = [
    { id: 'cap', label: '🧢 キャップランナー' },
    { id: 'headband', label: '🎀 ハチマキランナー' },
    { id: 'visor', label: '🕶️ バイザー＆サングラス' },
    { id: 'ponytail', label: '🏃‍♀️ ポニーテール' },
    { id: 'bandana', label: '🧣 バンダナランナー' },
    { id: 'aero', label: '⚡ エリートサングラス' },
    { id: 'beanie', label: '🎩 ニット帽ランナー' }
  ];

  // 旧バージョンの動物IDがlocalStorageに残っている場合の互換マップ
  const LEGACY_STYLE_MAP = {
    deer: 'cap',
    fugu: 'headband',
    cow: 'visor',
    rabbit: 'ponytail',
    bear: 'bandana',
    cat: 'aero',
    shiba: 'beanie'
  };

  function getDefaultMascotId(eventId, index) {
    const order = ['cap', 'headband', 'visor', 'ponytail', 'bandana', 'aero', 'beanie'];
    return order[Math.abs(index || 0) % order.length];
  }

  function resolveMascotId(runner, eventId, index) {
    if (runner && runner.mascot) {
      if (MASCOT_CATALOG.some((m) => m.id === runner.mascot)) {
        return runner.mascot;
      }
      if (LEGACY_STYLE_MAP[runner.mascot]) {
        return LEGACY_STYLE_MAP[runner.mascot];
      }
    }
    return getDefaultMascotId(eventId, index);
  }

  function buildHeadgearSvg(styleId, head, color, phase, pose) {
    const hx = head.x;
    const hy = head.y;
    const flutter = pose === 'run' ? Math.sin(phase * 1.4) * 2.2 : 0;

    switch (styleId) {
      case 'headband':
        return `
          <!-- 髪 -->
          <path d="M ${(hx - 5.2).toFixed(1)} ${(hy - 0.5).toFixed(1)} A 5.3 5.3 0 0 1 ${(hx + 4.8).toFixed(1)} ${(hy - 2.2).toFixed(1)} Q ${(hx + 1.5).toFixed(1)} ${(hy - 4.2).toFixed(1)} ${(hx - 5.2).toFixed(1)} ${(hy - 0.5).toFixed(1)} Z" fill="#1e293b"/>
          <!-- ハチマキ本体＆なびくリボン -->
          <line x1="${(hx - 5.3).toFixed(1)}" y1="${(hy - 1.5).toFixed(1)}" x2="${(hx + 5.1).toFixed(1)}" y2="${(hy - 2.1).toFixed(1)}" stroke="#ffffff" stroke-width="2.1" stroke-linecap="round"/>
          <line x1="${(hx - 5.1).toFixed(1)}" y1="${(hy - 1.5).toFixed(1)}" x2="${(hx - 11.2).toFixed(1)}" y2="${(hy - 2.6 + flutter).toFixed(1)}" stroke="${color}" stroke-width="1.9" stroke-linecap="round"/>
          <line x1="${(hx - 5.1).toFixed(1)}" y1="${(hy - 1.1).toFixed(1)}" x2="${(hx - 10.2).toFixed(1)}" y2="${(hy + 0.4 + flutter * 0.7).toFixed(1)}" stroke="#ffffff" stroke-width="1.5" stroke-linecap="round"/>
        `;
      case 'visor':
        return `
          <!-- 髪 -->
          <path d="M ${(hx - 5.0).toFixed(1)} ${(hy - 1.0).toFixed(1)} A 5.2 5.2 0 0 1 ${(hx + 4.2).toFixed(1)} ${(hy - 3.2).toFixed(1)} Z" fill="#334155"/>
          <!-- サンバイザー -->
          <line x1="${(hx - 5.3).toFixed(1)}" y1="${(hy - 1.8).toFixed(1)}" x2="${(hx + 5.2).toFixed(1)}" y2="${(hy - 2.0).toFixed(1)}" stroke="${color}" stroke-width="2.4" stroke-linecap="round"/>
          <line x1="${(hx + 3.6).toFixed(1)}" y1="${(hy - 2.0).toFixed(1)}" x2="${(hx + 9.2).toFixed(1)}" y2="${(hy - 1.2).toFixed(1)}" stroke="${color}" stroke-width="2.2" stroke-linecap="round"/>
          <!-- サングラス -->
          <rect x="${(hx + 1.2).toFixed(1)}" y="${(hy - 1.2).toFixed(1)}" width="4.4" height="2.2" rx="1" fill="#0f172a"/>
        `;
      case 'ponytail':
        return `
          <!-- 髪＆揺れるポニーテール -->
          <path d="M ${(hx - 5.3).toFixed(1)} ${(hy - 0.2).toFixed(1)} A 5.3 5.3 0 0 1 ${(hx + 4.8).toFixed(1)} ${(hy - 1.8).toFixed(1)} Q ${(hx + 1.0).toFixed(1)} ${(hy - 3.0).toFixed(1)} ${(hx - 5.3).toFixed(1)} ${(hy - 0.2).toFixed(1)} Z" fill="#451a03"/>
          <path d="M ${(hx - 5.0).toFixed(1)} ${(hy - 1.4).toFixed(1)} Q ${(hx - 9.8).toFixed(1)} ${(hy - 3.8 + flutter).toFixed(1)} ${(hx - 12.2).toFixed(1)} ${(hy + 1.4 + flutter * 1.1).toFixed(1)}" fill="none" stroke="#451a03" stroke-width="3.2" stroke-linecap="round"/>
          <circle cx="${(hx - 5.2).toFixed(1)}" cy="${(hy - 1.5).toFixed(1)}" r="1.5" fill="${color}"/>
        `;
      case 'bandana':
        return `
          <!-- バンダナ -->
          <path d="M ${(hx - 5.3).toFixed(1)} ${(hy - 0.8).toFixed(1)} A 5.3 5.3 0 0 1 ${(hx + 5.2).toFixed(1)} ${(hy - 1.0).toFixed(1)} Z" fill="${color}"/>
          <path d="M ${(hx - 5.0).toFixed(1)} ${(hy - 1.2).toFixed(1)} L ${(hx - 9.4).toFixed(1)} ${(hy - 3.0 + flutter * 0.6).toFixed(1)} L ${(hx - 8.6).toFixed(1)} ${(hy + 0.6 + flutter * 0.6).toFixed(1)} Z" fill="${color}"/>
          <line x1="${(hx - 4.8).toFixed(1)}" y1="${(hy - 1.2).toFixed(1)}" x2="${(hx + 4.8).toFixed(1)}" y2="${(hy - 1.3).toFixed(1)}" stroke="#ffffff" stroke-width="1.1" stroke-dasharray="2,2"/>
        `;
      case 'aero':
        return `
          <!-- スポーティヘア -->
          <path d="M ${(hx - 5.4).toFixed(1)} ${(hy - 0.8).toFixed(1)} A 5.4 5.4 0 0 1 ${(hx + 5.0).toFixed(1)} ${(hy - 1.8).toFixed(1)} L ${(hx + 2.0).toFixed(1)} ${(hy - 3.2).toFixed(1)} L ${(hx - 5.4).toFixed(1)} ${(hy - 0.8).toFixed(1)} Z" fill="#0f172a"/>
          <!-- ラップアラウンド・レーシングサングラス -->
          <path d="M ${(hx + 0.2).toFixed(1)} ${(hy - 1.3).toFixed(1)} L ${(hx + 5.8).toFixed(1)} ${(hy - 1.0).toFixed(1)} L ${(hx + 5.0).toFixed(1)} ${(hy + 1.1).toFixed(1)} L ${(hx + 0.8).toFixed(1)} ${(hy + 0.7).toFixed(1)} Z" fill="#0ea5e9" stroke="#0f172a" stroke-width="0.9"/>
        `;
      case 'beanie':
        return `
          <!-- ニット帽＆ポンポン -->
          <path d="M ${(hx - 5.4).toFixed(1)} ${(hy - 0.8).toFixed(1)} A 5.4 5.8 0 0 1 ${(hx + 5.3).toFixed(1)} ${(hy - 0.8).toFixed(1)} Z" fill="${color}"/>
          <line x1="${(hx - 5.4).toFixed(1)}" y1="${(hy - 0.8).toFixed(1)}" x2="${(hx + 5.3).toFixed(1)}" y2="${(hy - 0.8).toFixed(1)}" stroke="#ffffff" stroke-width="2" stroke-linecap="round"/>
          <circle cx="${(hx - 1.0).toFixed(1)}" cy="${(hy - 7.0).toFixed(1)}" r="2.2" fill="#ffffff" stroke="${color}" stroke-width="1"/>
        `;
      case 'cap':
      default:
        return `
          <!-- キャップ（海峡シミュレーター標準スタイル） -->
          <path d="M ${(hx - 5.2).toFixed(1)} ${(hy - 0.6).toFixed(1)} A 5.2 5.2 0 0 1 ${(hx + 5.2).toFixed(1)} ${(hy - 0.6).toFixed(1)} Z" fill="${color}"/>
          <line x1="${(hx + 4.0).toFixed(1)}" y1="${(hy - 1.0).toFixed(1)}" x2="${(hx + 8.6).toFixed(1)}" y2="${(hy - 0.4).toFixed(1)}" stroke="${color}" stroke-width="2.1" stroke-linecap="round"/>
        `;
    }
  }

  /**
   * 関節可動の走るランナーSVGグループを生成（足元が原点 (0,0)、高さ約42px）
   * 海峡コース進捗シミュレーターと同じキネマティクスで脚・腕・前傾・ゴールポーズを描画。
   */
  function renderRunnerFigureGroup(styleId, color, phase, lean, pose) {
    const jersey = color || '#2563eb';
    const ph = typeof phase === 'number' ? phase : 0.7;
    const ln = typeof lean === 'number' ? lean : 0.28;
    const ps = pose || 'run';

    const hip = { x: 0, y: -19 };
    const sh = { x: hip.x + Math.sin(ln) * 13, y: hip.y - Math.cos(ln) * 13 };
    const head = { x: sh.x + Math.sin(ln) * 7 + 1, y: sh.y - Math.cos(ln) * 7 };
    const SKIN = '#f5c9a0';
    const pt = (p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`;

    const leg = (p) => {
      const a = ps === 'run' ? 0.95 * Math.sin(p) : 0.08 * (p > 3 ? 1 : -1);
      const knee = { x: hip.x + 10 * Math.sin(a), y: hip.y + 10 * Math.cos(a) };
      const flex = ps === 'run' ? 0.35 + 0.95 * (0.5 - 0.5 * Math.sin(p - 0.7)) : 0.05;
      const b = a - flex;
      const ankle = { x: knee.x + 10 * Math.sin(b), y: knee.y + 10 * Math.cos(b) };
      return { knee, ankle, foot: { x: ankle.x + 4, y: ankle.y + 0.6 } };
    };

    const arm = (p, side) => {
      if (ps === 'finish') {
        const el = { x: sh.x + side * 4.2, y: sh.y - 6.2 };
        return { el, hand: { x: el.x + side * 3.0, y: el.y - 6.2 } };
      }
      const c = ps === 'run' ? -0.9 * Math.sin(p) : 0.1 * side;
      const el = { x: sh.x + 7 * Math.sin(c), y: sh.y + 7 * Math.cos(c) };
      const d = c + (ps === 'run' ? 1.9 : 0.4);
      return { el, hand: { x: el.x + 6.5 * Math.sin(d), y: el.y + 6.5 * Math.cos(d) } };
    };

    const legFar = leg(ph + Math.PI);
    const legNear = leg(ph);
    const armFar = arm(ph, 1);
    const armNear = arm(ph + Math.PI, -1);
    const lowest = Math.max(legFar.ankle.y, legNear.ankle.y) + 1;
    const mid = { x: (hip.x + sh.x) / 2, y: (hip.y + sh.y) / 2 };

    const legSvg = (l, op, cls) => `
      <g class="${cls}">
        <polyline points="${pt(hip)} ${pt(l.knee)} ${pt(l.ankle)}" fill="none" stroke="#334155" stroke-width="4.4" stroke-linecap="round" stroke-linejoin="round" opacity="${op}"/>
        <line x1="${l.ankle.x.toFixed(1)}" y1="${l.ankle.y.toFixed(1)}" x2="${l.foot.x.toFixed(1)}" y2="${l.foot.y.toFixed(1)}" stroke="#f8fafc" stroke-width="3.4" stroke-linecap="round" opacity="${op}"/>
      </g>`;

    const armSvg = (a, op, cls) => `
      <g class="${cls}">
        <polyline points="${pt(sh)} ${pt(a.el)} ${pt(a.hand)}" fill="none" stroke="${SKIN}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" opacity="${op}"/>
      </g>`;

    const headgear = buildHeadgearSvg(styleId, head, jersey, ph, ps);

    return `
      <ellipse cx="0" cy="0" rx="13" ry="3" fill="rgba(15,23,42,0.26)"/>
      <g class="mascot-body" transform="translate(0, ${(-lowest).toFixed(1)})">
        ${armSvg(armFar, 0.65, 'mascot-arm-l')}
        ${legSvg(legFar, 0.72, 'mascot-leg-l')}
        <line x1="${hip.x.toFixed(1)}" y1="${hip.y.toFixed(1)}" x2="${sh.x.toFixed(1)}" y2="${sh.y.toFixed(1)}" stroke="${jersey}" stroke-width="8.5" stroke-linecap="round"/>
        <rect x="${(mid.x - 2.6).toFixed(1)}" y="${(mid.y - 3.2).toFixed(1)}" width="5.2" height="6.4" rx="1" fill="#ffffff" opacity="0.92"/>
        <circle cx="${head.x.toFixed(1)}" cy="${head.y.toFixed(1)}" r="5.2" fill="${SKIN}"/>
        ${headgear}
        ${legSvg(legNear, 1, 'mascot-leg-r')}
        ${armSvg(armNear, 1, 'mascot-arm-r')}
      </g>
    `;
  }

  /**
   * 地図ピン・バーチャート・カード用の走るランナーSVGを生成
   */
  function renderRunningMascotSvg(mascotId, color, sizePx, phase, pose) {
    const size = sizePx || 38;
    const jersey = color || '#2563eb';
    const ph = typeof phase === 'number' ? phase : 0.75;
    const ps = pose || 'run';
    const figure = renderRunnerFigureGroup(mascotId, jersey, ph, ps === 'run' ? 0.28 : 0.08, ps);
    return `
      <svg class="mascot-svg runner-figure-svg" width="${size}" height="${Math.round(size * 1.15)}" viewBox="-20 -48 40 54" aria-hidden="true">
        ${figure}
      </svg>
    `;
  }

  /**
   * 簡易高低差SVG内（<svg>内）に埋め込めるランナーグループ
   */
  function renderElevationMascotGroup(mascotId, color, cx, cy, phase, lean, pose) {
    const jersey = color || '#2563eb';
    const figure = renderRunnerFigureGroup(mascotId, jersey, phase, lean, pose);
    return `
      <g transform="translate(${Number(cx).toFixed(1)}, ${Number(cy).toFixed(1)}) scale(0.75)">
        ${figure}
      </g>
    `;
  }

  window.MarathonMascotHelper = {
    MASCOT_CATALOG,
    getDefaultMascotId,
    resolveMascotId,
    renderRunnerFigureGroup,
    renderRunningMascotSvg,
    renderElevationMascotGroup
  };
})(window);
