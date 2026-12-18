CREATE TABLE `gps_track_points` (
    `vehicleId` INTEGER NOT NULL,
    `imei` VARCHAR(32) NOT NULL,
    `time` DATETIME(3) NOT NULL,
    `lat` DOUBLE NOT NULL,
    `lng` DOUBLE NOT NULL,
    `speed` DOUBLE NULL,
    `accOn` BOOLEAN NULL,
    `retransmitted` BOOLEAN NOT NULL DEFAULT false,
    `positionType` VARCHAR(191) NULL,
    `direction` DOUBLE NULL,
    `satellite` DOUBLE NULL,
    `ignition` VARCHAR(191) NULL,
    `compacted` BOOLEAN NOT NULL DEFAULT false,
    INDEX `gps_track_points_compacted_time_idx`(`compacted`, `time`),
    PRIMARY KEY (`vehicleId`, `imei`, `time`),
    CONSTRAINT `gps_track_points_vehicleId_fkey` FOREIGN KEY (`vehicleId`) REFERENCES `vehicles`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `gps_track_coverage` (
    `vehicleId` INTEGER NOT NULL,
    `imei` VARCHAR(32) NOT NULL,
    `begin` DATETIME(3) NOT NULL,
    `end` DATETIME(3) NOT NULL,
    `fetchedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`vehicleId`, `imei`, `begin`, `end`),
    CONSTRAINT `gps_track_coverage_vehicleId_fkey` FOREIGN KEY (`vehicleId`) REFERENCES `vehicles`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
