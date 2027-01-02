ALTER TABLE `users` MODIFY COLUMN `role` enum('admin','staff','viewer') NOT NULL DEFAULT 'staff';--> statement-breakpoint
ALTER TABLE `farmers` ADD `landlord_phone` varchar(100);