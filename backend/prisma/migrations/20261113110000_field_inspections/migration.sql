-- CreateTable
CREATE TABLE `fleet_field_inspections` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `vehicleId` INTEGER NULL,
    `implementId` INTEGER NULL,
    `managementUnitId` INTEGER NOT NULL,
    `complexCode` VARCHAR(60) NOT NULL,
    `assetCode` VARCHAR(191) NOT NULL,
    `assetName` VARCHAR(191) NOT NULL,
    `unitName` VARCHAR(191) NOT NULL,
    `inspectedAt` DATETIME(3) NOT NULL,
    `classification` VARCHAR(30) NOT NULL,
    `conclusion` VARCHAR(30) NOT NULL,
    `status` VARCHAR(20) NOT NULL DEFAULT 'OPEN',
    `dueAt` DATETIME(3) NULL,
    `detailsJson` JSON NOT NULL,
    `events` JSON NOT NULL,
    `version` INTEGER NOT NULL DEFAULT 0,
    `createdById` INTEGER NOT NULL,
    `createdByName` VARCHAR(191) NOT NULL,
    `updatedByName` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `fleet_field_inspections_complexCode_inspectedAt_idx`(`complexCode`, `inspectedAt`),
    INDEX `fleet_field_inspections_managementUnitId_status_idx`(`managementUnitId`, `status`),
    INDEX `fleet_field_inspections_vehicleId_idx`(`vehicleId`),
    INDEX `fleet_field_inspections_implementId_idx`(`implementId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `_FieldInspectionDocuments` (
    `A` INTEGER NOT NULL,
    `B` INTEGER NOT NULL,

    UNIQUE INDEX `_FieldInspectionDocuments_AB_unique`(`A`, `B`),
    INDEX `_FieldInspectionDocuments_B_index`(`B`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `fleet_field_inspections` ADD CONSTRAINT `fleet_field_inspections_vehicleId_fkey` FOREIGN KEY (`vehicleId`) REFERENCES `vehicles`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `fleet_field_inspections` ADD CONSTRAINT `fleet_field_inspections_implementId_fkey` FOREIGN KEY (`implementId`) REFERENCES `agricultural_implements`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `fleet_field_inspections` ADD CONSTRAINT `fleet_field_inspections_managementUnitId_fkey` FOREIGN KEY (`managementUnitId`) REFERENCES `driver_management_units`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `_FieldInspectionDocuments` ADD CONSTRAINT `_FieldInspectionDocuments_A_fkey` FOREIGN KEY (`A`) REFERENCES `fleet_documents`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `_FieldInspectionDocuments` ADD CONSTRAINT `_FieldInspectionDocuments_B_fkey` FOREIGN KEY (`B`) REFERENCES `fleet_field_inspections`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

