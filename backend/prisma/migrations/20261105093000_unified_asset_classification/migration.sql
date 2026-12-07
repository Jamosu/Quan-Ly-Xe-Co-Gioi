ALTER TABLE `vehicle_types` ADD COLUMN `implementCategory` ENUM('DAN_CAY','DAN_BUA','DAN_XOI','DAN_RAI_PHAN','RO_MOOC','DAN_PHUN_THUOC') NULL;
ALTER TABLE `agricultural_implements` ADD COLUMN `vehicleTypeId` INTEGER NULL;
CREATE INDEX `agricultural_implements_vehicleTypeId_idx` ON `agricultural_implements`(`vehicleTypeId`);
ALTER TABLE `agricultural_implements` ADD CONSTRAINT `agricultural_implements_vehicleTypeId_fkey` FOREIGN KEY (`vehicleTypeId`) REFERENCES `vehicle_types`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
