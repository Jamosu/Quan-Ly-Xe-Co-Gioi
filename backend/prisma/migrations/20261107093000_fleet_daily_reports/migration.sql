-- Add the daily workbook entry ledger; existing dispatch and fleet data are unchanged.
CREATE TABLE `fleet_daily_reports` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `clientRequestId` VARCHAR(36) NOT NULL,
    `reportDate` DATE NOT NULL,
    `managementUnitId` INTEGER NOT NULL,
    `vehicleId` INTEGER NULL,
    `implementId` INTEGER NULL,
    `jobId` VARCHAR(191) NOT NULL,
    `meterType` VARCHAR(8) NOT NULL,
    `status` ENUM('NOT_OPEN', 'DRAFT', 'SUBMITTED_ON_TIME', 'LATE', 'MISSING', 'SUBMITTED_BY_MANAGER', 'REVISION_REQUESTED', 'ACCEPTED') NOT NULL DEFAULT 'DRAFT',
    `valuesJson` JSON NOT NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `createdById` INTEGER NOT NULL,
    `updatedById` INTEGER NOT NULL,
    `confirmedById` INTEGER NULL,
    `submittedAt` DATETIME(3) NULL,
    `confirmedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `fleet_daily_reports_clientRequestId_key`(`clientRequestId`),
    INDEX `fleet_daily_reports_managementUnitId_reportDate_status_idx`(`managementUnitId`, `reportDate`, `status`),
    INDEX `fleet_daily_reports_vehicleId_reportDate_idx`(`vehicleId`, `reportDate`),
    INDEX `fleet_daily_reports_implementId_reportDate_idx`(`implementId`, `reportDate`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `fleet_daily_reports` ADD CONSTRAINT `fleet_daily_reports_managementUnitId_fkey` FOREIGN KEY (`managementUnitId`) REFERENCES `driver_management_units`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE `fleet_daily_reports` ADD CONSTRAINT `fleet_daily_reports_vehicleId_fkey` FOREIGN KEY (`vehicleId`) REFERENCES `vehicles`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE `fleet_daily_reports` ADD CONSTRAINT `fleet_daily_reports_implementId_fkey` FOREIGN KEY (`implementId`) REFERENCES `agricultural_implements`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE `fleet_daily_reports` ADD CONSTRAINT `fleet_daily_reports_jobId_fkey` FOREIGN KEY (`jobId`) REFERENCES `catalogs`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE `fleet_daily_reports` ADD CONSTRAINT `fleet_daily_reports_createdById_fkey` FOREIGN KEY (`createdById`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE `fleet_daily_reports` ADD CONSTRAINT `fleet_daily_reports_updatedById_fkey` FOREIGN KEY (`updatedById`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE `fleet_daily_reports` ADD CONSTRAINT `fleet_daily_reports_confirmedById_fkey` FOREIGN KEY (`confirmedById`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `fleet_daily_reports` ADD CONSTRAINT `fleet_daily_reports_one_asset_check` CHECK ((`vehicleId` IS NOT NULL) + (`implementId` IS NOT NULL) = 1);
