-- Expand the provider allowlist without dropping existing pacing or lease state.
-- identifier_gate has no foreign keys or referring tables, so foreign-key enforcement stays enabled.
CREATE TABLE `__new_identifier_gate` (
	`provider` text PRIMARY KEY NOT NULL,
	`token` text,
	`lease_until` integer DEFAULT 0 NOT NULL,
	`next_at` integer DEFAULT 0 NOT NULL,
	`spacing` integer DEFAULT 1000 NOT NULL,
	CONSTRAINT "identifier_gate_provider" CHECK("__new_identifier_gate"."provider" IN ('arxiv','pmid','isbn','europepmc'))
);
--> statement-breakpoint
INSERT INTO `__new_identifier_gate`("provider", "token", "lease_until", "next_at", "spacing") SELECT "provider", "token", "lease_until", "next_at", "spacing" FROM `identifier_gate`;--> statement-breakpoint
DROP TABLE `identifier_gate`;--> statement-breakpoint
ALTER TABLE `__new_identifier_gate` RENAME TO `identifier_gate`;
