CREATE TABLE `identifier_gate` (
	`provider` text PRIMARY KEY NOT NULL,
	`token` text,
	`lease_until` integer DEFAULT 0 NOT NULL,
	`next_at` integer DEFAULT 0 NOT NULL,
	`spacing` integer DEFAULT 1000 NOT NULL,
	CONSTRAINT "identifier_gate_provider" CHECK("identifier_gate"."provider" IN ('arxiv','pmid','isbn'))
);
