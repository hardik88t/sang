-- Nobody could make an account before this one, so these tables start again instead of being carried over.
DROP TABLE `users`;
--> statement-breakpoint
CREATE TABLE `users` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`username` text NOT NULL,
	`pass_hash` text NOT NULL,
	`role` text DEFAULT 'user' NOT NULL,
	`trusted` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	`bringing` text DEFAULT 'none' NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_username_unique` ON `users` (`username`);
--> statement-breakpoint
DROP TABLE `attempts`;
--> statement-breakpoint
CREATE TABLE `attempts` (
	`key` text PRIMARY KEY NOT NULL,
	`count` integer NOT NULL,
	`next_at` integer NOT NULL,
	`until` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `attempts_until` ON `attempts` (`until`);
--> statement-breakpoint
DROP TABLE `links`;
--> statement-breakpoint
CREATE TABLE `links` (
	`token_hash` text PRIMARY KEY NOT NULL,
	`id` text NOT NULL,
	`kind` text NOT NULL,
	`user_id` integer,
	`created_by` integer NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`used_at` integer,
	`used_by` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`used_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "links_whom" CHECK(("links"."kind" = 'signin') = ("links"."user_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `links_id_unique` ON `links` (`id`);
--> statement-breakpoint
CREATE INDEX `links_user` ON `links` (`user_id`);
--> statement-breakpoint
CREATE INDEX `links_expires` ON `links` (`expires_at`);
--> statement-breakpoint
CREATE INDEX `links_by` ON `links` (`created_by`);
--> statement-breakpoint
CREATE INDEX `links_used_by` ON `links` (`used_by`);
--> statement-breakpoint
ALTER TABLE `sessions` ADD `reset_until` integer DEFAULT 0 NOT NULL;
