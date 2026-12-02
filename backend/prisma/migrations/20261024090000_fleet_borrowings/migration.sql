-- AlterTable
ALTER TABLE `operational_audit_logs` MODIFY `entityType` ENUM('FLEET_BORROWING', 'WORKSHOP_REQUEST', 'HTTP_REQUEST', 'FLEET_TRANSFER', 'VEHICLE', 'IMPLEMENT', 'VEHICLE_DRIVER_ASSIGNMENT', 'MANAGEMENT_UNIT_MANAGER_ASSIGNMENT', 'DRIVER_UNAVAILABILITY', 'VEHICLE_UNAVAILABILITY', 'MAINTENANCE', 'REPAIR', 'WORK_ORDER', 'PRODUCTION_PLAN', 'PRODUCTION_ORDER', 'DISPATCH_ORDER', 'TRANSPORT_ORDER', 'OPERATION_CONFIRMATION') NOT NULL;

-- CreateTable
CREATE TABLE `fleet_borrowings` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `code` VARCHAR(191) NOT NULL,
    `vehicleId` INTEGER NULL,
    `implementId` INTEGER NULL,
    `assetCode` VARCHAR(191) NOT NULL,
    `assetName` VARCHAR(191) NOT NULL,
    `assetSnapshot` JSON NOT NULL,
    `fromUnitId` INTEGER NOT NULL,
    `toUnitId` INTEGER NOT NULL,
    `fromUnitName` VARCHAR(191) NOT NULL,
    `toUnitName` VARCHAR(191) NOT NULL,
    `complexCode` VARCHAR(191) NOT NULL,
    `startAt` DATETIME(3) NOT NULL,
    `endAt` DATETIME(3) NOT NULL,
    `purpose` TEXT NOT NULL,
    `stage` VARCHAR(191) NOT NULL DEFAULT 'PENDING_LENDER',
    `version` INTEGER NOT NULL DEFAULT 1,
    `createdById` INTEGER NOT NULL,
    `approvedAt` DATETIME(3) NULL,
    `receivedAt` DATETIME(3) NULL,
    `returnedAt` DATETIME(3) NULL,
    `completedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `fleet_borrowings_code_key`(`code`),
    INDEX `fleet_borrowings_vehicleId_stage_startAt_endAt_idx`(`vehicleId`, `stage`, `startAt`, `endAt`),
    INDEX `fleet_borrowings_implementId_stage_startAt_endAt_idx`(`implementId`, `stage`, `startAt`, `endAt`),
    INDEX `fleet_borrowings_fromUnitId_stage_idx`(`fromUnitId`, `stage`),
    INDEX `fleet_borrowings_toUnitId_stage_idx`(`toUnitId`, `stage`),
    INDEX `fleet_borrowings_complexCode_createdAt_idx`(`complexCode`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `fleet_borrowing_events` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `borrowingId` INTEGER NOT NULL,
    `action` VARCHAR(191) NOT NULL,
    `fromStage` VARCHAR(191) NULL,
    `toStage` VARCHAR(191) NOT NULL,
    `actorId` INTEGER NOT NULL,
    `actorSnapshot` JSON NOT NULL,
    `note` TEXT NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `fleet_borrowing_events_borrowingId_id_idx`(`borrowingId`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `fleet_borrowings` ADD CONSTRAINT `fleet_borrowings_vehicleId_fkey` FOREIGN KEY (`vehicleId`) REFERENCES `vehicles`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `fleet_borrowings` ADD CONSTRAINT `fleet_borrowings_implementId_fkey` FOREIGN KEY (`implementId`) REFERENCES `agricultural_implements`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `fleet_borrowings` ADD CONSTRAINT `fleet_borrowings_fromUnitId_fkey` FOREIGN KEY (`fromUnitId`) REFERENCES `driver_management_units`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `fleet_borrowings` ADD CONSTRAINT `fleet_borrowings_toUnitId_fkey` FOREIGN KEY (`toUnitId`) REFERENCES `driver_management_units`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `fleet_borrowings` ADD CONSTRAINT `fleet_borrowings_createdById_fkey` FOREIGN KEY (`createdById`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `fleet_borrowing_events` ADD CONSTRAINT `fleet_borrowing_events_borrowingId_fkey` FOREIGN KEY (`borrowingId`) REFERENCES `fleet_borrowings`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `fleet_borrowing_events` ADD CONSTRAINT `fleet_borrowing_events_actorId_fkey` FOREIGN KEY (`actorId`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
