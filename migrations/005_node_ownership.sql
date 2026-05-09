-- Eksisterende noder får owner_id = NULL (synlige for alle — legacy-adfærd).
-- Nye noder kræver altid owner_id.
ALTER TABLE nodes ADD COLUMN owner_id TEXT REFERENCES users(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_nodes_owner ON nodes(owner_id);
