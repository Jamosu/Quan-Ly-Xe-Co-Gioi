-- AlterTable
ALTER TABLE `users` ADD COLUMN `application` ENUM('FLEET', 'UNIT_DISPATCH') NOT NULL DEFAULT 'FLEET';

-- AlterTable
ALTER TABLE `operational_work_orders` ADD COLUMN `catalogJobId` VARCHAR(191) NULL,
    ADD COLUMN `jobGroupId` VARCHAR(191) NULL,
    ADD COLUMN `jobGroupName` VARCHAR(191) NULL,
    MODIFY `category` ENUM('AGRICULTURE', 'CONSTRUCTION', 'TRANSPORT', 'RESCUE', 'UNIT_DISPATCH') NOT NULL;

-- AlterTable
ALTER TABLE `catalogs` MODIFY `type` ENUM('COMPLEX', 'REGION', 'DEPARTMENT', 'ENTERPRISE', 'FARM', 'TEAM', 'PLOT', 'LAND_PARCEL', 'VEHICLE_CATEGORY', 'JOB_TYPE', 'POSITION', 'JOB_ITEM', 'ORDER_TYPE', 'ROUTE', 'CONSTRUCTION_SITE', 'SPARE_PART', 'TECHNICAL_QUOTA', 'CG_MANAGER', 'VEHICLE_ORIGIN', 'PURCHASE_CONDITION', 'SUPPLIER', 'COMPANY_OWNER', 'VEHICLE_GROUP', 'ASSET_STATUS', 'INSPECTION_TYPE', 'CONTRACT_STATUS', 'ASSET_CLASSIFICATION', 'ASSET_CLASSIFICATION_NEW', 'ASSET_WORK', 'ASSET_OWNERSHIP', 'METER_STATUS', 'FUEL_TYPE', 'DISPATCH_JOB_GROUP', 'DISPATCH_JOB_ITEM') NOT NULL;

-- CreateTable
CREATE TABLE `dispatch_catalog_suggestions` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `workOrderId` INTEGER NOT NULL,
    `submittedById` INTEGER NOT NULL,
    `jobGroupId` VARCHAR(191) NOT NULL,
    `jobName` VARCHAR(191) NOT NULL,
    `targetUnit` VARCHAR(191) NULL,
    `resolvedCatalogItemId` VARCHAR(191) NULL,
    `resolvedById` INTEGER NULL,
    `resolvedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `dispatch_catalog_suggestions_resolvedAt_createdAt_idx`(`resolvedAt`, `createdAt`),
    UNIQUE INDEX `dispatch_catalog_suggestions_workOrderId_submittedById_key`(`workOrderId`, `submittedById`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `operational_work_orders_jobGroupId_managementUnitId_plannedS_idx` ON `operational_work_orders`(`jobGroupId`, `managementUnitId`, `plannedStartAt`);

-- AddForeignKey
ALTER TABLE `operational_work_orders` ADD CONSTRAINT `operational_work_orders_jobGroupId_fkey` FOREIGN KEY (`jobGroupId`) REFERENCES `catalogs`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `operational_work_orders` ADD CONSTRAINT `operational_work_orders_catalogJobId_fkey` FOREIGN KEY (`catalogJobId`) REFERENCES `catalogs`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `dispatch_catalog_suggestions` ADD CONSTRAINT `dispatch_catalog_suggestions_workOrderId_fkey` FOREIGN KEY (`workOrderId`) REFERENCES `operational_work_orders`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `dispatch_catalog_suggestions` ADD CONSTRAINT `dispatch_catalog_suggestions_submittedById_fkey` FOREIGN KEY (`submittedById`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `dispatch_catalog_suggestions` ADD CONSTRAINT `dispatch_catalog_suggestions_resolvedById_fkey` FOREIGN KEY (`resolvedById`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `dispatch_catalog_suggestions` ADD CONSTRAINT `dispatch_catalog_suggestions_resolvedCatalogItemId_fkey` FOREIGN KEY (`resolvedCatalogItemId`) REFERENCES `catalogs`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

