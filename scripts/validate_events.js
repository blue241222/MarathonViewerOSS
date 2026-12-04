/**
 * MarathonViewerOSS 大会JSONデータ検証スクリプト
 * 外部PR・ローカル検証用（依存パッケージなし）
 */
const fs = require('fs');
const path = require('path');

const eventsDir = path.resolve(__dirname, '..', 'events');
const files = fs.readdirSync(eventsDir).filter((f) => f.endsWith('.json')).sort();

if (files.length === 0) {
  console.error('ERROR: events/ ディレクトリに .json ファイルがありません。');
  process.exit(1);
}

const errors = [];
const seenIds = new Set();

function addError(file, msg) {
  errors.push(`[${file}] ${msg}`);
}

const DUMMY_NAME_RE = /(サンプル|ランナー|runner|dummy|test|テスト|仮想|モデル)/i;
const PII_EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;

for (const file of files) {
  const fullPath = path.join(eventsDir, file);
  let ev;
  try {
    ev = JSON.parse(fs.readFileSync(fullPath, 'utf-8'));
  } catch (err) {
    addError(file, `JSONパースエラー: ${err.message}`);
    continue;
  }

  // ID・ファイル名整合性
  if (!ev.id || typeof ev.id !== 'string' || !/^[a-z0-9-]+$/.test(ev.id)) {
    addError(file, 'id は半角英小文字・数字・ハイフン（^[a-z0-9-]+$）で指定してください');
  } else {
    const expectedFile = `${ev.id}.json`;
    if (file !== expectedFile) {
      addError(file, `ファイル名 (${file}) と id (${ev.id}) が一致しません（推奨: ${expectedFile}）`);
    }
    if (seenIds.has(ev.id)) {
      addError(file, `id "${ev.id}" が重複しています`);
    }
    seenIds.add(ev.id);
  }

  // 基本項目
  if (!ev.name || typeof ev.name !== 'string') addError(file, 'name が必須です');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ev.date || '')) addError(file, 'date は YYYY-MM-DD 形式で指定してください');
  if (!/^\d{2}:\d{2}$/.test(ev.startTime || '')) addError(file, 'startTime は HH:MM 形式で指定してください');
  if (typeof ev.distanceKm !== 'number' || ev.distanceKm < 1) {
    addError(file, 'distanceKm は 1 以上の数値で指定してください');
  }

  const maxKm = (typeof ev.distanceKm === 'number' ? ev.distanceKm : 42.195) + 1.5;

  // 出典URLチェック
  if (ev.sources?.officialUrl && !/^https?:\/\//.test(ev.sources.officialUrl)) {
    addError(file, 'sources.officialUrl は http:// または https:// で始めてください');
  }

  // checkpoints
  if (!Array.isArray(ev.checkpoints) || ev.checkpoints.length === 0) {
    addError(file, 'checkpoints は1件以上必要です');
  } else {
    ev.checkpoints.forEach((cp, idx) => {
      if (!cp.id || !cp.label || !cp.location) {
        addError(file, `checkpoints[${idx}] に id / label / location のいずれかが不足しています`);
      }
      if (typeof cp.distanceKm !== 'number' || cp.distanceKm < 0 || cp.distanceKm > maxKm) {
        addError(file, `checkpoints[${idx}] の distanceKm (${cp.distanceKm}) が範囲外です`);
      }
    });
  }

  // gates
  if (!Array.isArray(ev.gates)) {
    addError(file, 'gates は配列で指定してください');
  } else {
    ev.gates.forEach((g, idx) => {
      if (g.gateNo === undefined || !g.name || !g.location || !g.closingTime) {
        addError(file, `gates[${idx}] に必須項目が不足しています`);
      }
      if (typeof g.distanceKm !== 'number' || g.distanceKm < 0 || g.distanceKm > maxKm) {
        addError(file, `gates[${idx}] の distanceKm (${g.distanceKm}) が範囲外です`);
      }
    });
  }

  // aidStations
  if (!Array.isArray(ev.aidStations)) {
    addError(file, 'aidStations は配列で指定してください');
  } else {
    ev.aidStations.forEach((aid, idx) => {
      if (!aid.id || !aid.name || !Array.isArray(aid.items)) {
        addError(file, `aidStations[${idx}] に id / name / items のいずれかが不足しています`);
      }
      if (aid.distanceKm !== null && aid.distanceKm !== undefined) {
        if (typeof aid.distanceKm !== 'number' || aid.distanceKm < 0 || aid.distanceKm > maxKm) {
          addError(file, `aidStations[${idx}] の distanceKm (${aid.distanceKm}) が範囲外です`);
        }
      }
    });
  }

  // route 座標チェック
  const pts = ev.route?.points || ev.route?.waypoints || [];
  if (!Array.isArray(pts) || pts.length < 2) {
    addError(file, 'route.points または route.waypoints に2点以上の座標が必要です');
  } else {
    pts.forEach((pt, idx) => {
      if (typeof pt.lat !== 'number' || pt.lat < -90 || pt.lat > 90) {
        addError(file, `route 座標[${idx}] の lat (${pt.lat}) が不正です`);
      }
      if (typeof pt.lng !== 'number' || pt.lng < -180 || pt.lng > 180) {
        addError(file, `route 座標[${idx}] の lng (${pt.lng}) が不正です`);
      }
    });
  }

  // sampleRunners 個人情報混入防止チェック
  if (Array.isArray(ev.sampleRunners)) {
    ev.sampleRunners.forEach((r, idx) => {
      if (!r.id || !r.name || !r.color || !r.splits) {
        addError(file, `sampleRunners[${idx}] に id / name / color / splits のいずれかが不足しています`);
      }
      if (r.name && !DUMMY_NAME_RE.test(r.name)) {
        addError(file, `sampleRunners[${idx}].name ("${r.name}") は実名混入防止のため「サンプル」「ランナー」等のダミー名称を含めてください`);
      }
      const serialized = JSON.stringify(r);
      if (PII_EMAIL_RE.test(serialized)) {
        addError(file, `sampleRunners[${idx}] にメールアドレス形式の文字列が含まれています`);
      }
    });
  }
}

if (errors.length > 0) {
  console.error(`検証エラーが ${errors.length} 件見つかりました:`);
  errors.forEach((e) => console.error(` - ${e}`));
  process.exit(1);
}

console.log(`検証OK: ${files.length} 大会すべてが規約・スキーマに適合しています。`);
