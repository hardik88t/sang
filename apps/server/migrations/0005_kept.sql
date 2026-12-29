CREATE TABLE `film_jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`film` text NOT NULL,
	`of` text,
	`kind` text NOT NULL,
	`user_id` integer,
	`parent` text,
	`state` text NOT NULL,
	`step` text NOT NULL,
	`pct` integer DEFAULT 0 NOT NULL,
	`why` text,
	`detail` text,
	`wake_at` integer,
	`placed` integer DEFAULT false NOT NULL,
	`can_go_on` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	`started_at` integer,
	`ended_at` integer,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `film_jobs_film` ON `film_jobs` (`film`,`created_at`);--> statement-breakpoint
CREATE INDEX `film_jobs_of` ON `film_jobs` (`of`);--> statement-breakpoint
CREATE INDEX `film_jobs_parent` ON `film_jobs` (`parent`);--> statement-breakpoint
CREATE INDEX `film_jobs_going` ON `film_jobs` (`ended_at`,`user_id`);--> statement-breakpoint
CREATE TABLE `kept` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` integer,
	`state` text NOT NULL,
	`why` text,
	`bytes` integer NOT NULL,
	`file` text,
	`type` text,
	`version` text,
	`seconds` integer,
	`height` integer,
	`audio` text,
	`chapters` text,
	`captions` text,
	`poster` text,
	`print` text,
	`half` text,
	`note` text,
	`keep` text DEFAULT 'auto' NOT NULL,
	`until` integer,
	`created_at` integer NOT NULL,
	`since` integer,
	`used_at` integer NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `kept_owner` ON `kept` (`owner_id`);--> statement-breakpoint
CREATE INDEX `kept_print` ON `kept` (`print`);--> statement-breakpoint
CREATE TABLE `leaving` (
	`name` text PRIMARY KEY NOT NULL,
	`bytes` integer NOT NULL,
	`at` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `videos` ADD `kept_id` text REFERENCES kept(id) ON DELETE set null;--> statement-breakpoint
CREATE INDEX `videos_kept` ON `videos` (`kept_id`);--> statement-breakpoint
CREATE TRIGGER `kept_leaves` AFTER DELETE ON `kept` BEGIN
	INSERT INTO `leaving` (`name`, `bytes`, `at`) VALUES ('films/' || OLD.`id`, OLD.`bytes`, unixepoch() * 1000);
END;
