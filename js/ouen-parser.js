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

  /**
   * "HH:MM" または "HH:MM:SS" 形式の現地時刻を 00:00 からの秒数に変換
   */
  function parseClockToSeconds(clockStr) {
    if (!clockStr || typeof clockStr !== 'string') return null;
    const m = clockStr.trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
    if (!m) return null;
    const hh = Number(m[1]);
    const mm = Number(m[2]);
    const ss = m[3] ? Number(m[3]) : 0;
    if (hh > 29 || mm > 59 || ss > 59) return null;
    return hh * 3600 + mm * 60 + ss;
  }

  /**
   * スタート時刻から関門閉鎖時刻までの経過秒数（グロスタイム基準）を計算
   */
  function computeGateClosingElapsedSec(startTimeStr, closingTimeStr) {
    const startSec = parseClockToSeconds(startTimeStr);
    const closeSec = parseClockToSeconds(closingTimeStr);
    if (startSec === null || closeSec === null) return null;
    let diff = closeSec - startSec;
    if (diff < -1800) diff += 86400; // 日付跨ぎ補正
    return diff;
  }

  /**
   * 余裕時間（秒）を "+12分30秒" / "-3分05秒" 形式でフォーマット
   */
  function formatSignedDuration(sec) {
    if (sec === null || sec === undefined || Number.isNaN(sec)) return '--';
    const rounded = Math.round(sec);
    const sign = rounded >= 0 ? '+' : '-';
    const abs = Math.abs(rounded);
    const h = Math.floor(abs / 3600);
    const m = Math.floor((abs % 3600) / 60);
    const s = abs % 60;
    const pad = (n) => String(n).padStart(2, '0');
    if (h > 0) return `${sign}${h}時間${pad(m)}分${pad(s)}秒`;
    return `${sign}${m}分${pad(s)}秒`;
  }

  function interpolateElevationFromPoints(pts, km) {
    if (!Array.isArray(pts) || pts.length === 0) return null;
    if (km <= pts[0].km) return pts[0].elevationM;
    const last = pts[pts.length - 1];
    if (km >= last.km) return last.elevationM;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      if (km >= a.km && km <= b.km) {
        const span = b.km - a.km;
        const t = span > 0 ? (km - a.km) / span : 0;
        return a.elevationM + (b.elevationM - a.elevationM) * t;
      }
    }
    return last.elevationM;
  }

  /**
   * 目標タイム・スタートロス・ペース戦略・コース高低差から仮想ペーサーのスプリット計画を生成
   */
  function buildVirtualPacerPlan(options) {
    const opts = options || {};
    const totalKm = typeof opts.totalKm === 'number' && opts.totalKm > 0 ? opts.totalKm : 42.195;
    const targetTimeSec = Math.max(3600, Math.round(Number(opts.targetTimeSec) || 14400));
    const startLossSec = Math.max(0, Math.round(Number(opts.startLossSec) || 0));
    const strategy = ['even', 'negative', 'positive', 'grade'].includes(opts.strategy) ? opts.strategy : 'even';
    const elevPts = Array.isArray(opts.elevationKeyPoints) && opts.elevationKeyPoints.length >= 2
      ? opts.elevationKeyPoints.slice().sort((a, b) => a.km - b.km)
      : null;

    // 距離グリッドを作成（0.5km刻み＋全計測地点＋任意指定距離）
    const distSet = new Set([0, totalKm]);
    for (let d = 0.5; d < totalKm; d += 0.5) distSet.add(Number(d.toFixed(4)));
    CHECKPOINT_ORDER.forEach((k) => {
      const dk = k === 'finish' ? totalKm : CHECKPOINT_DISTANCES[k];
      if (dk > 0 && dk <= totalKm) distSet.add(Number(dk.toFixed(4)));
    });
    if (Array.isArray(opts.extraDistancesKm)) {
      opts.extraDistancesKm.forEach((d) => {
        if (typeof d === 'number' && !Number.isNaN(d) && d > 0 && d < totalKm) {
          distSet.add(Number(d.toFixed(4)));
        }
      });
    }
    const grid = Array.from(distSet).sort((a, b) => a - b);

    // 各微小区間の相対ペース重みを計算
    const segWeighted = [];
    let totalWeighted = 0;
    for (let i = 0; i < grid.length - 1; i++) {
      const d0 = grid[i];
      const d1 = grid[i + 1];
      const len = d1 - d0;
      const mid = (d0 + d1) / 2;
      const frac = totalKm > 0 ? mid / totalKm : 0;
      let weight = 1.0;

      if (strategy === 'negative') {
        // 前半やや抑え(+3.5%) -> 後半ビルドアップ(-3.5%)
        weight = 1.035 - 0.07 * frac;
      } else if (strategy === 'positive') {
        // 前半やや速め(-3.0%) -> 後半粘り(+3.0%)
        weight = 0.97 + 0.06 * frac;
      } else if (strategy === 'grade' && elevPts) {
        const e0 = interpolateElevationFromPoints(elevPts, d0);
        const e1 = interpolateElevationFromPoints(elevPts, d1);
        if (e0 !== null && e1 !== null && len > 0) {
          const grade = (e1 - e0) / (len * 1000);
          if (grade >= 0) {
            weight = Math.min(1.45, 1.0 + grade * 5.0);
          } else {
            weight = Math.max(0.86, 1.0 + grade * 2.2);
          }
        }
      }

      const wLen = len * weight;
      segWeighted.push({ d0, d1, wLen });
      totalWeighted += wLen;
    }

    // 累積ネットタイム配列を構築（合計が正確に targetTimeSec に一致）
    const profile = [{ km: 0, netSec: 0 }];
    let accNet = 0;
    for (let i = 0; i < segWeighted.length; i++) {
      const seg = segWeighted[i];
      const dt = totalWeighted > 0 ? (seg.wLen / totalWeighted) * targetTimeSec : 0;
      accNet += dt;
      profile.push({
        km: seg.d1,
        netSec: i === segWeighted.length - 1 ? targetTimeSec : accNet
      });
    }

    function netTimeAtKm(targetKm) {
      if (targetKm <= 0) return 0;
      if (targetKm >= totalKm) return targetTimeSec;
      for (let i = 0; i < profile.length - 1; i++) {
        const a = profile[i];
        const b = profile[i + 1];
        if (targetKm >= a.km && targetKm <= b.km) {
          const span = b.km - a.km;
          const r = span > 0 ? (targetKm - a.km) / span : 0;
          return a.netSec + (b.netSec - a.netSec) * r;
        }
      }
      return targetTimeSec;
    }

    const netSplits = {};
    const grossSplits = {};
    const checkpoints = [];
    let prevKm = 0;
    let prevNet = 0;
    let prevElev = elevPts ? interpolateElevationFromPoints(elevPts, 0) : null;

    CHECKPOINT_ORDER.forEach((k) => {
      const km = k === 'finish' ? totalKm : CHECKPOINT_DISTANCES[k];
      if (km > totalKm + 1e-6) return;
      const netSec = Math.round(netTimeAtKm(km));
      const grossSec = startLossSec + netSec;
      netSplits[k] = netSec;
      grossSplits[k] = grossSec;

      if (k !== 'start') {
        const segKm = km - prevKm;
        const segSec = netSec - prevNet;
        const curElev = elevPts ? interpolateElevationFromPoints(elevPts, km) : null;
        const elevDiff = curElev !== null && prevElev !== null ? Math.round(curElev - prevElev) : null;
        checkpoints.push({
          key: k,
          km,
          segKm,
          segSec,
          paceSecPerKm: segKm > 0 ? segSec / segKm : 0,
          netSec,
          grossSec,
          elevDiffM: elevDiff
        });
        prevKm = km;
        prevNet = netSec;
        prevElev = curElev;
      }
    });

    return {
      totalKm,
      targetTimeSec,
      startLossSec,
      grossFinishSec: startLossSec + targetTimeSec,
      strategy,
      avgPaceSecPerKm: targetTimeSec / totalKm,
      netSplits,
      grossSplits,
      checkpoints,
      netTimeAtKm,
      grossTimeAtKm: (km) => startLossSec + netTimeAtKm(km)
    };
  }

  /**
   * 仮想ペーサー計画に対して各関門およびフィニッシュ制限の余裕時間を評価
   */
  function evaluateGateMargins(ev, pacerPlan) {
    if (!ev || !pacerPlan) {
      return { gates: [], overallStatus: 'safe', tightestGate: null, passedCount: 0, totalCount: 0, finishMarginSec: null };
    }
    const startTime = ev.startTime || '09:00';
    const rawGates = Array.isArray(ev.gates) ? ev.gates : [];
    const results = rawGates
      .filter((g) => typeof g.distanceKm === 'number' && g.closingTime)
      .map((g) => {
        const closingElapsedSec = computeGateClosingElapsedSec(startTime, g.closingTime);
        const predictedNetSec = Math.round(pacerPlan.netTimeAtKm(g.distanceKm));
        const predictedGrossSec = Math.round(pacerPlan.grossTimeAtKm(g.distanceKm));
        const marginSec = closingElapsedSec !== null ? closingElapsedSec - predictedGrossSec : null;
        let status = 'safe';
        if (marginSec !== null) {
          if (marginSec < 0) status = 'out';
          else if (marginSec < 600) status = 'warn';
        }
        return {
          gateNo: g.gateNo,
          name: g.name || `第${g.gateNo}関門`,
          location: g.location || '',
          distanceKm: g.distanceKm,
          closingTime: g.closingTime,
          closingElapsedSec,
          predictedNetSec,
          predictedGrossSec,
          predictedClock: formatClockTime(startTime, predictedGrossSec),
          marginSec,
          status
        };
      })
      .sort((a, b) => a.distanceKm - b.distanceKm);

    let tightestGate = null;
    let passedCount = 0;
    let hasOut = false;
    let hasWarn = false;

    results.forEach((g) => {
      if (g.marginSec !== null) {
        if (g.marginSec >= 0) passedCount += 1;
        if (!tightestGate || g.marginSec < tightestGate.marginSec) {
          tightestGate = g;
        }
      }
      if (g.status === 'out') hasOut = true;
      else if (g.status === 'warn') hasWarn = true;
    });

    let finishDeadlineElapsedSec = null;
    if (ev.finishDeadline) {
      finishDeadlineElapsedSec = computeGateClosingElapsedSec(startTime, ev.finishDeadline);
    } else if (typeof ev.timeLimitMinutes === 'number' && ev.timeLimitMinutes > 0) {
      finishDeadlineElapsedSec = ev.timeLimitMinutes * 60;
    }
    const finishMarginSec = finishDeadlineElapsedSec !== null
      ? finishDeadlineElapsedSec - pacerPlan.grossFinishSec
      : null;

    if (finishMarginSec !== null) {
      if (finishMarginSec < 0) hasOut = true;
      else if (finishMarginSec < 600) hasWarn = true;
    }

    const overallStatus = hasOut ? 'out' : (hasWarn ? 'warn' : 'safe');
    return {
      gates: results,
      overallStatus,
      tightestGate,
      passedCount,
      totalCount: results.length,
      finishDeadlineElapsedSec,
      finishMarginSec
    };
  }

  window.MarathonOuenHelper = {
    RUNNER_COLORS,
    CHECKPOINT_ORDER,
    CHECKPOINT_DISTANCES,
    parseTimeToSeconds,
    formatSecondsToTime,
    formatPace,
    formatClockTime,
    parseClockToSeconds,
    computeGateClosingElapsedSec,
    formatSignedDuration,
    parseOuenNaviText,
    getRunnerDistanceAtTime,
    buildVirtualPacerPlan,
    evaluateGateMargins
  };
})(window);
