PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS app_state (
    state_key TEXT PRIMARY KEY,
    state_value TEXT NOT NULL
);

INSERT OR IGNORE INTO app_state (state_key, state_value) VALUES
    ('import_status', 'empty'),
    ('revision', '0'),
    ('color_source_name', 'kolor');

CREATE TABLE IF NOT EXISTS sheet_headers (
    sheet_key TEXT PRIMARY KEY,
    source_name TEXT NOT NULL,
    row_json TEXT NOT NULL
);

-- Surrogate row IDs and nonunique legacy IDs preserve duplicate and orphan rows.
CREATE TABLE IF NOT EXISTS clients (
    row_id INTEGER PRIMARY KEY AUTOINCREMENT,
    row_position INTEGER NOT NULL,
    legacy_id TEXT NOT NULL,
    numer TEXT NOT NULL,
    nazwa TEXT NOT NULL,
    row_json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_clients_legacy_id ON clients (legacy_id, row_position);

CREATE TABLE IF NOT EXISTS patterns (
    row_id INTEGER PRIMARY KEY AUTOINCREMENT,
    row_position INTEGER NOT NULL,
    legacy_id TEXT NOT NULL,
    numer TEXT NOT NULL,
    nazwa TEXT NOT NULL,
    klient_id TEXT NOT NULL,
    zdjecie_url TEXT NOT NULL,
    parent_id TEXT NOT NULL,
    row_json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_patterns_legacy_id ON patterns (legacy_id, row_position);
CREATE INDEX IF NOT EXISTS idx_patterns_client_number ON patterns (klient_id, numer, row_position);

CREATE TABLE IF NOT EXISTS sections (
    row_id INTEGER PRIMARY KEY AUTOINCREMENT,
    row_position INTEGER NOT NULL,
    wzor_id TEXT NOT NULL,
    nr_sekcji TEXT NOT NULL,
    kolor TEXT NOT NULL,
    anilox TEXT NOT NULL,
    kolor_hex_override TEXT NOT NULL,
    row_json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sections_pattern ON sections (wzor_id, row_position);

CREATE TABLE IF NOT EXISTS notes (
    row_id INTEGER PRIMARY KEY AUTOINCREMENT,
    row_position INTEGER NOT NULL,
    wzor_id TEXT NOT NULL,
    autor TEXT NOT NULL,
    data TEXT NOT NULL,
    tresc TEXT NOT NULL,
    row_json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notes_pattern ON notes (wzor_id, row_position);

CREATE TABLE IF NOT EXISTS history (
    row_id INTEGER PRIMARY KEY AUTOINCREMENT,
    row_position INTEGER NOT NULL,
    data TEXT NOT NULL,
    kto TEXT NOT NULL,
    akcja TEXT NOT NULL,
    szczegoly TEXT NOT NULL,
    row_json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_history_date ON history (row_position);

CREATE TABLE IF NOT EXISTS aniloxy (
    row_id INTEGER PRIMARY KEY AUTOINCREMENT,
    row_position INTEGER NOT NULL,
    anilox TEXT NOT NULL,
    row_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS colors (
    row_id INTEGER PRIMARY KEY AUTOINCREMENT,
    row_position INTEGER NOT NULL,
    nazwa TEXT NOT NULL,
    hex TEXT NOT NULL,
    autor TEXT NOT NULL,
    data TEXT NOT NULL,
    row_json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_colors_name ON colors (nazwa, row_position);

CREATE TABLE IF NOT EXISTS users (
    name TEXT PRIMARY KEY,
    role TEXT NOT NULL CHECK (role IN ('admin', 'operator')),
    display_order INTEGER NOT NULL,
    pin_salt TEXT NOT NULL,
    pin_hash TEXT NOT NULL,
    pin_iterations INTEGER NOT NULL,
    active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('admin', 'operator', 'guest')),
    expires_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_expiry ON sessions (expires_at);

CREATE TABLE IF NOT EXISTS login_limits (
    key_hash TEXT PRIMARY KEY,
    attempts INTEGER NOT NULL,
    window_started_at INTEGER NOT NULL,
    blocked_until INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS operations (
    operation_id TEXT PRIMARY KEY,
    request_hash TEXT NOT NULL,
    actor TEXT NOT NULL,
    kind TEXT NOT NULL,
    created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS operation_revisions (
    operation_id TEXT PRIMARY KEY,
    revision INTEGER NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS issued_ids (
    sheet_key TEXT NOT NULL,
    legacy_id TEXT NOT NULL,
    operation_id TEXT NOT NULL UNIQUE,
    PRIMARY KEY (sheet_key, legacy_id)
);

CREATE TABLE IF NOT EXISTS mirror_outbox (
    operation_id TEXT PRIMARY KEY,
    payload_json TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    attempts INTEGER NOT NULL DEFAULT 0,
    next_attempt_at INTEGER NOT NULL DEFAULT 0,
    lease_token TEXT,
    lease_until INTEGER NOT NULL DEFAULT 0,
    last_error TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mirror_outbox_due ON mirror_outbox (status, next_attempt_at, created_at);

CREATE TABLE IF NOT EXISTS worker_leases (
    lease_name TEXT PRIMARY KEY,
    lease_token TEXT NOT NULL DEFAULT '',
    lease_until INTEGER NOT NULL DEFAULT 0
);
INSERT OR IGNORE INTO worker_leases (lease_name, lease_token, lease_until) VALUES
    ('import', '', 0),
    ('mirror', '', 0);
