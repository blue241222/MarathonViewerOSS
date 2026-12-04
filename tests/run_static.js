/**
 * Layer 1: Static Analysis
 * 動かさずにコード・HTML・JSONの構文や必須要素を検証する
 */
const fs = require('node:fs');
const path = require('node:path');
const { execSync } = require('node:child_process');

const rootDir = path.resolve(__dirname, '..');

// 1. JS構文チェック (node --check)
const jsTargets = [
  'js/app.js',
  'js/gpx-parser.js',
  'js/ouen-parser.js',
  'js/mascots.js',
  'scripts/build_db.js',
  'scripts/validate_events.js'
];
for (const rel of jsTargets) {
  execSync(`node --check "${path.join(rootDir, rel)}"`, { stdio: 'pipe' });
}
console.log(`[Static] JS構文チェックOK (${jsTargets.length}ファイル)`);

// 2. 大会JSONスキーマ・規約・個人情報ガード検証
execSync('node scripts/validate_events.js', { cwd: rootDir, stdio: 'inherit' });

// 3. index.html 必須DOM IDチェック
const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf-8');
const requiredIds = [
  'filter-prefecture',
  'filter-keyword',
  'event-selector',
  'course-map',
  'replay-map',
  'btn-replay-toggle',
  'btn-open-ouen-modal'
];
for (const id of requiredIds) {
  if (!html.includes(`id="${id}"`)) {
    throw new Error(`index.html に必須ID "${id}" が見つかりません`);
  }
}
console.log(`[Static] index.html 必須DOM IDチェックOK (${requiredIds.length}項目)`);
