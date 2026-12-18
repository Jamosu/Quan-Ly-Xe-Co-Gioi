-- AlterTable
ALTER TABLE `fleet_borrowings` ADD COLUMN `requestId` INTEGER NULL;

-- AlterTable
ALTER TABLE `fleet_transfers` ADD COLUMN `complexCode` VARCHAR(191) NULL,
    ADD COLUMN `effectiveTo` DATETIME(3) NULL,
    ADD COLUMN `requestId` INTEGER NULL,
    ADD COLUMN `workflow` JSON NULL,
    ADD COLUMN `workflowVersion` INTEGER NOT NULL DEFAULT 0,
    MODIFY `toUnitId` INTEGER NULL;

-- CreateTable
CREATE TABLE `fleet_vehicle_requests` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `managementUnitId` INTEGER NOT NULL,
    `createdById` INTEGER NOT NULL,
    `vehicleTypeId` INTEGER NOT NULL,
    `quantity` INTEGER NOT NULL,
    `startAt` DATETIME(3) NOT NULL,
    `endAt` DATETIME(3) NOT NULL,
    `purpose` TEXT NOT NULL,
    `reason` TEXT NOT NULL,
    `stage` VARCHAR(191) NOT NULL DEFAULT 'SUBMITTED',
    `plan` VARCHAR(191) NULL,
    `proposal` TEXT NULL,
    `decisionNote` TEXT NULL,
    `events` JSON NOT NULL,
    `fulfilledAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `fleet_vehicle_requests_managementUnitId_stage_idx`(`managementUnitId`, `stage`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `fleet_transfers` ADD CONSTRAINT `fleet_transfers_requestId_fkey` FOREIGN KEY (`requestId`) REFERENCES `fleet_vehicle_requests`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `fleet_borrowings` ADD CONSTRAINT `fleet_borrowings_requestId_fkey` FOREIGN KEY (`requestId`) REFERENCES `fleet_vehicle_requests`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `fleet_vehicle_requests` ADD CONSTRAINT `fleet_vehicle_requests_managementUnitId_fkey` FOREIGN KEY (`managementUnitId`) REFERENCES `driver_management_units`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `fleet_vehicle_requests` ADD CONSTRAINT `fleet_vehicle_requests_createdById_fkey` FOREIGN KEY (`createdById`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `fleet_vehicle_requests` ADD CONSTRAINT `fleet_vehicle_requests_vehicleTypeId_fkey` FOREIGN KEY (`vehicleTypeId`) REFERENCES `vehicle_types`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
