import { sql } from 'drizzle-orm';
import { sqliteTable, text, integer, check, index, primaryKey, uniqueIndex } from 'drizzle-orm/sqlite-core';
export const workspaces = sqliteTable('workspaces', { owner: text('owner').primaryKey(), payload: text('payload').notNull(), revision: integer('revision').notNull().default(0), updatedAt: text('updated_at').notNull() });
export const attachments = sqliteTable('attachments', { id: text('id').primaryKey(), owner: text('owner').notNull(), itemId: text('item_id').notNull(), objectKey: text('object_key').notNull(), name: text('name').notNull(), size: integer('size').notNull(), mime: text('mime').notNull(), createdAt: text('created_at').notNull() });
export const aiProviders = sqliteTable('ai_providers', { id: text('id').primaryKey(), owner: text('owner').notNull(), name: text('name').notNull(), baseUrl: text('base_url').notNull(), model: text('model').notNull(), protocol: text('protocol').notNull(), encryptedKey: text('encrypted_key').notNull(), active: integer('active').notNull().default(0), createdAt: text('created_at').notNull(), lastCall: integer('last_call') });

export const user = sqliteTable('auth_user', {
 id:text('id').primaryKey(), name:text('name').notNull(), email:text('email').notNull().unique(),
 emailVerified:integer('email_verified',{mode:'boolean'}).notNull().default(false), image:text('image'),
 createdAt:integer('created_at',{mode:'timestamp_ms'}).notNull(), updatedAt:integer('updated_at',{mode:'timestamp_ms'}).notNull()
});
export const session = sqliteTable('auth_session', {
 id:text('id').primaryKey(), expiresAt:integer('expires_at',{mode:'timestamp_ms'}).notNull(), token:text('token').notNull().unique(),
 createdAt:integer('created_at',{mode:'timestamp_ms'}).notNull(), updatedAt:integer('updated_at',{mode:'timestamp_ms'}).notNull(),
 ipAddress:text('ip_address'), userAgent:text('user_agent'), userId:text('user_id').notNull().references(()=>user.id,{onDelete:'cascade'})
});
export const account = sqliteTable('auth_account', {
 id:text('id').primaryKey(), accountId:text('account_id').notNull(), providerId:text('provider_id').notNull(), userId:text('user_id').notNull().references(()=>user.id,{onDelete:'cascade'}),
 accessToken:text('access_token'), refreshToken:text('refresh_token'), idToken:text('id_token'),
 accessTokenExpiresAt:integer('access_token_expires_at',{mode:'timestamp_ms'}), refreshTokenExpiresAt:integer('refresh_token_expires_at',{mode:'timestamp_ms'}),
 scope:text('scope'), password:text('password'), createdAt:integer('created_at',{mode:'timestamp_ms'}).notNull(), updatedAt:integer('updated_at',{mode:'timestamp_ms'}).notNull()
});
export const verification = sqliteTable('auth_verification', {id:text('id').primaryKey(),identifier:text('identifier').notNull(),value:text('value').notNull(),expiresAt:integer('expires_at',{mode:'timestamp_ms'}).notNull(),createdAt:integer('created_at',{mode:'timestamp_ms'}).notNull(),updatedAt:integer('updated_at',{mode:'timestamp_ms'}).notNull()});
export const rateLimit = sqliteTable('auth_rate_limit',{id:text('id').primaryKey(),key:text('key').notNull().unique(),count:integer('count').notNull(),lastRequest:integer('last_request').notNull()});
export const members = sqliteTable('members',{id:text('id').primaryKey(),role:text('role').notNull(),active:integer('active').notNull().default(1),createdAt:integer('created_at').notNull()});
export const identities = sqliteTable('identities',{id:text('id').primaryKey(),memberId:text('member_id').notNull().references(()=>members.id),provider:text('provider').notNull(),subject:text('subject').notNull(),email:text('email').notNull()});
export const invitations = sqliteTable('invitations',{id:text('id').primaryKey(),tokenHash:text('token_hash').notNull().unique(),email:text('email').notNull(),createdAt:integer('created_at').notNull(),expiresAt:integer('expires_at').notNull(),usedAt:integer('used_at'),usedBy:text('used_by'),revokedAt:integer('revoked_at'),createdBy:text('created_by').notNull()});
export const authSettings = sqliteTable('auth_settings',{key:text('key').primaryKey(),value:text('value').notNull()});
export const authAttempts = sqliteTable('auth_attempts',{key:text('key').primaryKey(),count:integer('count').notNull(),window:integer('window').notNull()});

export const crossrefGate = sqliteTable('crossref_gate', {
 id: integer('id').primaryKey(), token: text('token'),
 leaseUntil: integer('lease_until').notNull().default(0),
 nextAt: integer('next_at').notNull().default(0),
 spacing: integer('spacing').notNull().default(1000),
}, table => [check('crossref_gate_singleton', sql`${table.id} = 1`)]);

export const researchSessions = sqliteTable('research_sessions', {
 id:text('id').primaryKey(),owner:text('owner').notNull(),payload:text('payload'),
 createdAt:integer('created_at').notNull(),expiresAt:integer('expires_at').notNull(),
}, table=>[index('research_sessions_owner_expiry').on(table.owner,table.expiresAt)]);

export const workspaceGuards = sqliteTable('workspace_guards', { owner:text('owner').primaryKey(), epoch:integer('epoch').notNull().default(0), blocked:integer('blocked').notNull().default(0) });
export const workspaceOperations = sqliteTable('workspace_operations', { id:text('id').primaryKey(), owner:text('owner').notNull(), epoch:integer('epoch').notNull(), startedAt:integer('started_at').notNull() },t=>[index('workspace_operations_owner').on(t.owner)]);
export const workspacePurges = sqliteTable('workspace_purges', { owner:text('owner').primaryKey(), token:text('token').notNull(), revision:integer('revision').notNull(), status:text('status').notNull(), counts:text('counts').notNull(), createdAt:integer('created_at').notNull(), runner:text('runner') });

export const identifierGate = sqliteTable('identifier_gate', {
 provider:text('provider').primaryKey(), token:text('token'),
 leaseUntil:integer('lease_until').notNull().default(0),
 nextAt:integer('next_at').notNull().default(0),
 spacing:integer('spacing').notNull().default(1000),
}, table=>[check('identifier_gate_provider', sql`${table.provider} IN ('arxiv','pmid','isbn','europepmc')`)]);

// Scene payloads contain public-on-this-board snapshots only; private source locators live in bindings.
export const whiteboards = sqliteTable('whiteboards', {
 id:text('id').primaryKey(),owner:text('owner').notNull(),title:text('title').notNull(),legacyScope:text('legacy_scope'),
 scene:text('scene').notNull().default('{"elements":[],"appState":{}}'),revision:integer('revision').notNull().default(0),shared:integer('shared').notNull().default(0),aclVersion:integer('acl_version').notNull().default(0),backupKey:text('backup_key'),createdAt:integer('created_at').notNull(),updatedAt:integer('updated_at').notNull()
},t=>[uniqueIndex('whiteboards_owner_scope').on(t.owner,t.legacyScope)]);
export const whiteboardMembers=sqliteTable('whiteboard_members',{boardId:text('board_id').notNull(),memberId:text('member_id').notNull(),role:text('role').notNull()},t=>[primaryKey({columns:[t.boardId,t.memberId]}),check('whiteboard_role',sql`${t.role} IN ('viewer','editor')`)]);
export const whiteboardBindings=sqliteTable('whiteboard_bindings',{id:text('id').primaryKey(),boardId:text('board_id').notNull(),owner:text('owner').notNull(),source:text('source').notNull(),snapshot:text('snapshot').notNull()});
export const whiteboardAssets=sqliteTable('whiteboard_assets',{id:text('id').notNull(),boardId:text('board_id').notNull(),objectKey:text('object_key').notNull(),mime:text('mime').notNull(),size:integer('size').notNull(),createdAt:integer('created_at').notNull()},t=>[primaryKey({columns:[t.boardId,t.id]})]);
export const whiteboardReceipts=sqliteTable('whiteboard_receipts',{boardId:text('board_id').notNull(),requestId:text('request_id').notNull(),memberId:text('member_id').notNull(),digest:text('digest').notNull(),revision:integer('revision').notNull()},t=>[primaryKey({columns:[t.boardId,t.requestId]})]);

export const researchConversations=sqliteTable('research_conversations',{
 id:text('id').primaryKey(),owner:text('owner').notNull(),metadata:text('metadata').notNull(),etag:text('etag').notNull(),title:text('title').notNull(),projectId:text('project_id'),activeLeaf:text('active_leaf'),createdAt:integer('created_at').notNull(),updatedAt:integer('updated_at').notNull()
},t=>[index('research_conversations_owner').on(t.owner,t.updatedAt)]);
export const researchMessages=sqliteTable('research_messages',{
 id:text('id').primaryKey(),conversationId:text('conversation_id').notNull(),owner:text('owner').notNull(),parentId:text('parent_id'),requestId:text('request_id').notNull(),payload:text('payload').notNull(),searchText:text('search_text').notNull(),createdAt:integer('created_at').notNull()
},t=>[uniqueIndex('research_messages_request').on(t.conversationId,t.requestId),index('research_messages_conversation').on(t.owner,t.conversationId,t.parentId)]);
export const researchSnapshots=sqliteTable('research_snapshots',{id:text('id').notNull(),owner:text('owner').notNull(),payload:text('payload').notNull()},t=>[primaryKey({columns:[t.id,t.owner]})]);
export const researchJobs=sqliteTable('research_jobs',{
 id:text('id').primaryKey(),owner:text('owner').notNull(),conversationId:text('conversation_id').notNull(),requestId:text('request_id').notNull(),input:text('input').notNull(),status:text('status').notNull(),leaseToken:text('lease_token'),leaseUntil:integer('lease_until'),dispatchedAt:integer('dispatched_at'),sequence:integer('sequence').notNull().default(0),partial:text('partial').notNull().default(''),phase:text('phase').notNull().default('queued'),error:text('error'),createdAt:integer('created_at').notNull(),updatedAt:integer('updated_at').notNull()
},t=>[uniqueIndex('research_jobs_request').on(t.owner,t.requestId),uniqueIndex('research_jobs_active').on(t.conversationId).where(sql`${t.status} IN ('queued','running','stopping')`),index('research_jobs_queue').on(t.status,t.createdAt)]);
export const researchJobEvents=sqliteTable('research_job_events',{jobId:text('job_id').notNull(),sequence:integer('sequence').notNull(),type:text('type').notNull(),payload:text('payload').notNull(),createdAt:integer('created_at').notNull()},t=>[primaryKey({columns:[t.jobId,t.sequence]})]);
export const researchChatFiles=sqliteTable('research_chat_files',{id:text('id').primaryKey(),owner:text('owner').notNull(),conversationId:text('conversation_id'),name:text('name').notNull(),mime:text('mime').notNull(),objectKey:text('object_key').notNull(),text:text('text').notNull(),pages:text('pages').notNull(),createdAt:integer('created_at').notNull(),retained:integer('retained').notNull().default(0),size:integer('size').notNull().default(0)},t=>[index('research_chat_files_owner').on(t.owner,t.conversationId)]);
export const researchFileCleanup=sqliteTable('research_file_cleanup',{objectKey:text('object_key').primaryKey(),owner:text('owner').notNull()});
