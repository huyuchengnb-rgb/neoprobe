-- Working metadata and the last approved snapshot are separate.
CREATE TABLE mods (
  id TEXT PRIMARY KEY NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  metadata TEXT NOT NULL CHECK(json_valid(metadata)),
  cover_key TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','archived')),
  live_metadata TEXT,
  live_cover_key TEXT,
  active_version_id TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  published_at INTEGER,
  CHECK(status <> 'published' OR (active_version_id IS NOT NULL AND live_metadata IS NOT NULL))
);
CREATE INDEX mods_status ON mods(status,published_at DESC,id);

CREATE TABLE upload_sessions (
  id TEXT PRIMARY KEY NOT NULL,
  mod_id TEXT NOT NULL REFERENCES mods(id),
  creator TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('cover','package')),
  object_key TEXT UNIQUE NOT NULL,
  filename TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL CHECK(size>0),
  fingerprint TEXT NOT NULL,
  part_size INTEGER NOT NULL,
  parts INTEGER NOT NULL,
  upload_id TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'open' CHECK(state IN ('open','complete','aborted')),
  lease TEXT,
  lease_until INTEGER,
  expires_at INTEGER NOT NULL,
  completed_at INTEGER,
  etag TEXT
);
CREATE INDEX sessions_cleanup ON upload_sessions(state,expires_at);
CREATE TABLE upload_parts (
  session_id TEXT NOT NULL REFERENCES upload_sessions(id),
  part_number INTEGER NOT NULL,
  etag TEXT NOT NULL,
  PRIMARY KEY(session_id,part_number)
);

CREATE TABLE mod_versions (
  id TEXT PRIMARY KEY NOT NULL,
  mod_id TEXT NOT NULL REFERENCES mods(id),
  version TEXT NOT NULL,
  object_key TEXT UNIQUE NOT NULL REFERENCES upload_sessions(object_key),
  filename TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  etag TEXT NOT NULL,
  changelog TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published')),
  created_at INTEGER NOT NULL,
  published_at INTEGER,
  download_count INTEGER NOT NULL DEFAULT 0,
  UNIQUE(mod_id,version)
);
CREATE INDEX versions_by_mod ON mod_versions(mod_id,status,published_at DESC);
CREATE TABLE admin_audit_logs (
  id INTEGER PRIMARY KEY,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
