-- AlterTable
ALTER TABLE `fleet_work_assignments` ADD COLUMN `batchId` INTEGER NULL,
    ADD COLUMN `continuationOfId` INTEGER NULL;

-- CreateTable
CREATE TABLE `fleet_work_batches` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `clientRequestId` VARCHAR(36) NOT NULL,
    `managementUnitId` INTEGER NOT NULL,
    `title` VARCHAR(191) NOT NULL,
    `planReference` VARCHAR(500) NULL,
    `jobId` VARCHAR(191) NOT NULL,
    `workLocation` VARCHAR(1000) NOT NULL,
    `targetQuantity` DOUBLE NOT NULL,
    `outputUnit` VARCHAR(50) NOT NULL,
    `startDate` DATE NOT NULL,
    `expectedEndDate` DATE NULL,
    `closedAt` DATETIME(3) NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `createdById` INTEGER NOT NULL,
    `updatedById` INTEGER NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `fleet_work_batches_clientRequestId_key`(`clientRequestId`),
    INDEX `fleet_work_batches_managementUnitId_closedAt_idx`(`managementUnitId`, `closedAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `fleet_work_schedules` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `assignmentId` INTEGER NOT NULL,
    `startAt` DATETIME(3) NOT NULL,
    `endAt` DATETIME(3) NOT NULL,
    `active` BOOLEAN NOT NULL DEFAULT true,
    `reportable` BOOLEAN NOT NULL DEFAULT true,
    `reason` TEXT NULL,
    `createdById` INTEGER NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `fleet_work_schedules_active_startAt_endAt_idx`(`active`, `startAt`, `endAt`),
    INDEX `fleet_work_schedules_assignmentId_reportable_startAt_endAt_idx`(`assignmentId`, `reportable`, `startAt`, `endAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `fleet_work_assignments_batchId_idx` ON `fleet_work_assignments`(`batchId`);

-- AddForeignKey
ALTER TABLE `fleet_work_batches` ADD CONSTRAINT `fleet_work_batches_managementUnitId_fkey` FOREIGN KEY (`managementUnitId`) REFERENCES `driver_management_units`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `fleet_work_batches` ADD CONSTRAINT `fleet_work_batches_jobId_fkey` FOREIGN KEY (`jobId`) REFERENCES `catalogs`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `fleet_work_batches` ADD CONSTRAINT `fleet_work_batches_createdById_fkey` FOREIGN KEY (`createdById`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `fleet_work_batches` ADD CONSTRAINT `fleet_work_batches_updatedById_fkey` FOREIGN KEY (`updatedById`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `fleet_work_schedules` ADD CONSTRAINT `fleet_work_schedules_assignmentId_fkey` FOREIGN KEY (`assignmentId`) REFERENCES `fleet_work_assignments`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `fleet_work_schedules` ADD CONSTRAINT `fleet_work_schedules_createdById_fkey` FOREIGN KEY (`createdById`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `fleet_work_assignments` ADD CONSTRAINT `fleet_work_assignments_batchId_fkey` FOREIGN KEY (`batchId`) REFERENCES `fleet_work_batches`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;


-- Preserve legacy calendars and report eligibility without relinking existing diaries to a new batch.
INSERT INTO `fleet_work_schedules` (`assignmentId`, `startAt`, `endAt`, `createdById`)
SELECT `id`, `startAt`, `endAt`, `createdById` FROM `fleet_work_assignments`;
ALTER TABLE `fleet_work_schedules` ADD CONSTRAINT `fleet_work_schedules_time` CHECK (`endAt` > `startAt`);
ALTER TABLE `fleet_work_batches` ADD CONSTRAINT `fleet_work_batches_quantity` CHECK (`targetQuantity` >= 0);
