CREATE TABLE `workspace_guards` (
	`owner` text PRIMARY KEY NOT NULL,
	`epoch` integer DEFAULT 0 NOT NULL,
	`blocked` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `workspace_operations` (
	`id` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`epoch` integer NOT NULL,
	`started_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `workspace_operations_owner` ON `workspace_operations` (`owner`);--> statement-breakpoint
CREATE TABLE `workspace_purges` (
	`owner` text PRIMARY KEY NOT NULL,
	`token` text NOT NULL,
	`revision` integer NOT NULL,
	`status` text NOT NULL,
	`counts` text NOT NULL,
	`created_at` integer NOT NULL,
	`runner` text
);
