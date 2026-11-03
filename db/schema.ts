import { sql } from 'drizzle-orm';
import { sqliteTable, text, integer, check, index } from 'drizzle-orm/sqlite-core';
export const workspaces = sqliteTable('workspaces', { owner: text('owner').primaryKey(), payload: text('payload').notNull(), revision: integer('revision').notNull().default(0), updatedAt: text('updated_at').notNull() });
export const attachments = sqliteTable('attachments', { id: text('id').primaryKey(), owner: text('owner').notNull(), itemId: text('item_id').notNull(), objectKey: text('object_key').notNull(), name: text('name').notNull(), size: integer('size').notNull(), mime: text('mime').notNull(), createdAt: text('created_at').notNull() });
export const aiProviders = sqliteTable('ai_providers', { id: text('id').primaryKey(), owner: text('owner').notNull(), name: text('name').notNull(), baseUrl: text('base_url').notNull(), model: text('model').notNull(), protocol: text('protocol').notNull(), encryptedKey: text('encrypted_key').notNull(), active: integer('active').notNull().default(0), createdAt: text('created_at').notNull(), lastCall: integer('last_call') });

// Better Auth owns credentials and sessions; no application password implementation.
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

// Shared outbound budget across all Worker isolates; deployed through schema migrations.
export const crossrefGate = sqliteTable('crossref_gate', {
 id: integer('id').primaryKey(), token: text('token'),
 leaseUntil: integer('lease_until').notNull().default(0),
 nextAt: integer('next_at').notNull().default(0),
 spacing: integer('spacing').notNull().default(1000),
}, table => [check('crossref_gate_singleton', sql`${table.id} = 1`)]);

// Bounded temporary per-query results; never part of the permanent workspace payload.
export const researchSessions = sqliteTable('research_sessions', {
 id:text('id').primaryKey(),owner:text('owner').notNull(),payload:text('payload'),
 createdAt:integer('created_at').notNull(),expiresAt:integer('expires_at').notNull(),
}, table=>[index('research_sessions_owner_expiry').on(table.owner,table.expiresAt)]);

// Operational purge guards contain no user content or credential material.
export const workspaceGuards = sqliteTable('workspace_guards', { owner:text('owner').primaryKey(), epoch:integer('epoch').notNull().default(0), blocked:integer('blocked').notNull().default(0) });
export const workspaceOperations = sqliteTable('workspace_operations', { id:text('id').primaryKey(), owner:text('owner').notNull(), epoch:integer('epoch').notNull(), startedAt:integer('started_at').notNull() },t=>[index('workspace_operations_owner').on(t.owner)]);
export const workspacePurges = sqliteTable('workspace_purges', { owner:text('owner').primaryKey(), token:text('token').notNull(), revision:integer('revision').notNull(), status:text('status').notNull(), counts:text('counts').notNull(), createdAt:integer('created_at').notNull(), runner:text('runner') });

// Identifier-provider budgets are independent of the existing Crossref/research gate.
export const identifierGate = sqliteTable('identifier_gate', {
 provider:text('provider').primaryKey(), token:text('token'),
 leaseUntil:integer('lease_until').notNull().default(0),
 nextAt:integer('next_at').notNull().default(0),
 spacing:integer('spacing').notNull().default(1000),
}, table=>[check('identifier_gate_provider', sql`${table.provider} IN ('arxiv','pmid','isbn')`)]);
