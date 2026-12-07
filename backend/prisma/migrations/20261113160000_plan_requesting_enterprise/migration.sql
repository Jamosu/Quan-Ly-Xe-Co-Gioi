-- Keep legacy requestingUnitId and all historical rows. New plans use the enterprise catalog.
ALTER TABLE `users` ADD COLUMN `enterpriseId` VARCHAR(191) NULL;
CREATE INDEX `users_enterpriseId_idx` ON `users` (`enterpriseId`);
ALTER TABLE `users` ADD CONSTRAINT `users_enterpriseId_fkey` FOREIGN KEY (`enterpriseId`) REFERENCES `catalogs` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE `fleet_work_plans` MODIFY `requestingUnitId` INTEGER NULL, ADD COLUMN `requestingEnterpriseId` VARCHAR(191) NULL;
CREATE INDEX `fleet_work_plans_requestingEnterpriseId_createdAt_idx` ON `fleet_work_plans` (`requestingEnterpriseId`, `createdAt`);
ALTER TABLE `fleet_work_plans` ADD CONSTRAINT `fleet_work_plans_requestingEnterpriseId_fkey` FOREIGN KEY (`requestingEnterpriseId`) REFERENCES `catalogs` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
