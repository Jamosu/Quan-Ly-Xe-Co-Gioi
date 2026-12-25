CREATE TABLE `driver_push_devices` (
    `id` CHAR(64) NOT NULL,
    `driverId` INTEGER NOT NULL,
    `employeeId` INTEGER NOT NULL,
    `subscription` JSON NOT NULL,
    `minute` INTEGER NOT NULL,
    `sentDay` CHAR(10) NULL,
    `signature` CHAR(64) NULL,
    `leaseUntil` DATETIME(3) NULL,
    `updatedAt` DATETIME(3) NOT NULL,
    INDEX `driver_push_devices_driverId_idx`(`driverId`),
    PRIMARY KEY (`id`),
    CONSTRAINT `driver_push_devices_driverId_fkey` FOREIGN KEY (`driverId`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
