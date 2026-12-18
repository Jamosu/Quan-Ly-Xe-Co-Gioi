CREATE TABLE `FleetPermissionGroup` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `code` VARCHAR(60) NOT NULL,
  `name` VARCHAR(191) NOT NULL,
  `description` TEXT NULL,
  `isActive` BOOLEAN NOT NULL DEFAULT true,
  `permissions` JSON NOT NULL,
  `createdBy` VARCHAR(191) NOT NULL,
  `updatedBy` VARCHAR(191) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  UNIQUE INDEX `FleetPermissionGroup_code_key` (`code`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE `users` ADD COLUMN `permissionGroupId` INTEGER NULL;
ALTER TABLE `users` ADD CONSTRAINT `users_permissionGroupId_fkey` FOREIGN KEY (`permissionGroupId`) REFERENCES `FleetPermissionGroup`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
