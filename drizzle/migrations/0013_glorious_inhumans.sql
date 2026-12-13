PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_courses` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`slug` text NOT NULL,
	`short_description` text,
	`description` text,
	`thumbnail_url` text,
	`level` text DEFAULT 'BEGINNER' NOT NULL,
	`price` real DEFAULT 0 NOT NULL,
	`access_duration_days` integer,
	`status` text DEFAULT 'DRAFT' NOT NULL,
	`prerequisite_course_id` text,
	`what_you_learn` text DEFAULT '[]' NOT NULL,
	`requirements` text DEFAULT '[]' NOT NULL,
	`category_id` text,
	`instructor_id` text,
	`published_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`category_id`) REFERENCES `course_categories`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`instructor_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
INSERT INTO `__new_courses`("id", "title", "slug", "short_description", "description", "thumbnail_url", "level", "price", "access_duration_days", "status", "prerequisite_course_id", "what_you_learn", "requirements", "category_id", "instructor_id", "published_at", "created_at", "updated_at") SELECT "id", "title", "slug", "short_description", "description", "thumbnail_url", "level", "price", "access_duration_days", "status", "prerequisite_course_id", "what_you_learn", "requirements", "category_id", "instructor_id", "published_at", "created_at", "updated_at" FROM `courses`;--> statement-breakpoint
DROP TABLE `courses`;--> statement-breakpoint
ALTER TABLE `__new_courses` RENAME TO `courses`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE UNIQUE INDEX `courses_slug_key` ON `courses` (`slug`);--> statement-breakpoint
CREATE INDEX `courses_status_idx` ON `courses` (`status`);--> statement-breakpoint
CREATE INDEX `courses_category_id_idx` ON `courses` (`category_id`);--> statement-breakpoint
CREATE INDEX `courses_instructor_id_idx` ON `courses` (`instructor_id`);