CREATE TABLE `keyword_target_exclusions` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`pattern` text NOT NULL,
	`mode` text NOT NULL,
	`created_at` text DEFAULT (current_timestamp) NOT NULL,
	`created_by` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `keyword_target_exclusions_project_mode_pattern_idx` ON `keyword_target_exclusions` (`project_id`,`mode`,`pattern`);--> statement-breakpoint
CREATE TABLE `keyword_targets` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`keyword` text NOT NULL,
	`location_code` integer NOT NULL,
	`language_code` text NOT NULL,
	`target_url` text NOT NULL,
	`target_key` text NOT NULL,
	`is_primary` integer DEFAULT false NOT NULL,
	`notes` text,
	`updated_at` text DEFAULT (current_timestamp) NOT NULL,
	`updated_by` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `keyword_targets_project_keyword_market_idx` ON `keyword_targets` (`project_id`,`keyword`,`location_code`,`language_code`);--> statement-breakpoint
CREATE INDEX `keyword_targets_project_target_key_idx` ON `keyword_targets` (`project_id`,`target_key`);--> statement-breakpoint
CREATE TABLE `project_checkpoint_pages` (
	`checkpoint_id` text NOT NULL,
	`target_key` text NOT NULL,
	`url` text NOT NULL,
	PRIMARY KEY(`checkpoint_id`, `target_key`),
	FOREIGN KEY (`checkpoint_id`) REFERENCES `project_checkpoints`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `project_checkpoints` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`date` text NOT NULL,
	`label` text NOT NULL,
	`notes` text,
	`created_at` text DEFAULT (current_timestamp) NOT NULL,
	`created_by` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `project_checkpoints_project_date_idx` ON `project_checkpoints` (`project_id`,`date`);