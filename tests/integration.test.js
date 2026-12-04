/**
 * Layer 3: Integration Tests (node:test)
 * build_db.js -> dist/events_index.js / dist/events/*.js / db/schema.sql + db/seed.sql (SQLite) の連携を検証する
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { execSync } = require('node:child_process');

const rootDir = path.resolve(__dirname, '..');

test('Integration: build_db.js outputs consistent events_index.js, per-event JS, and bundle', () => {
  execSync('node scripts/build_db.js', { cwd: rootDir, stdio: 'pipe' });

  // 1. events_index.js のロード検証
  const indexCode = fs.readFileSync(path.join(rootDir, 'dist', 'events_index.js'), 'utf-8');
  const indexSandbox = { window: {} };
  vm.runInNewContext(indexCode, indexSandbox);
  const indexList = indexSandbox.window.MARATHON_EVENTS_INDEX;
  assert.ok(Array.isArray(indexList) && indexList.length >= 5, '5大会以上のメタデータが出力されていること');

  // 2. 各大会の dist/events/<id>.js 動的ロード互換性検証
  for (const meta of indexList) {
    const evJsPath = path.join(rootDir, 'dist', 'events', `${meta.id}.js`);
    assert.ok(fs.existsSync(evJsPath), `${meta.id}.js が存在すること`);
    let loadedData = null;
    const evSandbox = {
      window: {
        __onMarathonEventLoaded: (id, data) => {
          if (id === meta.id) loadedData = data;
        }
      }
    };
    vm.runInNewContext(fs.readFileSync(evJsPath, 'utf-8'), evSandbox);
    assert.ok(loadedData && loadedData.id === meta.id, `${meta.id}.js が正しくコールバックへデータを渡せること`);
    assert.ok(Array.isArray(loadedData.route?.points || loadedData.route?.waypoints), `${meta.id} にルート座標があること`);
  }
});

test('Integration: SQLite schema.sql + seed.sql imports cleanly and matches event counts', (t) => {
  try {
    execSync('which sqlite3', { stdio: 'ignore' });
  } catch {
    t.skip('sqlite3 CLI が見つからないためスキップ');
    return;
  }

  const tmpDb = path.join('/tmp', `marathon_test_${Date.now()}.db`);
  try {
    execSync(`sqlite3 "${tmpDb}" < db/schema.sql`, { cwd: rootDir, stdio: 'pipe' });
    execSync(`sqlite3 "${tmpDb}" < db/seed.sql`, { cwd: rootDir, stdio: 'pipe' });
    const countStr = execSync(`sqlite3 "${tmpDb}" "SELECT COUNT(*) FROM events;"`, { cwd: rootDir, encoding: 'utf-8' }).trim();
    const jsonCount = fs.readdirSync(path.join(rootDir, 'events')).filter((f) => f.endsWith('.json')).length;
    assert.equal(Number(countStr), jsonCount, 'SQLite の events 件数が JSON ファイル数と一致すること');
  } finally {
    if (fs.existsSync(tmpDb)) fs.unlinkSync(tmpDb);
  }
});
