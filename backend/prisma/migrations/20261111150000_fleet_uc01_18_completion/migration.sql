-- AlterTable
ALTER TABLE `operational_audit_logs` MODIFY `entityType` ENUM('EMPLOYEE_RECORD', 'FLEET_BORROWING', 'WORKSHOP_REQUEST', 'HTTP_REQUEST', 'FLEET_TRANSFER', 'VEHICLE', 'IMPLEMENT', 'VEHICLE_DRIVER_ASSIGNMENT', 'MANAGEMENT_UNIT_MANAGER_ASSIGNMENT', 'DRIVER_UNAVAILABILITY', 'VEHICLE_UNAVAILABILITY', 'MAINTENANCE', 'REPAIR', 'WORK_ORDER', 'PRODUCTION_PLAN', 'PRODUCTION_ORDER', 'DISPATCH_ORDER', 'TRANSPORT_ORDER', 'OPERATION_CONFIRMATION') NOT NULL;

-- AlterTable
ALTER TABLE `fleet_work_batches` ADD COLUMN `acceptanceJson` JSON NULL,
    ADD COLUMN `planId` INTEGER NULL,
    ADD COLUMN `planItemKey` VARCHAR(36) NULL;

-- AlterTable
ALTER TABLE `fleet_daily_reports` ADD COLUMN `meterChangeId` INTEGER NULL;

-- CreateTable
CREATE TABLE `fleet_technical_standards` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `clientRequestId` VARCHAR(36) NOT NULL,
    `complexCode` VARCHAR(50) NOT NULL,
    `vehicleTypeId` INTEGER NOT NULL,
    `jobId` VARCHAR(191) NOT NULL,
    `outputUnit` VARCHAR(50) NOT NULL,
    `fuelBasis` VARCHAR(20) NOT NULL,
    `fuelRate` DOUBLE NOT NULL,
    `productivityRate` DOUBLE NOT NULL,
    `effectiveFrom` DATE NOT NULL,
    `documentNumber` VARCHAR(191) NOT NULL,
    `documentDate` DATE NOT NULL,
    `documentSigner` VARCHAR(191) NOT NULL,
    `documentPath` VARCHAR(500) NULL,
    `documentName` VARCHAR(255) NULL,
    `status` ENUM('DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED') NOT NULL DEFAULT 'DRAFT',
    `version` INTEGER NOT NULL DEFAULT 1,
    `createdById` INTEGER NOT NULL,
    `approvedById` INTEGER NULL,
    `approvedAt` DATETIME(3) NULL,
    `reviewReason` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `fleet_technical_standards_clientRequestId_key`(`clientRequestId`),
    INDEX `fleet_standard_selection_idx`(`complexCode`, `vehicleTypeId`, `jobId`, `status`, `effectiveFrom`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `fleet_report_windows` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `managementUnitId` INTEGER NOT NULL,
    `assetKey` VARCHAR(50) NOT NULL,
    `reportDate` DATE NOT NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `reason` TEXT NOT NULL,
    `createdById` INTEGER NOT NULL,
    `revokedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `fleet_report_window_lookup_idx`(`managementUnitId`, `assetKey`, `reportDate`, `expiresAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `fleet_meter_changes` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `clientRequestId` VARCHAR(36) NOT NULL,
    `managementUnitId` INTEGER NOT NULL,
    `vehicleId` INTEGER NULL,
    `implementId` INTEGER NULL,
    `meterType` VARCHAR(10) NOT NULL,
    `oldReading` DOUBLE NOT NULL,
    `newReading` DOUBLE NOT NULL,
    `effectiveAt` DATETIME(3) NOT NULL,
    `reason` TEXT NOT NULL,
    `documentPath` VARCHAR(500) NULL,
    `documentName` VARCHAR(255) NULL,
    `createdById` INTEGER NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `fleet_meter_changes_clientRequestId_key`(`clientRequestId`),
    INDEX `fleet_meter_changes_vehicleId_meterType_effectiveAt_idx`(`vehicleId`, `meterType`, `effectiveAt`),
    INDEX `fleet_meter_changes_implementId_meterType_effectiveAt_idx`(`implementId`, `meterType`, `effectiveAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `fleet_vehicle_day_reports` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `clientRequestId` VARCHAR(36) NOT NULL,
    `managementUnitId` INTEGER NOT NULL,
    `assetKey` VARCHAR(50) NOT NULL,
    `vehicleId` INTEGER NULL,
    `implementId` INTEGER NULL,
    `reportDate` DATE NOT NULL,
    `activity` VARCHAR(30) NOT NULL,
    `reason` TEXT NOT NULL,
    `status` ENUM('NOT_OPEN', 'DRAFT', 'SUBMITTED_ON_TIME', 'LATE', 'MISSING', 'SUBMITTED_BY_MANAGER', 'REVISION_REQUESTED', 'ACCEPTED') NOT NULL DEFAULT 'DRAFT',
    `version` INTEGER NOT NULL DEFAULT 1,
    `snapshotJson` JSON NOT NULL,
    `createdById` INTEGER NOT NULL,
    `confirmedById` INTEGER NULL,
    `confirmedAt` DATETIME(3) NULL,
    `submittedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `fleet_vehicle_day_reports_clientRequestId_key`(`clientRequestId`),
    INDEX `fleet_vehicle_day_reports_managementUnitId_reportDate_status_idx`(`managementUnitId`, `reportDate`, `status`),
    UNIQUE INDEX `fleet_vehicle_day_reports_assetKey_reportDate_key`(`assetKey`, `reportDate`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `fleet_work_plans` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `clientRequestId` VARCHAR(36) NOT NULL,
    `managementUnitId` INTEGER NOT NULL,
    `requestingUnitId` INTEGER NOT NULL,
    `title` VARCHAR(191) NOT NULL,
    `sourceFilePath` VARCHAR(500) NULL,
    `sourceFileName` VARCHAR(255) NULL,
    `extractedText` LONGTEXT NULL,
    `itemsJson` JSON NOT NULL,
    `extractionStatus` VARCHAR(30) NOT NULL,
    `reviewNotes` TEXT NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `createdById` INTEGER NOT NULL,
    `reviewedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `fleet_work_plans_clientRequestId_key`(`clientRequestId`),
    INDEX `fleet_work_plans_managementUnitId_createdAt_idx`(`managementUnitId`, `createdAt`),
    INDEX `fleet_work_plans_requestingUnitId_createdAt_idx`(`requestingUnitId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE UNIQUE INDEX `fleet_work_batches_planId_planItemKey_key` ON `fleet_work_batches`(`planId`, `planItemKey`);

-- AddForeignKey
ALTER TABLE `fleet_technical_standards` ADD CONSTRAINT `fleet_technical_standards_vehicleTypeId_fkey` FOREIGN KEY (`vehicleTypeId`) REFERENCES `vehicle_types`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `fleet_technical_standards` ADD CONSTRAINT `fleet_technical_standards_jobId_fkey` FOREIGN KEY (`jobId`) REFERENCES `catalogs`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `fleet_technical_standards` ADD CONSTRAINT `fleet_technical_standards_createdById_fkey` FOREIGN KEY (`createdById`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `fleet_technical_standards` ADD CONSTRAINT `fleet_technical_standards_approvedById_fkey` FOREIGN KEY (`approvedById`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `fleet_report_windows` ADD CONSTRAINT `fleet_report_windows_createdById_fkey` FOREIGN KEY (`createdById`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `fleet_report_windows` ADD CONSTRAINT `fleet_report_windows_managementUnitId_fkey` FOREIGN KEY (`managementUnitId`) REFERENCES `driver_management_units`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `fleet_meter_changes` ADD CONSTRAINT `fleet_meter_changes_vehicleId_fkey` FOREIGN KEY (`vehicleId`) REFERENCES `vehicles`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `fleet_meter_changes` ADD CONSTRAINT `fleet_meter_changes_implementId_fkey` FOREIGN KEY (`implementId`) REFERENCES `agricultural_implements`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `fleet_meter_changes` ADD CONSTRAINT `fleet_meter_changes_createdById_fkey` FOREIGN KEY (`createdById`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `fleet_meter_changes` ADD CONSTRAINT `fleet_meter_changes_managementUnitId_fkey` FOREIGN KEY (`managementUnitId`) REFERENCES `driver_management_units`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `fleet_vehicle_day_reports` ADD CONSTRAINT `fleet_vehicle_day_reports_managementUnitId_fkey` FOREIGN KEY (`managementUnitId`) REFERENCES `driver_management_units`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `fleet_vehicle_day_reports` ADD CONSTRAINT `fleet_vehicle_day_reports_vehicleId_fkey` FOREIGN KEY (`vehicleId`) REFERENCES `vehicles`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `fleet_vehicle_day_reports` ADD CONSTRAINT `fleet_vehicle_day_reports_implementId_fkey` FOREIGN KEY (`implementId`) REFERENCES `agricultural_implements`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `fleet_vehicle_day_reports` ADD CONSTRAINT `fleet_vehicle_day_reports_createdById_fkey` FOREIGN KEY (`createdById`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `fleet_vehicle_day_reports` ADD CONSTRAINT `fleet_vehicle_day_reports_confirmedById_fkey` FOREIGN KEY (`confirmedById`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `fleet_work_plans` ADD CONSTRAINT `fleet_work_plans_managementUnitId_fkey` FOREIGN KEY (`managementUnitId`) REFERENCES `driver_management_units`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `fleet_work_plans` ADD CONSTRAINT `fleet_work_plans_requestingUnitId_fkey` FOREIGN KEY (`requestingUnitId`) REFERENCES `driver_management_units`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `fleet_work_plans` ADD CONSTRAINT `fleet_work_plans_createdById_fkey` FOREIGN KEY (`createdById`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `fleet_work_batches` ADD CONSTRAINT `fleet_work_batches_planId_fkey` FOREIGN KEY (`planId`) REFERENCES `fleet_work_plans`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `fleet_daily_reports` ADD CONSTRAINT `fleet_daily_reports_meterChangeId_fkey` FOREIGN KEY (`meterChangeId`) REFERENCES `fleet_meter_changes`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
