CREATE TABLE `sounds` (
	`id` text PRIMARY KEY NOT NULL,
	`item_id` text NOT NULL,
	`label` text NOT NULL,
	`type` text,
	`bytes` integer NOT NULL,
	`piece` integer NOT NULL,
	`ready` integer DEFAULT false NOT NULL,
	`heard_at` integer NOT NULL,
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `sounds_item` ON `sounds` (`item_id`);--> statement-breakpoint
DROP TABLE `audio_tracks`;--> statement-breakpoint
DROP TABLE `objects`;--> statement-breakpoint
CREATE TRIGGER `sounds_leave` AFTER DELETE ON `sounds` BEGIN
	INSERT INTO `leaving` (`name`, `bytes`, `at`) VALUES ('sounds/' || OLD.`id`, OLD.`bytes`, unixepoch() * 1000);
END;
