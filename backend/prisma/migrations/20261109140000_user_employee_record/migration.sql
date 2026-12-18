ALTER TABLE `users` ADD COLUMN `employeeRecordId` INTEGER NULL;
CREATE UNIQUE INDEX `users_employeeRecordId_application_key` ON `users`(`employeeRecordId`, `application`);
ALTER TABLE `users` ADD CONSTRAINT `users_employeeRecordId_fkey` FOREIGN KEY (`employeeRecordId`) REFERENCES `employees`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
