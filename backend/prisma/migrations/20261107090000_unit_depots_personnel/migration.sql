CREATE TABLE `management_unit_depots` (
  `managementUnitId` INTEGER NOT NULL,
  `depotId` INTEGER NOT NULL,
  PRIMARY KEY (`managementUnitId`, `depotId`),
  INDEX `management_unit_depots_depotId_idx` (`depotId`),
  CONSTRAINT `management_unit_depots_managementUnitId_fkey` FOREIGN KEY (`managementUnitId`) REFERENCES `driver_management_units` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `management_unit_depots_depotId_fkey` FOREIGN KEY (`depotId`) REFERENCES `operational_locations` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `driver_management_units` ADD COLUMN `responsibleEmployeeId` INTEGER NULL,
  ADD INDEX `driver_management_units_responsibleEmployeeId_idx` (`responsibleEmployeeId`),
  ADD CONSTRAINT `driver_management_units_responsibleEmployeeId_fkey` FOREIGN KEY (`responsibleEmployeeId`) REFERENCES `employees` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE `unit_personnel_assignments` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `managementUnitId` INTEGER NOT NULL,
  `employeeId` INTEGER NOT NULL,
  `employeeCode` VARCHAR(191) NOT NULL,
  `employeeName` VARCHAR(191) NOT NULL,
  `employeePhone` VARCHAR(191) NULL,
  `position` VARCHAR(191) NULL,
  `startedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `endedAt` DATETIME(3) NULL,
  `reason` TEXT NULL,
  PRIMARY KEY (`id`),
  INDEX `unit_personnel_assignments_managementUnitId_startedAt_idx` (`managementUnitId`, `startedAt`),
  INDEX `unit_personnel_assignments_employeeId_endedAt_idx` (`employeeId`, `endedAt`),
  CONSTRAINT `unit_personnel_assignments_managementUnitId_fkey` FOREIGN KEY (`managementUnitId`) REFERENCES `driver_management_units` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `unit_personnel_assignments_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `employees` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Preserve every existing depot link; never create a location or change its owner.
INSERT IGNORE INTO `management_unit_depots` (`managementUnitId`, `depotId`)
SELECT u.id, u.mainDepotId FROM `driver_management_units` u WHERE u.mainDepotId IS NOT NULL;
INSERT IGNORE INTO `management_unit_depots` (`managementUnitId`, `depotId`)
SELECT u.id, d.id FROM `driver_management_units` u JOIN `operational_locations` d
ON d.complexCode = u.complexCode AND d.enterpriseCode = u.code AND d.type = 'DEPOT';

-- Link only a unique, exact current name/phone/complex match, independently of User.
UPDATE `driver_management_units` u JOIN (
  SELECT x.id AS unitId, MIN(e.id) AS employeeId FROM `driver_management_units` x JOIN `employees` e
  ON e.complex = x.complexCode AND TRIM(e.fullName) = TRIM(x.managerName)
    AND TRIM(e.phone) = TRIM(x.managerPhone) AND LENGTH(TRIM(e.phone)) > 0
  GROUP BY x.id HAVING COUNT(*) = 1
) matched ON matched.unitId = u.id SET u.responsibleEmployeeId = matched.employeeId;

-- Migration time is when this separate history starts, not a guessed appointment date.
INSERT INTO `unit_personnel_assignments` (`managementUnitId`, `employeeId`, `employeeCode`, `employeeName`, `employeePhone`, `position`, `reason`)
SELECT u.id, e.id, e.empCode, e.fullName, e.phone, e.position, 'Ghi nhận người phụ trách hiện có khi bắt đầu lịch sử nhân sự độc lập; ngày phân công cũ chưa xác định.'
FROM `driver_management_units` u JOIN `employees` e ON e.id = u.responsibleEmployeeId;
