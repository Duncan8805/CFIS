ALTER TABLE `periods` ADD `closed_at` timestamp;--> statement-breakpoint
ALTER TABLE `users` ADD `failed_logins` int DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `users` ADD `locked_until` timestamp;