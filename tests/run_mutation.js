/**
 * Layer 0 (Outside): Mutation Test (テストのテスト)
 * コードにわざと小さなバグ（ミュータント）を埋め込み、Unitテストが確実に失敗するかを検証する
 */
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const rootDir = path.resolve(__dirname, '..');

const mutations = [
  {
    name: 'ouen-parser: parseTimeToSeconds の 3600 -> 60 誤計算',
    file: 'js/ouen-parser.js',
    find: 'return parts[0] * 3600 + parts[1] * 60 + parts[2];',
    replace: 'return parts[0] * 60 + parts[1] * 60 + parts[2];'
  },
  {
    name: 'ouen-parser: formatPace の繰り上がり条件 (s === 60 -> s === 61)',
    file: 'js/ouen-parser.js',
    find: 'if (s === 60) {',
    replace: 'if (s === 61) {'
  },
  {
    name: 'ouen-parser: getRunnerDistanceAtTime の Finish 判定 (>= -> >)',
    file: 'js/ouen-parser.js',
    find: 'if (t >= last.time) {',
    replace: 'if (t > last.time) {'
  },
  {
    name: 'gpx-parser: interpolateLatLngAtKm の補間計算 (+ -> -)',
    file: 'js/gpx-parser.js',
    find: 'p1.lat + (p2.lat - p1.lat) * ratio,',
    replace: 'p1.lat - (p2.lat - p1.lat) * ratio,'
  }
];

let killed = 0;

for (const m of mutations) {
  const targetPath = path.join(rootDir, m.file);
  const original = fs.readFileSync(targetPath, 'utf-8');
  if (!original.includes(m.find)) {
    throw new Error(`ミューテーション対象が見つかりません: ${m.name}`);
  }

  try {
    fs.writeFileSync(targetPath, original.replace(m.find, m.replace), 'utf-8');
    const res = spawnSync('node', ['--test', 'tests/unit.test.js'], {
      cwd: rootDir,
      stdio: 'pipe'
    });
    if (res.status !== 0) {
      killed += 1;
      console.log(`[Mutation] KILLED (検知成功): ${m.name}`);
    } else {
      console.error(`[Mutation] SURVIVED (検知漏れ!): ${m.name}`);
    }
  } finally {
    // 必ず元のコードへ復元
    fs.writeFileSync(targetPath, original, 'utf-8');
  }
}

console.log(`[Mutation] Score: ${killed}/${mutations.length} (${Math.round((killed / mutations.length) * 100)}%)`);
if (killed !== mutations.length) {
  process.exit(1);
}
