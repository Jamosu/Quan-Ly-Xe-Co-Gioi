ALTER TABLE `catalogs` ADD COLUMN `metadataJson` JSON NULL;
ALTER TABLE `vehicle_types` ADD COLUMN `createdUser` VARCHAR(191) NULL, ADD COLUMN `updatedUser` VARCHAR(191) NULL;
