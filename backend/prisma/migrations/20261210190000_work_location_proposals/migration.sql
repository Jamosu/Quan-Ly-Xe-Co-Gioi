ALTER TABLE `fleet_work_batches` ADD COLUMN `workLocationId` VARCHAR(191) NULL;
ALTER TABLE `fleet_work_assignments` ADD COLUMN `workLocationId` VARCHAR(191) NULL;
CREATE TABLE `work_location_proposals` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `managementUnitId` INTEGER NOT NULL,
  `name` VARCHAR(191) NOT NULL,
  `normalizedKey` VARCHAR(64) NOT NULL,
  `status` VARCHAR(16) NOT NULL DEFAULT 'PENDING',
  `detailsJson` JSON NOT NULL,
  `historyJson` JSON NOT NULL,
  `createdById` INTEGER NOT NULL,
  `reviewedById` INTEGER NULL,
  `reviewedAt` DATETIME(3) NULL,
  `reason` TEXT NULL,
  `approvedLocationId` INTEGER NULL,
  `version` INTEGER NOT NULL DEFAULT 1,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `work_location_proposals_normalizedKey_key` (`normalizedKey`),
  INDEX `work_location_proposals_managementUnitId_status_idx` (`managementUnitId`, `status`),
  CONSTRAINT `work_location_proposals_managementUnitId_fkey` FOREIGN KEY (`managementUnitId`) REFERENCES `driver_management_units` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `work_location_proposals_createdById_fkey` FOREIGN KEY (`createdById`) REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `work_location_proposals_reviewedById_fkey` FOREIGN KEY (`reviewedById`) REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `work_location_proposals_approvedLocationId_fkey` FOREIGN KEY (`approvedLocationId`) REFERENCES `operational_locations` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
