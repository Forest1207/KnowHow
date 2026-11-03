CREATE TABLE `crossref_gate` (
	`id` integer PRIMARY KEY NOT NULL,
	`token` text,
	`lease_until` integer DEFAULT 0 NOT NULL,
	`next_at` integer DEFAULT 0 NOT NULL,
	`spacing` integer DEFAULT 1000 NOT NULL,
	CONSTRAINT "crossref_gate_singleton" CHECK("crossref_gate"."id" = 1)
);
