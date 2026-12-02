DROP INDEX `maintenance_standards_vehicleTypeId_version_key` ON `maintenance_standards`;
ALTER TABLE `maintenance_standards` ADD COLUMN `seriesCode` VARCHAR(191) NULL,
    MODIFY `vehicleTypeId` INTEGER NULL;
UPDATE `maintenance_standards` SET `seriesCode` = `code`;
ALTER TABLE `maintenance_standards` MODIFY `seriesCode` VARCHAR(191) NOT NULL;
CREATE UNIQUE INDEX `maintenance_standards_seriesCode_version_key` ON `maintenance_standards`(`seriesCode`, `version`);

ALTER TABLE `vehicles` ADD COLUMN `maintenanceHourStandardId` INTEGER NULL,
    ADD COLUMN `maintenanceKmStandardId` INTEGER NULL;
ALTER TABLE `vehicles` ADD CONSTRAINT `vehicles_maintenanceHourStandardId_fkey`
    FOREIGN KEY (`maintenanceHourStandardId`) REFERENCES `maintenance_standards`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `vehicles` ADD CONSTRAINT `vehicles_maintenanceKmStandardId_fkey`
    FOREIGN KEY (`maintenanceKmStandardId`) REFERENCES `maintenance_standards`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
