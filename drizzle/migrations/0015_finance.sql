CREATE TABLE `app_settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `fee_invoices` (
	`id` text PRIMARY KEY NOT NULL,
	`number` integer NOT NULL,
	`student_id` text NOT NULL,
	`program_id` text,
	`bundle_id` text,
	`title` text NOT NULL,
	`description` text,
	`amount` real NOT NULL,
	`currency` text DEFAULT 'USD' NOT NULL,
	`due_at` integer,
	`status` text DEFAULT 'OPEN' NOT NULL,
	`locks_assignments` integer DEFAULT true NOT NULL,
	`void_reason` text,
	`created_by_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`student_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`program_id`) REFERENCES `programs`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`bundle_id`) REFERENCES `bundles`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `fee_invoices_number_key` ON `fee_invoices` (`number`);--> statement-breakpoint
CREATE INDEX `fee_invoices_student_id_idx` ON `fee_invoices` (`student_id`);--> statement-breakpoint
CREATE INDEX `fee_invoices_bundle_id_idx` ON `fee_invoices` (`bundle_id`);--> statement-breakpoint
CREATE TABLE `fee_payments` (
	`id` text PRIMARY KEY NOT NULL,
	`invoice_id` text NOT NULL,
	`student_id` text NOT NULL,
	`amount` real NOT NULL,
	`method` text NOT NULL,
	`reference` text,
	`paid_at` integer NOT NULL,
	`receipt_key` text,
	`receipt_name` text,
	`status` text DEFAULT 'PENDING' NOT NULL,
	`note` text,
	`review_note` text,
	`submitted_by_id` text,
	`reviewed_by_id` text,
	`reviewed_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`invoice_id`) REFERENCES `fee_invoices`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`student_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `fee_payments_invoice_id_idx` ON `fee_payments` (`invoice_id`);--> statement-breakpoint
CREATE INDEX `fee_payments_student_id_idx` ON `fee_payments` (`student_id`);--> statement-breakpoint
CREATE INDEX `fee_payments_status_idx` ON `fee_payments` (`status`);--> statement-breakpoint
CREATE TABLE `finance_holds` (
	`id` text PRIMARY KEY NOT NULL,
	`student_id` text NOT NULL,
	`reason` text,
	`created_by_id` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`student_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `finance_holds_student_id_key` ON `finance_holds` (`student_id`);