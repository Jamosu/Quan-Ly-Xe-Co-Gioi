CREATE TABLE `employee_hrm_directory_snapshots` (
    `id` INTEGER NOT NULL,
    `version` VARCHAR(191) NOT NULL,
    `directory` JSON NOT NULL,
    `people` JSON NOT NULL,
    `savedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
