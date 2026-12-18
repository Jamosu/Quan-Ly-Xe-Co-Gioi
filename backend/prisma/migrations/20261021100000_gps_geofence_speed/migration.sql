CREATE TABLE `gps_geofence_speed_rules` (
  `fenceId` VARCHAR(100) NOT NULL,
  `minSpeedKmH` DOUBLE NULL,
  `maxSpeedKmH` DOUBLE NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`fenceId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `gps_geofence_speed_states` (
  `fenceId` VARCHAR(100) NOT NULL,
  `vehicleId` INTEGER NOT NULL,
  `gpsImei` VARCHAR(32) NOT NULL,
  `lastSampleAt` DATETIME(3) NOT NULL,
  `violation` VARCHAR(5) NULL,
  `episodeStartedAt` DATETIME(3) NULL,
  `ruleUpdatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`fenceId`, `vehicleId`),
  INDEX `gps_geofence_speed_states_vehicleId_idx` (`vehicleId`),
  CONSTRAINT `gps_geofence_speed_states_fenceId_fkey` FOREIGN KEY (`fenceId`) REFERENCES `gps_geofence_speed_rules` (`fenceId`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `gps_geofence_speed_states_vehicleId_fkey` FOREIGN KEY (`vehicleId`) REFERENCES `vehicles` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
