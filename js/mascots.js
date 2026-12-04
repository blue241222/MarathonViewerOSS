/**
 * MarathonViewerOSS - マスコットキャラクターSVG＆アニメーションヘルパー
 * すべての大会で使える可愛い走るマスコットキャラクター群を提供します。
 */
(function (window) {
  'use strict';

  const MASCOT_CATALOG = [
    { id: 'deer', label: '🦌 しかランナー' },
    { id: 'fugu', label: '🐡 ふぐランナー' },
    { id: 'cow', label: '🐄 うしランナー' },
    { id: 'rabbit', label: '🐰 うさぎランナー' },
    { id: 'bear', label: '🐻 くまランナー' },
    { id: 'cat', label: '🐱 ねこランナー' },
    { id: 'shiba', label: '🐶 しば犬ランナー' }
  ];

  function getDefaultMascotId(eventId, index) {
    const id = String(eventId || '').toLowerCase();
    let order = ['rabbit', 'bear', 'cat', 'shiba', 'deer', 'fugu', 'cow'];
    if (id.includes('nara')) {
      order = ['deer', 'rabbit', 'bear', 'cat', 'shiba', 'fugu'];
    } else if (id.includes('kaikyo') || id.includes('hofu')) {
      order = ['fugu', 'rabbit', 'cat', 'bear', 'shiba', 'deer'];
    } else if (id.includes('matsusaka')) {
      order = ['cow', 'rabbit', 'bear', 'cat', 'shiba', 'deer'];
    } else if (id.includes('ibusuki')) {
      order = ['shiba', 'rabbit', 'bear', 'cat', 'cow', 'deer'];
    }
    return order[Math.abs(index || 0) % order.length];
  }

  function resolveMascotId(runner, eventId, index) {
    if (runner && runner.mascot && MASCOT_CATALOG.some((m) => m.id === runner.mascot)) {
      return runner.mascot;
    }
    return getDefaultMascotId(eventId, index);
  }

  function buildHeadSvg(mascotId) {
    switch (mascotId) {
      case 'deer':
        return `
          <!-- 角 -->
          <path d="M14 9 L11 3 M12.5 6 L10 6 M26 9 L29 3 M27.5 6 L30 6" stroke="#92400e" stroke-width="2" stroke-linecap="round"/>
          <!-- 耳 -->
          <ellipse cx="11" cy="12" rx="3.2" ry="1.8" transform="rotate(-25 11 12)" fill="#d97706" stroke="#78350f" stroke-width="1"/>
          <ellipse cx="29" cy="12" rx="3.2" ry="1.8" transform="rotate(25 29 12)" fill="#d97706" stroke="#78350f" stroke-width="1"/>
          <!-- 顔 -->
          <circle cx="20" cy="14.5" r="7.2" fill="#f59e0b" stroke="#78350f" stroke-width="1.2"/>
          <ellipse cx="20" cy="17.2" rx="4.2" ry="2.8" fill="#fef3c7"/>
          <!-- 目・鼻 -->
          <circle cx="17.4" cy="13.5" r="1.15" fill="#1e293b"/>
          <circle cx="22.6" cy="13.5" r="1.15" fill="#1e293b"/>
          <circle cx="21.5" cy="16.4" r="1.2" fill="#451a03"/>
          <circle cx="16" cy="15.8" r="1.1" fill="#fb7185" opacity="0.55"/>
          <circle cx="24" cy="15.8" r="1.1" fill="#fb7185" opacity="0.55"/>
        `;
      case 'cow':
        return `
          <!-- ツノ・耳 -->
          <path d="M14.5 9.2 Q12.5 5.5 14.5 4.8 M25.5 9.2 Q27.5 5.5 25.5 4.8" fill="none" stroke="#fef3c7" stroke-width="2.2" stroke-linecap="round"/>
          <ellipse cx="11.2" cy="11.8" rx="3" ry="1.6" transform="rotate(-20 11.2 11.8)" fill="#1e293b"/>
          <ellipse cx="28.8" cy="11.8" rx="3" ry="1.6" transform="rotate(20 28.8 11.8)" fill="#1e293b"/>
          <!-- 顔（ホルスタイン柄） -->
          <circle cx="20" cy="14.6" r="7.2" fill="#ffffff" stroke="#1e293b" stroke-width="1.2"/>
          <path d="M14 10.5 Q18 9 19.5 12 Q16 14 13.5 12.5 Z" fill="#1e293b"/>
          <path d="M22.5 9.5 Q26.5 10.5 26.5 13.5 Q23 13 22 10.5 Z" fill="#1e293b"/>
          <!-- 目・ピンクの鼻 -->
          <circle cx="17.4" cy="13.8" r="1.1" fill="#0f172a"/>
          <circle cx="22.8" cy="13.8" r="1.1" fill="#0f172a"/>
          <ellipse cx="20.4" cy="17.6" rx="4.4" ry="2.6" fill="#fbcfe8" stroke="#be185d" stroke-width="0.9"/>
          <circle cx="18.8" cy="17.6" r="0.8" fill="#be185d"/>
          <circle cx="22.0" cy="17.6" r="0.8" fill="#be185d"/>
        `;
      case 'fugu':
        return `
          <!-- ヒレ -->
          <path d="M10.5 14 L7 11.5 L7.5 16.5 Z" fill="#fef08a" stroke="#0f172a" stroke-width="1"/>
          <!-- ふっくら体兼顔 -->
          <ellipse cx="20" cy="14.5" rx="8.8" ry="7.4" fill="#fde047" stroke="#0f172a" stroke-width="1.2"/>
          <path d="M12.5 16.5 Q20 22 27.5 16.5 Q26.5 21.5 20 21.8 Q13.5 21.5 12.5 16.5 Z" fill="#ffffff"/>
          <!-- トゲ模様 -->
          <circle cx="16" cy="10" r="0.7" fill="#a16207"/>
          <circle cx="20" cy="9" r="0.7" fill="#a16207"/>
          <circle cx="24" cy="10.2" r="0.7" fill="#a16207"/>
          <!-- 目・口 -->
          <circle cx="18.2" cy="13.5" r="1.3" fill="#0f172a"/>
          <circle cx="23.8" cy="13.5" r="1.3" fill="#0f172a"/>
          <circle cx="21.4" cy="16.2" r="1.1" fill="#fb7185"/>
        `;
      case 'cow':
        return `
          <!-- ツノ・耳 -->
          <path d="M14 9 Q11.5 5.5 14 4.5" fill="none" stroke="#fde68a" stroke-width="2.2" stroke-linecap="round"/>
          <path d="M26 9 Q28.5 5.5 26 4.5" fill="none" stroke="#fde68a" stroke-width="2.2" stroke-linecap="round"/>
          <ellipse cx="11.2" cy="11.5" rx="2.8" ry="1.6" transform="rotate(-20 11.2 11.5)" fill="#1e293b"/>
          <ellipse cx="28.8" cy="11.5" rx="2.8" ry="1.6" transform="rotate(20 28.8 11.5)" fill="#1e293b"/>
          <!-- 顔（黒毛和種＋牛柄） -->
          <circle cx="20" cy="14.8" r="7.2" fill="#334155" stroke="#0f172a" stroke-width="1.2"/>
          <circle cx="16.2" cy="11.5" r="2.2" fill="#f8fafc" opacity="0.9"/>
          <!-- ピンクのお鼻 -->
          <ellipse cx="20.4" cy="17.6" rx="4.6" ry="2.8" fill="#fbcfe8" stroke="#f472b6" stroke-width="0.9"/>
          <circle cx="18.8" cy="17.5" r="0.8" fill="#be185d"/>
          <circle cx="22.0" cy="17.5" r="0.8" fill="#be185d"/>
          <!-- 目 -->
          <circle cx="17.4" cy="13.4" r="1.15" fill="#ffffff"/>
          <circle cx="17.5" cy="13.4" r="0.65" fill="#0f172a"/>
          <circle cx="23.0" cy="13.4" r="1.15" fill="#ffffff"/>
          <circle cx="23.1" cy="13.4" r="0.65" fill="#0f172a"/>
        `;
      case 'rabbit':
        return `
          <!-- 長い耳 -->
          <ellipse cx="16.2" cy="6.2" rx="2.3" ry="5.5" transform="rotate(-8 16.2 6.2)" fill="#ffffff" stroke="#475569" stroke-width="1.1"/>
          <ellipse cx="16.2" cy="6.4" rx="1.1" ry="3.4" transform="rotate(-8 16.2 6.4)" fill="#fda4af"/>
          <ellipse cx="23.8" cy="6.2" rx="2.3" ry="5.5" transform="rotate(8 23.8 6.2)" fill="#ffffff" stroke="#475569" stroke-width="1.1"/>
          <ellipse cx="23.8" cy="6.4" rx="1.1" ry="3.4" transform="rotate(8 23.8 6.4)" fill="#fda4af"/>
          <!-- 顔 -->
          <circle cx="20" cy="15" r="7" fill="#ffffff" stroke="#475569" stroke-width="1.2"/>
          <circle cx="17.5" cy="14.2" r="1.15" fill="#1e293b"/>
          <circle cx="22.8" cy="14.2" r="1.15" fill="#1e293b"/>
          <ellipse cx="20.5" cy="16.2" rx="1.1" ry="0.8" fill="#fb7185"/>
          <circle cx="15.8" cy="16.2" r="1.2" fill="#fda4af" opacity="0.7"/>
          <circle cx="24.4" cy="16.2" r="1.2" fill="#fda4af" opacity="0.7"/>
        `;
      case 'bear':
        return `
          <!-- 丸耳 -->
          <circle cx="13.5" cy="9.5" r="2.8" fill="#a16207" stroke="#451a03" stroke-width="1.1"/>
          <circle cx="26.5" cy="9.5" r="2.8" fill="#a16207" stroke="#451a03" stroke-width="1.1"/>
          <!-- 顔 -->
          <circle cx="20" cy="14.8" r="7.2" fill="#b45309" stroke="#451a03" stroke-width="1.2"/>
          <ellipse cx="20.5" cy="16.8" rx="3.4" ry="2.4" fill="#fde68a"/>
          <circle cx="17.5" cy="13.6" r="1.15" fill="#0f172a"/>
          <circle cx="22.8" cy="13.6" r="1.15" fill="#0f172a"/>
          <circle cx="20.8" cy="16.1" r="1.15" fill="#451a03"/>
        `;
      case 'cat':
        return `
          <!-- 三角耳 -->
          <polygon points="12.5,12 14,5.5 18,9.5" fill="#cbd5e1" stroke="#334155" stroke-width="1.1"/>
          <polygon points="27.5,12 26,5.5 22,9.5" fill="#cbd5e1" stroke="#334155" stroke-width="1.1"/>
          <!-- 顔 -->
          <circle cx="20" cy="15" r="7.1" fill="#e2e8f0" stroke="#334155" stroke-width="1.2"/>
          <circle cx="17.6" cy="14.3" r="1.15" fill="#0f172a"/>
          <circle cx="22.8" cy="14.3" r="1.15" fill="#0f172a"/>
          <polygon points="20.2,16.5 21.5,15.5 19.2,15.5" fill="#fb7185"/>
          <path d="M12.5 14.5 L15.5 15 M12.5 16.5 L15.5 16.2 M27.5 14.5 L24.5 15 M27.5 16.5 L24.5 16.2" stroke="#64748b" stroke-width="0.9" stroke-linecap="round"/>
        `;
      case 'cow':
        return `
          <!-- ツノ・耳 -->
          <path d="M13.5 9.5 Q11 6 12.5 4.5" fill="none" stroke="#fef3c7" stroke-width="2.2" stroke-linecap="round"/>
          <path d="M26.5 9.5 Q29 6 27.5 4.5" fill="none" stroke="#fef3c7" stroke-width="2.2" stroke-linecap="round"/>
          <ellipse cx="10.8" cy="12" rx="3" ry="1.6" transform="rotate(-20 10.8 12)" fill="#1e293b"/>
          <ellipse cx="29.2" cy="12" rx="3" ry="1.6" transform="rotate(20 29.2 12)" fill="#1e293b"/>
          <!-- 顔（黒毛和種＋牛柄） -->
          <circle cx="20" cy="14.8" r="7.4" fill="#ffffff" stroke="#1e293b" stroke-width="1.2"/>
          <path d="M13.5 11.5 Q17 9 20.5 12 Q18 15 14 14 Z" fill="#1e293b"/>
          <path d="M22.5 8.5 Q26.5 9.5 27 13.5 Q24 13.5 22.5 11 Z" fill="#1e293b"/>
          <!-- ピンクの鼻口部 -->
          <ellipse cx="20" cy="18.2" rx="4.8" ry="2.8" fill="#fbcfe8" stroke="#f472b6" stroke-width="0.9"/>
          <circle cx="18.3" cy="18.2" r="0.8" fill="#9d174d"/>
          <circle cx="21.7" cy="18.2" r="0.8" fill="#9d174d"/>
          <!-- 目 -->
          <circle cx="17.2" cy="14" r="1.15" fill="#0f172a"/>
          <circle cx="22.8" cy="14" r="1.15" fill="#0f172a"/>
        `;
      case 'shiba':
      default:
        return `
          <!-- 柴犬耳 -->
          <polygon points="12.5,12 13.5,5.8 18,9.8" fill="#ea580c" stroke="#7c2d12" stroke-width="1.1"/>
          <polygon points="27.5,12 26.5,5.8 22,9.8" fill="#ea580c" stroke="#7c2d12" stroke-width="1.1"/>
          <!-- 顔 -->
          <circle cx="20" cy="15" r="7.2" fill="#f97316" stroke="#7c2d12" stroke-width="1.2"/>
          <path d="M13 16 Q20 14.2 27 16 Q26.5 22 20 22 Q13.5 22 13 16 Z" fill="#fff7ed"/>
          <!-- まろ眉 -->
          <circle cx="17.5" cy="11.7" r="0.9" fill="#fff7ed"/>
          <circle cx="22.5" cy="11.7" r="0.9" fill="#fff7ed"/>
          <!-- 目・鼻 -->
          <circle cx="17.5" cy="14.2" r="1.15" fill="#0f172a"/>
          <circle cx="22.8" cy="14.2" r="1.15" fill="#0f172a"/>
          <circle cx="20.6" cy="16.4" r="1.2" fill="#1e293b"/>
        `;
    }
  }

  /**
   * 走る全身SVGマスコットを生成
   */
  function renderRunningMascotSvg(mascotId, color, sizePx) {
    const size = sizePx || 36;
    const jersey = color || '#2563eb';
    const head = buildHeadSvg(mascotId);
    return `
      <svg class="mascot-svg" width="${size}" height="${Math.round(size * 1.1)}" viewBox="0 0 40 44" aria-hidden="true">
        <ellipse cx="20" cy="40.5" rx="9" ry="2.4" fill="rgba(15,23,42,0.18)"/>
        <g class="mascot-leg-l">
          <path d="M17.5 30 L14 38 L16.5 39" fill="none" stroke="#334155" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
          <ellipse cx="16.5" cy="39" rx="2.4" ry="1.4" fill="${jersey}"/>
        </g>
        <g class="mascot-leg-r">
          <path d="M22.5 30 L26.5 37 L29 36.5" fill="none" stroke="#1e293b" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
          <ellipse cx="28.5" cy="37" rx="2.4" ry="1.4" fill="${jersey}"/>
        </g>
        <g class="mascot-body">
          <!-- 左腕（後ろ） -->
          <g class="mascot-arm-l">
            <path d="M15 23 L10.5 26.5" stroke="#475569" stroke-width="2.6" stroke-linecap="round"/>
          </g>
          <!-- ランニングユニフォーム -->
          <rect x="14" y="21" width="12" height="10.5" rx="4.5" fill="${jersey}" stroke="#ffffff" stroke-width="1.3"/>
          <rect x="16.5" y="23.5" width="7" height="4.5" rx="1" fill="#ffffff" opacity="0.9"/>
          <!-- ハチマキ風アクセント -->
          <!-- 右腕（前） -->
          <g class="mascot-arm-r">
            <path d="M25 23 L29.5 20.5" stroke="#475569" stroke-width="2.6" stroke-linecap="round"/>
          </g>
          ${head}
        </g>
      </svg>
    `;
  }

  /**
   * 高低差SVG内（<svg>内）に埋め込めるミニマスコット顔バッジ
   */
  function renderElevationMascotGroup(mascotId, color, cx, cy) {
    const jersey = color || '#2563eb';
    const head = buildHeadSvg(mascotId);
    const tx = (cx - 12).toFixed(1);
    const ty = (cy - 15).toFixed(1);
    return `
      <g transform="translate(${tx}, ${ty}) scale(0.60)">
        <circle cx="20" cy="16" r="14" fill="#ffffff" stroke="${jersey}" stroke-width="3.2"/>
        <g transform="translate(0, 1.5)">${head}</g>
      </g>
    `;
  }

  window.MarathonMascotHelper = {
    MASCOT_CATALOG,
    getDefaultMascotId,
    resolveMascotId,
    renderRunningMascotSvg,
    renderElevationMascotGroup
  };
})(window);
