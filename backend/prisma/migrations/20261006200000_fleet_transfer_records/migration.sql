-- AlterTable
ALTER TABLE `operational_audit_logs` MODIFY `entityType` ENUM('FLEET_TRANSFER', 'VEHICLE', 'VEHICLE_DRIVER_ASSIGNMENT', 'MANAGEMENT_UNIT_MANAGER_ASSIGNMENT', 'DRIVER_UNAVAILABILITY', 'VEHICLE_UNAVAILABILITY', 'MAINTENANCE', 'REPAIR', 'WORK_ORDER', 'PRODUCTION_PLAN', 'PRODUCTION_ORDER', 'DISPATCH_ORDER', 'TRANSPORT_ORDER', 'OPERATION_CONFIRMATION') NOT NULL;

-- CreateTable
CREATE TABLE `fleet_transfers` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `kind` VARCHAR(191) NOT NULL,
    `stage` VARCHAR(191) NOT NULL,
    `vehicleId` INTEGER NULL,
    `implementId` INTEGER NULL,
    `assetCode` VARCHAR(191) NOT NULL,
    `assetName` VARCHAR(191) NOT NULL,
    `fromUnitId` INTEGER NULL,
    `fromUnitCode` VARCHAR(191) NULL,
    `fromUnitName` VARCHAR(191) NULL,
    `toUnitId` INTEGER NOT NULL,
    `toUnitCode` VARCHAR(191) NOT NULL,
    `toUnitName` VARCHAR(191) NOT NULL,
    `requestedDate` DATETIME(3) NOT NULL,
    `reason` TEXT NOT NULL,
    `handoverPerson` VARCHAR(191) NULL,
    `receiverPerson` VARCHAR(191) NOT NULL,
    `destination` VARCHAR(191) NULL,
    `managerName` VARCHAR(191) NULL,
    `managerPhone` VARCHAR(191) NULL,
    `documentRef` TEXT NULL,
    `notes` TEXT NULL,
    `checkResult` TEXT NULL,
    `returnReason` TEXT NULL,
    `events` JSON NOT NULL,
    `sourceSnapshot` JSON NOT NULL,
    `createdById` INTEGER NOT NULL,
    `receivedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `fleet_transfers_vehicleId_stage_idx`(`vehicleId`, `stage`),
    INDEX `fleet_transfers_implementId_stage_idx`(`implementId`, `stage`),
    INDEX `fleet_transfers_toUnitId_stage_idx`(`toUnitId`, `stage`),
    INDEX `fleet_transfers_createdAt_idx`(`createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `fleet_transfers` ADD CONSTRAINT `fleet_transfers_vehicleId_fkey` FOREIGN KEY (`vehicleId`) REFERENCES `vehicles`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `fleet_transfers` ADD CONSTRAINT `fleet_transfers_implementId_fkey` FOREIGN KEY (`implementId`) REFERENCES `agricultural_implements`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `fleet_transfers` ADD CONSTRAINT `fleet_transfers_fromUnitId_fkey` FOREIGN KEY (`fromUnitId`) REFERENCES `driver_management_units`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `fleet_transfers` ADD CONSTRAINT `fleet_transfers_toUnitId_fkey` FOREIGN KEY (`toUnitId`) REFERENCES `driver_management_units`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `fleet_transfers` ADD CONSTRAINT `fleet_transfers_createdById_fkey` FOREIGN KEY (`createdById`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
