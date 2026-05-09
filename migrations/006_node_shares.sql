CREATE TABLE IF NOT EXISTS node_shares (
    id TEXT PRIMARY KEY,
    node_id TEXT NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
    -- NULL i begge = delt med alle brugere (public)
    shared_with_user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
    shared_with_group_id TEXT REFERENCES groups(id) ON DELETE CASCADE,
    can_edit INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    UNIQUE(node_id, shared_with_user_id, shared_with_group_id)
);

CREATE INDEX IF NOT EXISTS idx_node_shares_node ON node_shares(node_id);
CREATE INDEX IF NOT EXISTS idx_node_shares_user ON node_shares(shared_with_user_id);
CREATE INDEX IF NOT EXISTS idx_node_shares_group ON node_shares(shared_with_group_id);
