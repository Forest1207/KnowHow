CREATE TABLE `research_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`payload` text,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `research_sessions_owner_expiry` ON `research_sessions` (`owner`,`expires_at`);