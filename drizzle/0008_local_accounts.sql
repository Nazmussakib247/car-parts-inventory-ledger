ALTER TABLE `purchases` MODIFY COLUMN `status` enum('received','partial','paid','returned','cancelled') NOT NULL DEFAULT 'received';--> statement-breakpoint
ALTER TABLE `users` MODIFY COLUMN `role` enum('owner','manager','sales','storekeeper','accountant','admin','user','viewer') NOT NULL DEFAULT 'sales';--> statement-breakpoint
ALTER TABLE `users` ADD `passwordHash` varchar(255);--> statement-breakpoint
ALTER TABLE `users` ADD `active` boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `shop_settings` MODIFY COLUMN `copyrightFooter` varchar(180) NOT NULL DEFAULT 'Thank you for shopping with us.';--> statement-breakpoint
UPDATE `shop_settings` SET `copyrightFooter` = 'Thank you for shopping with us.' WHERE `copyrightFooter` = 'All rights Reserve by Nazmus Sakib';
