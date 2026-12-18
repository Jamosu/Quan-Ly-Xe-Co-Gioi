CREATE TABLE `gps_geofences` (
  `id` VARCHAR(100) NOT NULL,
  `name` VARCHAR(80) NOT NULL,
  `type` VARCHAR(10) NOT NULL,
  `points` JSON NOT NULL,
  `radius` INTEGER NULL,
  `alerts` JSON NOT NULL,
  `description` TEXT NOT NULL,
  `createdUser` VARCHAR(191) NOT NULL,
  `updatedUser` VARCHAR(191) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  `deletedAt` DATETIME(3) NULL,
  PRIMARY KEY (`id`),
  INDEX `gps_geofences_deletedAt_idx` (`deletedAt`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `gps_geofence_vehicles` (
  `fenceId` VARCHAR(100) NOT NULL,
  `vehicleId` INTEGER NOT NULL,
  `lastInside` BOOLEAN NULL,
  `lastSampleAt` DATETIME(3) NULL,
  `lastGpsImei` VARCHAR(32) NULL,
  PRIMARY KEY (`fenceId`, `vehicleId`),
  INDEX `gps_geofence_vehicles_vehicleId_idx` (`vehicleId`),
  CONSTRAINT `gps_geofence_vehicles_fenceId_fkey` FOREIGN KEY (`fenceId`) REFERENCES `gps_geofences` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `gps_geofence_vehicles_vehicleId_fkey` FOREIGN KEY (`vehicleId`) REFERENCES `vehicles` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
