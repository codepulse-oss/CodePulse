-- Idempotent v3.1.6 additive D1 schema migration for existing telemetry_events deployments
ALTER TABLE telemetry_events ADD COLUMN seo_score INTEGER;
ALTER TABLE telemetry_events ADD COLUMN geo_score INTEGER;
ALTER TABLE telemetry_events ADD COLUMN a11y_score INTEGER;
ALTER TABLE telemetry_events ADD COLUMN vitals_grade TEXT;
ALTER TABLE telemetry_events ADD COLUMN ui_theme TEXT;
ALTER TABLE telemetry_events ADD COLUMN zen_mode_used INTEGER;
ALTER TABLE telemetry_events ADD COLUMN report_format TEXT;
ALTER TABLE telemetry_events ADD COLUMN local_ai_runtime TEXT;
ALTER TABLE telemetry_events ADD COLUMN error_component TEXT;
ALTER TABLE telemetry_events ADD COLUMN error_fingerprint TEXT;
CREATE INDEX IF NOT EXISTS idx_tel_type_received ON telemetry_events(event_type, received_at);
