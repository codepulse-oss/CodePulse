CREATE TABLE IF NOT EXISTS telemetry_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  received_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  event_type TEXT NOT NULL,
  install_uuid TEXT NOT NULL,
  app_version TEXT NOT NULL,
  os_platform TEXT NOT NULL,
  ui_language TEXT,
  ai_provider TEXT,
  scan_target TEXT,
  scan_mode TEXT,
  total_findings INTEGER NOT NULL DEFAULT 0,
  critical_count INTEGER NOT NULL DEFAULT 0,
  high_count INTEGER NOT NULL DEFAULT 0,
  medium_count INTEGER NOT NULL DEFAULT 0,
  low_count INTEGER NOT NULL DEFAULT 0,
  category_counts_json TEXT NOT NULL DEFAULT '{}',
  dismissed_rules_json TEXT NOT NULL DEFAULT '[]',
  token_savings_percent INTEGER,
  duration_ms INTEGER,
  error_code TEXT,
  seo_score INTEGER,
  geo_score INTEGER,
  a11y_score INTEGER,
  vitals_grade TEXT,
  ui_theme TEXT,
  zen_mode_used INTEGER,
  report_format TEXT,
  local_ai_runtime TEXT,
  error_component TEXT,
  error_fingerprint TEXT
);

CREATE INDEX IF NOT EXISTS idx_tel_install_uuid ON telemetry_events(install_uuid);
CREATE INDEX IF NOT EXISTS idx_tel_received_at ON telemetry_events(received_at);
CREATE INDEX IF NOT EXISTS idx_tel_event_type ON telemetry_events(event_type);
CREATE INDEX IF NOT EXISTS idx_tel_type_received ON telemetry_events(event_type, received_at);
