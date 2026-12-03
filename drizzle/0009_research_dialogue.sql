CREATE TABLE IF NOT EXISTS research_conversations (
 id TEXT PRIMARY KEY, owner TEXT NOT NULL, metadata TEXT NOT NULL, etag TEXT NOT NULL,
 title TEXT NOT NULL, project_id TEXT, active_leaf TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS research_conversations_owner ON research_conversations(owner,updated_at DESC);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS research_messages (
 id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL, owner TEXT NOT NULL, parent_id TEXT,
 request_id TEXT NOT NULL, payload TEXT NOT NULL, search_text TEXT NOT NULL, created_at INTEGER NOT NULL,
 UNIQUE(conversation_id,request_id)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS research_messages_conversation ON research_messages(owner,conversation_id,parent_id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS research_snapshots (id TEXT NOT NULL,owner TEXT NOT NULL,payload TEXT NOT NULL,PRIMARY KEY(id,owner));
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS research_jobs (
 id TEXT PRIMARY KEY, owner TEXT NOT NULL, conversation_id TEXT NOT NULL, request_id TEXT NOT NULL,
 input TEXT NOT NULL, status TEXT NOT NULL, lease_token TEXT, lease_until INTEGER, dispatched_at INTEGER,
 sequence INTEGER NOT NULL DEFAULT 0, partial TEXT NOT NULL DEFAULT '', phase TEXT NOT NULL DEFAULT 'queued',
 error TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, UNIQUE(owner,request_id)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS research_jobs_active ON research_jobs(conversation_id) WHERE status IN ('queued','running','stopping');
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS research_jobs_queue ON research_jobs(status,created_at);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS research_job_events (
 job_id TEXT NOT NULL,sequence INTEGER NOT NULL,type TEXT NOT NULL,payload TEXT NOT NULL,created_at INTEGER NOT NULL,
 PRIMARY KEY(job_id,sequence)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS research_chat_files (
 id TEXT PRIMARY KEY,owner TEXT NOT NULL,conversation_id TEXT,name TEXT NOT NULL,mime TEXT NOT NULL,
 object_key TEXT NOT NULL,text TEXT NOT NULL,pages TEXT NOT NULL,created_at INTEGER NOT NULL,retained INTEGER NOT NULL DEFAULT 0,size INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS research_chat_files_owner ON research_chat_files(owner,conversation_id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS research_file_cleanup (object_key TEXT PRIMARY KEY,owner TEXT NOT NULL);
--> statement-breakpoint
