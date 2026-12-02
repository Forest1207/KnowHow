CREATE TABLE IF NOT EXISTS whiteboards (
 id TEXT PRIMARY KEY, owner TEXT NOT NULL, title TEXT NOT NULL,
 legacy_scope TEXT, scene TEXT NOT NULL DEFAULT '{"elements":[],"appState":{}}',
 revision INTEGER NOT NULL DEFAULT 0, shared INTEGER NOT NULL DEFAULT 0,
 acl_version INTEGER NOT NULL DEFAULT 0, backup_key TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
 UNIQUE(owner, legacy_scope)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS whiteboard_members (
 board_id TEXT NOT NULL, member_id TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('viewer','editor')),
 PRIMARY KEY(board_id,member_id)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS whiteboard_bindings (
 id TEXT PRIMARY KEY, board_id TEXT NOT NULL, owner TEXT NOT NULL, source TEXT NOT NULL, snapshot TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS whiteboard_assets (
 id TEXT NOT NULL, board_id TEXT NOT NULL, object_key TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY(board_id,id)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS whiteboard_receipts (
 board_id TEXT NOT NULL, request_id TEXT NOT NULL, member_id TEXT NOT NULL, digest TEXT NOT NULL, revision INTEGER NOT NULL,
 PRIMARY KEY(board_id,request_id)
);
