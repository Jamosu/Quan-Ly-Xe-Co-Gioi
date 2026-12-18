-- CreateTable
CREATE TABLE `fleet_exception_explanations` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `inspectionId` INTEGER NULL,
    `alertEventId` INTEGER NULL,
    `managementUnitId` INTEGER NOT NULL,
    `complexCode` VARCHAR(60) NOT NULL,
    `vehicleId` INTEGER NULL,
    `implementId` INTEGER NULL,
    `assetCode` VARCHAR(191) NOT NULL,
    `assetName` VARCHAR(191) NOT NULL,
    `unitName` VARCHAR(191) NOT NULL,
    `title` VARCHAR(500) NOT NULL,
    `requestText` TEXT NOT NULL,
    `dueAt` DATETIME(3) NULL,
    `status` VARCHAR(20) NOT NULL DEFAULT 'WAITING',
    `sourceSnapshot` JSON NOT NULL,
    `draft` JSON NULL,
    `submissions` JSON NOT NULL,
    `events` JSON NOT NULL,
    `version` INTEGER NOT NULL DEFAULT 0,
    `createdById` INTEGER NOT NULL,
    `createdByName` VARCHAR(191) NOT NULL,
    `updatedByName` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `fleet_exception_explanations_inspectionId_key`(`inspectionId`),
    UNIQUE INDEX `fleet_exception_explanations_alertEventId_key`(`alertEventId`),
    INDEX `fleet_exception_explanations_complexCode_status_createdAt_idx`(`complexCode`, `status`, `createdAt`),
    INDEX `fleet_exception_explanations_managementUnitId_status_idx`(`managementUnitId`, `status`),
    INDEX `fleet_exception_explanations_vehicleId_idx`(`vehicleId`),
    INDEX `fleet_exception_explanations_implementId_idx`(`implementId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `_ExplanationDocuments` (
    `A` INTEGER NOT NULL,
    `B` INTEGER NOT NULL,

    UNIQUE INDEX `_ExplanationDocuments_AB_unique`(`A`, `B`),
    INDEX `_ExplanationDocuments_B_index`(`B`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `fleet_exception_explanations` ADD CONSTRAINT `fleet_exception_explanations_inspectionId_fkey` FOREIGN KEY (`inspectionId`) REFERENCES `fleet_field_inspections`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE `fleet_exception_explanations`
  ADD CONSTRAINT `uc21_one_source` CHECK ((`inspectionId` IS NOT NULL) + (`alertEventId` IS NOT NULL) = 1),
  ADD CONSTRAINT `uc21_one_asset` CHECK ((`vehicleId` IS NOT NULL) + (`implementId` IS NOT NULL) = 1),
  ADD CONSTRAINT `uc21_status` CHECK (`status` IN ('WAITING','SUBMITTED','SUPPLEMENT','CLOSED'));

-- AddForeignKey
ALTER TABLE `fleet_exception_explanations` ADD CONSTRAINT `fleet_exception_explanations_alertEventId_fkey` FOREIGN KEY (`alertEventId`) REFERENCES `alert_events`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `fleet_exception_explanations` ADD CONSTRAINT `fleet_exception_explanations_managementUnitId_fkey` FOREIGN KEY (`managementUnitId`) REFERENCES `driver_management_units`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `fleet_exception_explanations` ADD CONSTRAINT `fleet_exception_explanations_vehicleId_fkey` FOREIGN KEY (`vehicleId`) REFERENCES `vehicles`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `fleet_exception_explanations` ADD CONSTRAINT `fleet_exception_explanations_implementId_fkey` FOREIGN KEY (`implementId`) REFERENCES `agricultural_implements`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `_ExplanationDocuments` ADD CONSTRAINT `_ExplanationDocuments_A_fkey` FOREIGN KEY (`A`) REFERENCES `fleet_documents`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `_ExplanationDocuments` ADD CONSTRAINT `_ExplanationDocuments_B_fkey` FOREIGN KEY (`B`) REFERENCES `fleet_exception_explanations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
