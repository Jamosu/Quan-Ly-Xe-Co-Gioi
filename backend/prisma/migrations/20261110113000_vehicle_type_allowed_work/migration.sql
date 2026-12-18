CREATE TABLE `_VehicleTypeAllowedWork` (
    `A` VARCHAR(191) NOT NULL,
    `B` INTEGER NOT NULL,
    UNIQUE INDEX `_VehicleTypeAllowedWork_AB_unique`(`A`, `B`),
    INDEX `_VehicleTypeAllowedWork_B_index`(`B`),
    CONSTRAINT `_VehicleTypeAllowedWork_A_fkey` FOREIGN KEY (`A`) REFERENCES `catalogs`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `_VehicleTypeAllowedWork_B_fkey` FOREIGN KEY (`B`) REFERENCES `vehicle_types`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
