ALTER TABLE `driver_management_units` ADD COLUMN `teamLeaderUserId` INTEGER NULL;
CREATE INDEX `driver_management_units_teamLeaderUserId_idx` ON `driver_management_units`(`teamLeaderUserId`);
ALTER TABLE `driver_management_units` ADD CONSTRAINT `driver_management_units_teamLeaderUserId_fkey` FOREIGN KEY (`teamLeaderUserId`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
