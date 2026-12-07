CREATE TABLE `fleet_exception_reconcile_leases` (
    `managementUnitId` INTEGER NOT NULL,
    `token` VARCHAR(36) NOT NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    PRIMARY KEY (`managementUnitId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
