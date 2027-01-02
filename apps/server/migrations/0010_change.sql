CREATE TABLE `marks` (
	`user_id` integer NOT NULL,
	`video_id` text NOT NULL,
	`at` integer NOT NULL,
	PRIMARY KEY(`user_id`, `video_id`, `at`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`video_id`) REFERENCES `videos`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `marks_video` ON `marks` (`video_id`);--> statement-breakpoint
ALTER TABLE `users` ADD `emojis` text;