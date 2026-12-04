-- MarathonViewerOSS データベース定義 (PostgreSQL / Supabase / SQLite 互換)
-- 大会のコース情報（基本情報・計測地点・関門・エイド・救護所・高低差・ルート座標）を格納します。

CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  english_name TEXT,
  event_date TEXT NOT NULL,
  prefecture TEXT,
  city TEXT,
  distance_km REAL NOT NULL,
  start_time TEXT NOT NULL,
  time_limit_minutes INTEGER,
  finish_deadline TEXT,
  ouen_navi_supported INTEGER DEFAULT 1,
  center_lat REAL,
  center_lng REAL,
  official_url TEXT,
  course_map_pdf_url TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS checkpoints (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  checkpoint_id TEXT NOT NULL,
  distance_km REAL NOT NULL,
  label TEXT NOT NULL,
  location TEXT NOT NULL,
  address TEXT
);

CREATE TABLE IF NOT EXISTS gates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  gate_no INTEGER NOT NULL,
  name TEXT NOT NULL,
  distance_km REAL NOT NULL,
  interval_km REAL,
  location TEXT NOT NULL,
  closing_time TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS aid_stations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  station_id TEXT NOT NULL,
  station_no INTEGER,
  name TEXT NOT NULL,
  distance_km REAL,
  interval_km REAL,
  items_json TEXT NOT NULL, -- JSON配列: ["水", "スポーツドリンク", "柿の葉寿司"]
  is_special INTEGER DEFAULT 0,
  note TEXT
);

CREATE TABLE IF NOT EXISTS medical_posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  post_no INTEGER NOT NULL,
  name TEXT NOT NULL,
  distance_km REAL NOT NULL,
  location TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS elevation_points (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  distance_km REAL NOT NULL,
  elevation_m REAL NOT NULL,
  label TEXT
);

CREATE TABLE IF NOT EXISTS route_points (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL,
  distance_km REAL,
  name TEXT,
  lat REAL NOT NULL,
  lng REAL NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_checkpoints_event ON checkpoints(event_id, distance_km);
CREATE INDEX IF NOT EXISTS idx_gates_event ON gates(event_id, distance_km);
CREATE INDEX IF NOT EXISTS idx_aid_stations_event ON aid_stations(event_id, distance_km);
CREATE INDEX IF NOT EXISTS idx_route_points_event ON route_points(event_id, seq);
