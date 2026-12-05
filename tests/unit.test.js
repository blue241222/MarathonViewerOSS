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
