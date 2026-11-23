CREATE TABLE `library_item_programs` (
	`id` text PRIMARY KEY NOT NULL,
	`item_id` text NOT NULL,
	`program_id` text NOT NULL,
	FOREIGN KEY (`item_id`) REFERENCES `library_items`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`program_id`) REFERENCES `programs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `library_item_programs_item_program_key` ON `library_item_programs` (`item_id`,`program_id`);--> statement-breakpoint
CREATE INDEX `library_item_programs_program_idx` ON `library_item_programs` (`program_id`);--> statement-breakpoint
CREATE TABLE `library_items` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`author` text,
	`description` text,
	`cover_url` text,
	`kind` text DEFAULT 'FILE' NOT NULL,
	`file_key` text,
	`file_name` text,
	`external_url` text,
	`source` text,
	`copyright_note` text,
	`status` text DEFAULT 'DRAFT' NOT NULL,
	`created_by` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `library_items_status_idx` ON `library_items` (`status`);