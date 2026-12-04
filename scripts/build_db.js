const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
const eventsDir = path.join(rootDir, 'events');
const dbDir = path.join(rootDir, 'db');
const csvDir = path.join(dbDir, 'csv');
const distDir = path.join(rootDir, 'dist');

[dbDir, csvDir, distDir].forEach((dir) => {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
});

function sqlStr(val) {
  if (val === null || val === undefined) return 'NULL';
  return "'" + String(val).replace(/'/g, "''") + "'";
}

function sqlNum(val) {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return 'NULL';
  return String(Number(val));
}

function csvCell(val) {
  if (val === null || val === undefined) return '';
  const s = String(val);
  if (/[",\r\n]/.test(s)) {
    return '"' + s.replace(/"/g, '""') + '"';
  }
  return s;
}

function validateEvent(ev, fileName) {
  const required = ['id', 'name', 'date', 'distanceKm', 'startTime', 'checkpoints', 'gates', 'aidStations'];
  for (const key of required) {
    if (ev[key] === undefined || ev[key] === null) {
      throw new Error(`${fileName}: 必須項目 "${key}" が不足しています`);
    }
  }
  if (!/^[a-z0-9-]+$/.test(ev.id)) {
    throw new Error(`${fileName}: id "${ev.id}" は半角英小文字・数字・ハイフンのみ使用できます`);
  }
  if (!Array.isArray(ev.checkpoints) || ev.checkpoints.length === 0) {
    throw new Error(`${fileName}: checkpoints が空です`);
  }
}

const files = fs.readdirSync(eventsDir).filter((f) => f.endsWith('.json')).sort();
if (files.length === 0) {
  console.error('events/ ディレクトリに .json ファイルがありません。');
  process.exit(1);
}

const allEvents = [];
const sqlLines = [
  '-- MarathonViewerOSS 自動生成シードSQL',
  `-- 生成日時: ${new Date().toISOString()}`,
  'BEGIN;'
];

const csvEvents = [['id', 'name', 'englishName', 'date', 'prefecture', 'city', 'distanceKm', 'startTime', 'timeLimitMinutes', 'finishDeadline', 'ouenNaviSupported', 'officialUrl']];
const csvGates = [['event_id', 'gateNo', 'name', 'distanceKm', 'intervalKm', 'location', 'closingTime']];
const csvAids = [['event_id', 'stationNo', 'name', 'distanceKm', 'intervalKm', 'items', 'isSpecial', 'note']];

for (const file of files) {
  const fullPath = path.join(eventsDir, file);
  const raw = fs.readFileSync(fullPath, 'utf-8');
  const ev = JSON.parse(raw);
  validateEvent(ev, file);
  allEvents.push(ev);

  // 既存データ削除（再投入時の冪等性確保）
  sqlLines.push(`DELETE FROM events WHERE id = ${sqlStr(ev.id)};`);

  sqlLines.push(
    `INSERT INTO events (id, name, english_name, event_date, prefecture, city, distance_km, start_time, time_limit_minutes, finish_deadline, ouen_navi_supported, center_lat, center_lng, official_url, course_map_pdf_url) VALUES (` +
    [
      sqlStr(ev.id),
      sqlStr(ev.name),
      sqlStr(ev.englishName || null),
      sqlStr(ev.date),
      sqlStr(ev.prefecture || null),
      sqlStr(ev.city || null),
      sqlNum(ev.distanceKm),
      sqlStr(ev.startTime),
      sqlNum(ev.timeLimitMinutes || null),
      sqlStr(ev.finishDeadline || null),
      ev.ouenNaviSupported ? 1 : 0,
      sqlNum(ev.mapConfig?.center?.[0] ?? null),
      sqlNum(ev.mapConfig?.center?.[1] ?? null),
      sqlStr(ev.sources?.officialUrl || null),
      sqlStr(ev.sources?.courseMapPdfUrl || null)
    ].join(', ') +
    `);`
  );

  csvEvents.push([
    ev.id, ev.name, ev.englishName || '', ev.date, ev.prefecture || '', ev.city || '',
    ev.distanceKm, ev.startTime, ev.timeLimitMinutes || '', ev.finishDeadline || '',
    ev.ouenNaviSupported ? 'TRUE' : 'FALSE', ev.sources?.officialUrl || ''
  ]);

  for (const cp of ev.checkpoints) {
    sqlLines.push(
      `INSERT INTO checkpoints (event_id, checkpoint_id, distance_km, label, location, address) VALUES (${sqlStr(ev.id)}, ${sqlStr(cp.id)}, ${sqlNum(cp.distanceKm)}, ${sqlStr(cp.label)}, ${sqlStr(cp.location)}, ${sqlStr(cp.address || null)});`
    );
  }

  for (const g of ev.gates) {
    sqlLines.push(
      `INSERT INTO gates (event_id, gate_no, name, distance_km, interval_km, location, closing_time) VALUES (${sqlStr(ev.id)}, ${sqlNum(g.gateNo)}, ${sqlStr(g.name)}, ${sqlNum(g.distanceKm)}, ${sqlNum(g.intervalKm ?? null)}, ${sqlStr(g.location)}, ${sqlStr(g.closingTime)});`
    );
    csvGates.push([ev.id, g.gateNo, g.name, g.distanceKm, g.intervalKm ?? '', g.location, g.closingTime]);
  }

  for (const aid of ev.aidStations) {
    sqlLines.push(
      `INSERT INTO aid_stations (event_id, station_id, station_no, name, distance_km, interval_km, items_json, is_special, note) VALUES (${sqlStr(ev.id)}, ${sqlStr(aid.id)}, ${sqlNum(aid.stationNo ?? null)}, ${sqlStr(aid.name)}, ${sqlNum(aid.distanceKm ?? null)}, ${sqlNum(aid.intervalKm ?? null)}, ${sqlStr(JSON.stringify(aid.items || []))}, ${aid.isSpecial ? 1 : 0}, ${sqlStr(aid.note || null)});`
    );
    csvAids.push([ev.id, aid.stationNo ?? '', aid.name, aid.distanceKm ?? '', aid.intervalKm ?? '', (aid.items || []).join(' / '), aid.isSpecial ? 'TRUE' : 'FALSE', aid.note || '']);
  }

  for (const med of ev.medicalPosts || []) {
    sqlLines.push(
      `INSERT INTO medical_posts (event_id, post_no, name, distance_km, location) VALUES (${sqlStr(ev.id)}, ${sqlNum(med.postNo)}, ${sqlStr(med.name)}, ${sqlNum(med.distanceKm)}, ${sqlStr(med.location)});`
    );
  }

  for (const ep of ev.elevationSummary?.keyPoints || []) {
    sqlLines.push(
      `INSERT INTO elevation_points (event_id, distance_km, elevation_m, label) VALUES (${sqlStr(ev.id)}, ${sqlNum(ep.km)}, ${sqlNum(ep.elevationM)}, ${sqlStr(ep.label || null)});`
    );
  }

  const routePts = ev.route?.points || ev.route?.waypoints || [];
  routePts.forEach((wp, idx) => {
    sqlLines.push(
      `INSERT INTO route_points (event_id, seq, distance_km, name, lat, lng) VALUES (${sqlStr(ev.id)}, ${idx + 1}, ${sqlNum(wp.km ?? null)}, ${sqlStr(wp.name || null)}, ${sqlNum(wp.lat)}, ${sqlNum(wp.lng)});`
    );
  });
}

sqlLines.push('COMMIT;');

const eventIndex = allEvents.map((ev) => ({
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

const distEventsDir = path.join(distDir, 'events');
if (!fs.existsSync(distEventsDir)) fs.mkdirSync(distEventsDir, { recursive: true });

fs.writeFileSync(path.join(dbDir, 'seed.sql'), sqlLines.join('\n') + '\n', 'utf-8');
fs.writeFileSync(path.join(csvDir, 'events.csv'), '\uFEFF' + csvEvents.map((r) => r.map(csvCell).join(',')).join('\n') + '\n', 'utf-8');
fs.writeFileSync(path.join(csvDir, 'gates.csv'), '\uFEFF' + csvGates.map((r) => r.map(csvCell).join(',')).join('\n') + '\n', 'utf-8');
fs.writeFileSync(path.join(csvDir, 'aid_stations.csv'), '\uFEFF' + csvAids.map((r) => r.map(csvCell).join(',')).join('\n') + '\n', 'utf-8');
fs.writeFileSync(
  path.join(distDir, 'events_index.js'),
  `// 自動生成ファイル（直接編集しないでください）\nwindow.MARATHON_EVENTS_INDEX = ${JSON.stringify(eventIndex)};\n`,
  'utf-8'
);
fs.writeFileSync(
  path.join(distDir, 'events_bundle.js'),
  `// 自動生成ファイル（直接編集しないでください）\nwindow.MARATHON_EVENTS = ${JSON.stringify(allEvents)};\n`,
  'utf-8'
);
allEvents.forEach((ev) => {
  fs.writeFileSync(
    path.join(distEventsDir, `${ev.id}.js`),
    `// 自動生成ファイル（直接編集しないでください）\nwindow.__onMarathonEventLoaded && window.__onMarathonEventLoaded(${JSON.stringify(ev.id)}, ${JSON.stringify(ev)});\n`,
    'utf-8'
  );
});

console.log(`検証＆ビルド完了: ${allEvents.length}大会`);
allEvents.forEach((e) => {
  const ptCount = (e.route?.points || e.route?.waypoints || []).length;
  console.log(` - ${e.id} (${e.name}): 計測${e.checkpoints.length}地点 / 関門${e.gates.length} / エイド${e.aidStations.length} / 座標${ptCount}点`);
});
