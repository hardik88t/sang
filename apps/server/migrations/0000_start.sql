CREATE TABLE `attempts` (
	`key` text PRIMARY KEY NOT NULL,
	`count` integer NOT NULL,
	`until` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `links` (
	`token_hash` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`user_id` integer,
	`created_by` integer NOT NULL,
	`film` text,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `links_user` ON `links` (`user_id`);--> statement-breakpoint
CREATE INDEX `links_expires` ON `links` (`expires_at`);--> statement-breakpoint
CREATE INDEX `links_by` ON `links` (`created_by`);--> statement-breakpoint
CREATE TABLE `sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`token_hash` text NOT NULL,
	`user_id` integer NOT NULL,
	`device` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL,
	`seen_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sessions_token_hash_unique` ON `sessions` (`token_hash`);--> statement-breakpoint
CREATE INDEX `sessions_user` ON `sessions` (`user_id`);--> statement-breakpoint
CREATE INDEX `sessions_expires` ON `sessions` (`expires_at`);--> statement-breakpoint
CREATE TABLE `settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` integer PRIMARY KEY NOT NULL,
	`username` text NOT NULL,
	`pass_hash` text NOT NULL,
	`role` text DEFAULT 'user' NOT NULL,
	`trusted` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_username_unique` ON `users` (`username`);--> statement-breakpoint
CREATE TABLE `audio_tracks` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` integer NOT NULL,
	`video_id` text NOT NULL,
	`label` text NOT NULL,
	`object_key` text NOT NULL,
	`content_type` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`video_id`) REFERENCES `videos`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`object_key`) REFERENCES `objects`(`key`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `audio_tracks_video` ON `audio_tracks` (`video_id`,`owner_id`);--> statement-breakpoint
CREATE INDEX `audio_tracks_owner` ON `audio_tracks` (`owner_id`);--> statement-breakpoint
CREATE INDEX `audio_tracks_object` ON `audio_tracks` (`object_key`);--> statement-breakpoint
CREATE TABLE `objects` (
	`key` text PRIMARY KEY NOT NULL,
	`what` text NOT NULL,
	`size` integer NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `objects_what` ON `objects` (`what`);--> statement-breakpoint
CREATE TABLE `item_openers` (
	`item_id` text NOT NULL,
	`user_id` integer NOT NULL,
	`opened_at` integer NOT NULL,
	PRIMARY KEY(`user_id`, `item_id`),
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `item_openers_item` ON `item_openers` (`item_id`);--> statement-breakpoint
CREATE TABLE `items` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` integer NOT NULL,
	`video_id` text NOT NULL,
	`title` text,
	`visibility` text DEFAULT 'private' NOT NULL,
	`share_key` text NOT NULL,
	`added_at` integer NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`video_id`) REFERENCES `videos`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `items_share_key_unique` ON `items` (`share_key`);--> statement-breakpoint
CREATE UNIQUE INDEX `items_once` ON `items` (`owner_id`,`video_id`);--> statement-breakpoint
CREATE INDEX `items_recent` ON `items` (`owner_id`,`added_at`);--> statement-breakpoint
CREATE INDEX `items_video` ON `items` (`video_id`);--> statement-breakpoint
CREATE INDEX `items_public` ON `items` (`added_at`) WHERE "items"."visibility" = 'public';--> statement-breakpoint
CREATE TABLE `playlist_hidden` (
	`playlist_id` text NOT NULL,
	`video_id` text NOT NULL,
	PRIMARY KEY(`playlist_id`, `video_id`),
	FOREIGN KEY (`playlist_id`) REFERENCES `playlists`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`video_id`) REFERENCES `videos`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `playlist_hidden_video` ON `playlist_hidden` (`video_id`);--> statement-breakpoint
CREATE TABLE `playlist_openers` (
	`playlist_id` text NOT NULL,
	`user_id` integer NOT NULL,
	`opened_at` integer NOT NULL,
	PRIMARY KEY(`user_id`, `playlist_id`),
	FOREIGN KEY (`playlist_id`) REFERENCES `playlists`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `playlist_openers_playlist` ON `playlist_openers` (`playlist_id`);--> statement-breakpoint
CREATE TABLE `playlist_videos` (
	`playlist_id` text NOT NULL,
	`video_id` text NOT NULL,
	`position` real NOT NULL,
	`added_at` integer NOT NULL,
	PRIMARY KEY(`playlist_id`, `video_id`),
	FOREIGN KEY (`playlist_id`) REFERENCES `playlists`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`video_id`) REFERENCES `videos`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `playlist_videos_order` ON `playlist_videos` (`playlist_id`,`position`);--> statement-breakpoint
CREATE INDEX `playlist_videos_video` ON `playlist_videos` (`video_id`);--> statement-breakpoint
CREATE TABLE `playlists` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` integer NOT NULL,
	`name` text NOT NULL,
	`source_id` text,
	`visibility` text DEFAULT 'private' NOT NULL,
	`share_key` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_id`) REFERENCES `sources`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `playlists_share_key_unique` ON `playlists` (`share_key`);--> statement-breakpoint
CREATE INDEX `playlists_owner` ON `playlists` (`owner_id`,`created_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `playlists_source` ON `playlists` (`owner_id`,`source_id`) WHERE "playlists"."source_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX `playlists_of_source` ON `playlists` (`source_id`);--> statement-breakpoint
CREATE INDEX `playlists_public` ON `playlists` (`created_at`) WHERE "playlists"."visibility" = 'public';--> statement-breakpoint
CREATE TABLE `progress` (
	`user_id` integer NOT NULL,
	`video_id` text NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`duration` integer,
	`watched` integer DEFAULT false NOT NULL,
	`played_at` integer,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`user_id`, `video_id`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`video_id`) REFERENCES `videos`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `progress_recent` ON `progress` (`user_id`,`played_at`);--> statement-breakpoint
CREATE INDEX `progress_video` ON `progress` (`video_id`);--> statement-breakpoint
CREATE TABLE `source_videos` (
	`source_id` text NOT NULL,
	`video_id` text NOT NULL,
	`position` integer NOT NULL,
	`path` text NOT NULL,
	`entry` text,
	PRIMARY KEY(`source_id`, `video_id`),
	FOREIGN KEY (`source_id`) REFERENCES `sources`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`video_id`) REFERENCES `videos`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `source_videos_order` ON `source_videos` (`source_id`,`position`);--> statement-breakpoint
CREATE INDEX `source_videos_video` ON `source_videos` (`video_id`);--> statement-breakpoint
CREATE TABLE `sources` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`ref` text NOT NULL,
	`name` text NOT NULL,
	`size` integer DEFAULT 0 NOT NULL,
	`partial` text,
	`listed_at` integer NOT NULL,
	`checked_at` integer NOT NULL,
	`problem` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sources_ref` ON `sources` (`kind`,`ref`);--> statement-breakpoint
CREATE TABLE `videos` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`ref` text NOT NULL,
	`title` text NOT NULL,
	`info` text DEFAULT '{}' NOT NULL,
	`fails` integer DEFAULT 0 NOT NULL,
	`failed_at` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `videos_ref` ON `videos` (`kind`,`ref`);--> statement-breakpoint
CREATE TABLE `room_members` (
	`room_id` text NOT NULL,
	`user_id` integer NOT NULL,
	`is` text NOT NULL,
	`opened_at` integer,
	`changed_at` integer NOT NULL,
	PRIMARY KEY(`user_id`, `room_id`),
	FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `room_members_room` ON `room_members` (`room_id`,`is`);--> statement-breakpoint
CREATE TABLE `room_playlists` (
	`room_id` text NOT NULL,
	`playlist_id` text NOT NULL,
	`position` integer NOT NULL,
	PRIMARY KEY(`room_id`, `playlist_id`),
	FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`playlist_id`) REFERENCES `playlists`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `room_playlists_playlist` ON `room_playlists` (`playlist_id`);--> statement-breakpoint
CREATE TABLE `rooms` (
	`id` text PRIMARY KEY NOT NULL,
	`link` text NOT NULL,
	`owner_id` integer NOT NULL,
	`name` text NOT NULL,
	`visibility` text DEFAULT 'unlisted' NOT NULL,
	`kept` integer DEFAULT true NOT NULL,
	`chosen` integer DEFAULT false NOT NULL,
	`max_people` integer,
	`rules` text DEFAULT '{}' NOT NULL,
	`now` text DEFAULT '{"people":[],"film":null}' NOT NULL,
	`created_at` integer NOT NULL,
	`used_at` integer NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "rooms_max" CHECK("rooms"."max_people" IS NULL OR "rooms"."max_people" >= 2)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `rooms_link_unique` ON `rooms` (`link`);--> statement-breakpoint
CREATE INDEX `rooms_owner` ON `rooms` (`owner_id`);--> statement-breakpoint
CREATE INDEX `rooms_public` ON `rooms` (`used_at`) WHERE "rooms"."visibility" = 'public';