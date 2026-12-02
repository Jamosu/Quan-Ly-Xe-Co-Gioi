CREATE TABLE `employee_hrm_links` (
    `employeeId` INTEGER NOT NULL,
    `sourceId` VARCHAR(64) NOT NULL,
    `companyId` INTEGER NULL,
    `departmentId` VARCHAR(191) NULL,
    UNIQUE INDEX `employee_hrm_links_sourceId_key`(`sourceId`),
    INDEX `employee_hrm_links_companyId_idx`(`companyId`),
    INDEX `employee_hrm_links_departmentId_idx`(`departmentId`),
    PRIMARY KEY (`employeeId`),
    CONSTRAINT `employee_hrm_links_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `employees`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `employee_hrm_links_companyId_fkey` FOREIGN KEY (`companyId`) REFERENCES `companies`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT `employee_hrm_links_departmentId_fkey` FOREIGN KEY (`departmentId`) REFERENCES `catalogs`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
