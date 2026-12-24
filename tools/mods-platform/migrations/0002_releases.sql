-- A separate GitHub draft for temporary parts prevents fragments from ever being published.
ALTER TABLE upload_sessions ADD COLUMN staging_id TEXT;
ALTER TABLE upload_sessions ADD COLUMN asset_id TEXT;
ALTER TABLE upload_sessions ADD COLUMN asset_name TEXT;
CREATE UNIQUE INDEX github_asset ON upload_sessions(asset_id) WHERE asset_id IS NOT NULL;
CREATE INDEX sessions_by_mod ON upload_sessions(mod_id,kind,state);
ALTER TABLE mods ADD COLUMN publish_lock TEXT;
ALTER TABLE mods ADD COLUMN lock_until INTEGER;
