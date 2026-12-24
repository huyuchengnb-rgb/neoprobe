-- Track releases that are public or awaiting confirmation of withdrawal.
ALTER TABLE upload_sessions ADD COLUMN may_be_public INTEGER NOT NULL DEFAULT 0 CHECK(may_be_public IN (0,1));
UPDATE upload_sessions SET may_be_public=1 WHERE object_key IN (
 SELECT v.object_key FROM mod_versions v JOIN mods m ON m.id=v.mod_id
 WHERE v.status='published' AND m.status='published'
);
