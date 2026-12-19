/**
 * Layer 2: Unit Tests (node:test)
 * 関数・ヘルパーモジュールを1つずつ単体で検証する
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadBrowserHelper(relPath) {
  const code = fs.readFileSync(path.resolve(__dirname, '..', relPath), 'utf-8');
  const sandbox = { window: {}, console };
  sandbox.window = sandbox;
  vm.runInNewContext(code, sandbox);
  return sandbox;
}

const ouenCtx = loadBrowserHelper('js/ouen-parser.js');
const Ouen = ouenCtx.MarathonOuenHelper;

const geoCtx = loadBrowserHelper('js/gpx-parser.js');
const Geo = geoCtx.MarathonGeoHelper;

const mascotCtx = loadBrowserHelper('js/mascots.js');
const Mascot = mascotCtx.MarathonMascotHelper;

test('Ouen: parseTimeToSeconds parses hh:mm:ss, mm:ss, and invalid values', () => {
  assert.equal(Ouen.parseTimeToSeconds('03:51:40'), 3 * 3600 + 51 * 60 + 40);
  assert.equal(Ouen.parseTimeToSeconds('26:10'), 26 * 60 + 10);
  assert.equal(Ouen.parseTimeToSeconds(120), 120);
  assert.equal(Ouen.parseTimeToSeconds('invalid'), null);
  assert.equal(Ouen.parseTimeToSeconds(null), null);
});

test('Ouen: formatSecondsToTime & formatPace handle normal and rounding edge cases', () => {
  assert.equal(Ouen.formatSecondsToTime(3661), '01:01:01');
  assert.equal(Ouen.formatSecondsToTime(-1), '--:--:--');
  assert.equal(Ouen.formatPace(300), `5'00"/km`);
  // 59.6秒 -> 繰り上がりで 5'00"/km ではなく 6'00"/km (359.6秒)
  assert.equal(Ouen.formatPace(359.6), `6'00"/km`);
  assert.equal(Ouen.formatPace(0), `-'--"`);
});

test('Ouen: formatClockTime calculates local clock time across midnight', () => {
  assert.equal(Ouen.formatClockTime('09:00', 3600), '10:00:00');
  assert.equal(Ouen.formatClockTime('23:30', 3600), '00:30:00');
});

test('Ouen: parseOuenNaviText parses labeled splits and time-only fallback', () => {
  const labeled = [
    '5km 00:26:10',
    '10km 00:52:30',
    '中間点 01:51:30',
    'Finish 03:51:40'
  ].join('\n');
  const parsed = Ouen.parseOuenNaviText(labeled);
  assert.equal(parsed.start, 0);
  assert.equal(parsed.cp5k, 26 * 60 + 10);
  assert.equal(parsed.half, 3600 + 51 * 60 + 30);
  assert.equal(parsed.finish, 3 * 3600 + 51 * 60 + 40);

  const onlyTimes = [
    '00:25:00', '00:50:00', '01:15:00', '01:40:00', '01:45:30',
    '02:05:00', '02:30:00', '02:55:00', '03:20:00', '03:31:00'
  ].join('\n');
  const parsedFallback = Ouen.parseOuenNaviText(onlyTimes);
  assert.equal(parsedFallback.cp5k, 1500);
  assert.equal(parsedFallback.finish, 3 * 3600 + 31 * 60);
});

test('Ouen: getRunnerDistanceAtTime interpolates distance and detects finish', () => {
  const runner = {
    splits: { start: 0, cp5k: 1500, cp10k: 3000, finish: 12000 }
  };
  const atStart = Ouen.getRunnerDistanceAtTime(runner, 0);
  assert.equal(atStart.km, 0);
  assert.equal(atStart.finished, false);
  assert.equal(atStart.finishTime, 12000);
  const mid = Ouen.getRunnerDistanceAtTime(runner, 750);
  assert.ok(Math.abs(mid.km - 2.5) < 1e-6);
  assert.equal(mid.finished, false);
  const fin = Ouen.getRunnerDistanceAtTime(runner, 12000);
  assert.equal(fin.km, 42.195);
  assert.equal(fin.finished, true);
});

test('Geo: haversineKm & interpolateLatLngAtKm compute accurate coordinates', () => {
  const d = Geo.haversineKm(35.6812, 139.7671, 35.6812, 139.7671);
  assert.equal(d, 0);

  const pts = [
    { lat: 35.0, lng: 135.0, km: 0 },
    { lat: 36.0, lng: 136.0, km: 10 }
  ];
  assert.deepEqual([...Geo.interpolateLatLngAtKm(pts, -1)], [35.0, 135.0]);
  assert.deepEqual([...Geo.interpolateLatLngAtKm(pts, 15)], [36.0, 136.0]);
  const mid = Geo.interpolateLatLngAtKm(pts, 5);
  assert.ok(Math.abs(mid[0] - 35.5) < 1e-6);
  assert.ok(Math.abs(mid[1] - 135.5) < 1e-6);
  assert.equal(Geo.interpolateLatLngAtKm([], 5), null);
});

test('Mascot: resolves runner styles, legacy IDs, and renders articulated figure SVG', () => {
  assert.equal(Mascot.getDefaultMascotId('nara-2026', 0), 'cap');
  assert.equal(Mascot.getDefaultMascotId('matsusaka-2026', 1), 'headband');
  assert.equal(Mascot.resolveMascotId({ mascot: 'visor' }, 'nara-2026', 0), 'visor');
  // Legacy animal IDs map cleanly to new runner styles
  assert.equal(Mascot.resolveMascotId({ mascot: 'deer' }, 'nara-2026', 0), 'cap');
  assert.equal(Mascot.resolveMascotId({ mascot: 'cat' }, 'nara-2026', 0), 'aero');
  const fig = Mascot.renderRunnerFigureGroup('ponytail', '#ef4444', 1.2, 0.3, 'run');
  assert.ok(fig.includes('polyline') && fig.includes('#ef4444'));
  const fin = Mascot.renderRunningMascotSvg('cap', '#2563eb', 38, 0, 'finish');
  assert.ok(fin.includes('<svg') && fin.includes('#2563eb'));
});

test('Ouen: parseClockToSeconds, computeGateClosingElapsedSec, formatSignedDuration', () => {
  assert.equal(Ouen.parseClockToSeconds('09:00'), 9 * 3600);
  assert.equal(Ouen.parseClockToSeconds('15:30:15'), 15 * 3600 + 30 * 60 + 15);
  assert.equal(Ouen.parseClockToSeconds('bad'), null);
  assert.equal(Ouen.computeGateClosingElapsedSec('09:00', '11:30'), 9000);
  assert.equal(Ouen.formatSignedDuration(750), '+12分30秒');
  assert.equal(Ouen.formatSignedDuration(-185), '-3分05秒');
  assert.equal(Ouen.formatSignedDuration(3665), '+1時間01分05秒');
});

test('Ouen: buildVirtualPacerPlan supports even, negative, positive, and grade strategies', () => {
  const even = Ouen.buildVirtualPacerPlan({
    targetTimeSec: 14400,
    startLossSec: 300,
    strategy: 'even',
    totalKm: 42.195
  });
  assert.equal(even.netSplits.finish, 14400);
  assert.equal(even.grossSplits.start, 300);
  assert.equal(even.grossSplits.finish, 14700);
  assert.ok(Math.abs(even.netSplits.half - 7200) <= 2);

  const neg = Ouen.buildVirtualPacerPlan({
    targetTimeSec: 14400,
    startLossSec: 0,
    strategy: 'negative',
    totalKm: 42.195
  });
  assert.equal(neg.netSplits.finish, 14400);
  assert.ok(neg.netSplits.half > 7200, 'negative split first half should be slower than halfway');

  const pos = Ouen.buildVirtualPacerPlan({
    targetTimeSec: 14400,
    startLossSec: 0,
    strategy: 'positive',
    totalKm: 42.195
  });
  assert.equal(pos.netSplits.finish, 14400);
  assert.ok(pos.netSplits.half < 7200, 'positive split first half should be faster than halfway');

  const grade = Ouen.buildVirtualPacerPlan({
    targetTimeSec: 14400,
    startLossSec: 0,
    strategy: 'grade',
    totalKm: 42.195,
    elevationKeyPoints: [
      { km: 0, elevationM: 0 },
      { km: 20, elevationM: 600 },
      { km: 42.195, elevationM: 0 }
    ]
  });
  assert.equal(grade.netSplits.finish, 14400);
  // 0-20km uphill should take significantly longer than 20-42.195km downhill
  assert.ok(grade.netSplits.cp20k > 7500);
});

test('Ouen: evaluateGateMargins classifies safe, warn, and out gates accurately', () => {
  const ev = {
    startTime: '09:00',
    finishDeadline: '15:00',
    distanceKm: 42.195,
    gates: [
      { gateNo: 1, name: '第1関門', location: '10km地点', distanceKm: 10, closingTime: '10:30' },
      { gateNo: 2, name: '第2関門', location: '20km地点', distanceKm: 20, closingTime: '11:30' },
      { gateNo: 3, name: '第3関門', location: '30km地点', distanceKm: 30, closingTime: '12:20' }
    ]
  };
  // 5h net + 10m loss = 5h10m gross (pace ~7:06/km -> 10km=71m+10m=81m[10:21, +9m warn], 20km=142m+10m=152m[11:32, -2m out], 30km=213m+10m=223m[12:43, -23m out])
  const plan = Ouen.buildVirtualPacerPlan({ targetTimeSec: 18000, startLossSec: 600, strategy: 'even' });
  const res = Ouen.evaluateGateMargins(ev, plan);
  assert.equal(res.overallStatus, 'out');
  assert.equal(res.totalCount, 3);
  assert.equal(res.passedCount, 1);
  assert.equal(res.gates[0].status, 'warn');
  assert.equal(res.gates[1].status, 'out');
  assert.equal(res.tightestGate.gateNo, 3);
  assert.ok(res.finishMarginSec > 0);
});

test('Geo: findNearestKmOnRoute projects arbitrary coordinates onto course segments', () => {
  const pts = [
    { lat: 35.0, lng: 135.0, km: 0 },
    { lat: 35.0, lng: 135.1, km: 10 },
    { lat: 35.1, lng: 135.1, km: 20 }
  ];
  const mid = Geo.findNearestKmOnRoute(pts, 35.002, 135.05);
  assert.ok(mid !== null);
  assert.ok(Math.abs(mid.km - 5) < 0.05);
  assert.ok(mid.distKm < 0.3);

  const leg2 = Geo.findNearestKmOnRoute(pts, 35.05, 135.101);
  assert.ok(Math.abs(leg2.km - 15) < 0.05);
  assert.equal(Geo.findNearestKmOnRoute([], 35.0, 135.0), null);
});
