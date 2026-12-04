/**
 * MarathonViewerOSS - 応援navi / ランナーズアップデート 記録パーサー & 時間ユーティリティ
 */
(function (window) {
  'use strict';

  const RUNNER_COLORS = [
    '#ec4899', '#0284c7', '#ea580c', '#059669',
    '#d97706', '#7c3aed', '#2563eb', '#dc2626'
  ];

  const CHECKPOINT_ORDER = [
    'start', 'cp5k', 'cp10k', 'cp15k', 'cp20k', 'half',
    'cp25k', 'cp30k', 'cp35k', 'cp40k', 'finish'
  ];

  const CHECKPOINT_DISTANCES = {
    start: 0,
    cp5k: 5,
    cp10k: 10,
    cp15k: 15,
    cp20k: 20,
    half: 21.0975,
    cp25k: 25,
    cp30k: 30,
    cp35k: 35,
    cp40k: 40,
    finish: 42.195
  };

  function parseTimeToSeconds(timeStr) {
    if (typeof timeStr === 'number' && !Number.isNaN(timeStr)) return timeStr;
    if (!timeStr || typeof timeStr !== 'string') return null;
    const cleaned = timeStr.trim();
    const parts = cleaned.split(':').map(Number);
    if (parts.some(Number.isNaN)) return null;
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    if (parts.length === 1) return parts[0];
    return null;
  }

  function formatSecondsToTime(sec, alwaysHours = true) {
    if (sec === null || sec === undefined || Number.isNaN(sec) || sec < 0) return '--:--:--';
    const s = Math.round(sec);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const rem = s % 60;
    const pad = (n) => String(n).padStart(2, '0');
    if (alwaysHours || h > 0) return `${pad(h)}:${pad(m)}:${pad(rem)}`;
    return `${pad(m)}:${pad(rem)}`;
  }

  function formatPace(secPerKm) {
    if (!secPerKm || Number.isNaN(secPerKm) || !Number.isFinite(secPerKm) || secPerKm <= 0) return "-'--\"";
    let m = Math.floor(secPerKm / 60);
    let s = Math.round(secPerKm % 60);
    if (s === 60) {
      m += 1;
      s = 0;
    }
    return `${m}'${String(s).padStart(2, '0')}"/km`;
  }

  function formatClockTime(startTimeStr, elapsedSec) {
    const [hh, mm] = (startTimeStr || '09:00').split(':').map(Number);
    const baseSec = (hh || 9) * 3600 + (mm || 0) * 60;
    const total = baseSec + Math.max(0, Math.round(elapsedSec));
    const h = Math.floor(total / 3600) % 24;
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(h)}:${pad(m)}:${pad(s)}`;
  }

  /**
   * 応援navi / ランナーズアップデートのコピペテキストからスプリットタイムを抽出
   */
  function parseOuenNaviText(rawText) {
    if (!rawText || typeof rawText !== 'string') return null;

    const splits = {
      start: 0, cp5k: null, cp10k: null, cp15k: null, cp20k: null,
      half: null, cp25k: null, cp30k: null, cp35k: null, cp40k: null, finish: null
    };

    const lines = rawText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const pointDefs = [
      { key: 'start', regex: /(?:^|\s|\t)(start|スタート|0\s*km)(?:\s|\t|$)/i },
      { key: 'cp5k', regex: /(?:^|\s|\t)(5\s*km|5\.0\s*km|5k)(?:\s|\t|$)/i },
      { key: 'cp10k', regex: /(?:^|\s|\t)(10\s*km|10\.0\s*km|10k)(?:\s|\t|$)/i },
      { key: 'cp15k', regex: /(?:^|\s|\t)(15\s*km|15\.0\s*km|15k)(?:\s|\t|$)/i },
      { key: 'cp20k', regex: /(?:^|\s|\t)(20\s*km|20\.0\s*km|20k)(?:\s|\t|$)/i },
      { key: 'half', regex: /(?:^|\s|\t)(half|中間点|中間|ハーフ|21\.0975\s*km|21\.1\s*km)(?:\s|\t|$)/i },
      { key: 'cp25k', regex: /(?:^|\s|\t)(25\s*km|25\.0\s*km|25k)(?:\s|\t|$)/i },
      { key: 'cp30k', regex: /(?:^|\s|\t)(30\s*km|30\.0\s*km|30k)(?:\s|\t|$)/i },
      { key: 'cp35k', regex: /(?:^|\s|\t)(35\s*km|35\.0\s*km|35k)(?:\s|\t|$)/i },
      { key: 'cp40k', regex: /(?:^|\s|\t)(40\s*km|40\.0\s*km|40k)(?:\s|\t|$)/i },
      { key: 'finish', regex: /(?:^|\s|\t)(finish|フィニッシュ|ゴール|42\.195\s*km|42\.2\s*km)(?:\s|\t|$)/i }
    ];

    const timeRegex = /\b(\d{1,2}:\d{2}(?::\d{2})?)\b/g;

    for (const line of lines) {
      for (const def of pointDefs) {
        if (def.regex.test(line)) {
          const matches = line.match(timeRegex);
          if (matches && matches.length > 0) {
            const sec = parseTimeToSeconds(matches[0]);
            if (sec !== null) splits[def.key] = sec;
          }
          break;
        }
      }
    }

    // タイムのみが改行で並んでいる場合のフォールバック
    const populatedCount = Object.values(splits).filter((v) => v !== null && v > 0).length;
    if (populatedCount < 3) {
      const onlyTimes = [];
      for (const line of lines) {
        const m = line.match(/^\s*(\d{1,2}:\d{2}:\d{2})\s*$/);
        if (m) onlyTimes.push(parseTimeToSeconds(m[1]));
      }
      if (onlyTimes.length >= 10) {
        const keys = onlyTimes.length === 10
          ? CHECKPOINT_ORDER.slice(1)
          : CHECKPOINT_ORDER;
        keys.forEach((k, idx) => {
          if (idx < onlyTimes.length) splits[k] = onlyTimes[idx];
        });
      }
    }

    return splits;
  }

  /**
   * ランナーの経過時間 t(秒) 時点の走行距離(km)を補間算出する
   */
  function getRunnerDistanceAtTime(runner, t, totalKm = 42.195) {
    if (!runner || !runner.splits) return { km: 0, finished: false, finishTime: null };
    const pts = [];
    CHECKPOINT_ORDER.forEach((k) => {
      const val = runner.splits[k];
      if (val !== null && val !== undefined && !Number.isNaN(val)) {
        const dist = k === 'finish' ? totalKm : CHECKPOINT_DISTANCES[k];
        pts.push({ km: dist, time: val });
      }
    });
    if (pts.length === 0) return { km: 0, finished: false, finishTime: null };
    pts.sort((a, b) => a.km - b.km);

    const last = pts[pts.length - 1];
    if (t <= pts[0].time) return { km: pts[0].km, finished: false, finishTime: last.time };
    if (t >= last.time) {
      return { km: last.km, finished: last.km >= totalKm - 0.05, finishTime: last.time };
    }

    for (let i = 0; i < pts.length - 1; i++) {
      const p1 = pts[i];
      const p2 = pts[i + 1];
      if (t >= p1.time && t <= p2.time) {
        const dt = p2.time - p1.time;
        const ratio = dt > 0 ? (t - p1.time) / dt : 0;
        return {
          km: p1.km + (p2.km - p1.km) * ratio,
          finished: false,
          finishTime: last.time
        };
      }
    }
    return { km: 0, finished: false, finishTime: last.time };
  }

  window.MarathonOuenHelper = {
    RUNNER_COLORS,
    CHECKPOINT_ORDER,
    CHECKPOINT_DISTANCES,
    parseTimeToSeconds,
    formatSecondsToTime,
    formatPace,
    formatClockTime,
    parseOuenNaviText,
    getRunnerDistanceAtTime
  };
})(window);
