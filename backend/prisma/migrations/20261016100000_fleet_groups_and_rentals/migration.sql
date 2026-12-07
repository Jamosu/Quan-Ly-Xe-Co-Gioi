-- Additive: retain asset identifiers and operational history.
ALTER TABLE `vehicles`
  ADD COLUMN `rentalContractor` VARCHAR(191) NULL,
  ADD COLUMN `rentalStartDate` DATE NULL,
  ADD COLUMN `rentalEndDate` DATE NULL,
  ADD COLUMN `rentalState` ENUM('ACTIVE', 'PAUSED') NULL,
  ADD INDEX `vehicles_rentalState_rentalEndDate_idx` (`rentalState`, `rentalEndDate`);

ALTER TABLE `agricultural_implements`
  ADD COLUMN `assetGroup` VARCHAR(191) NULL,
  ADD COLUMN `rentalContractor` VARCHAR(191) NULL,
  ADD COLUMN `rentalStartDate` DATE NULL,
  ADD COLUMN `rentalEndDate` DATE NULL,
  ADD COLUMN `rentalState` ENUM('ACTIVE', 'PAUSED') NULL,
  ADD INDEX `agricultural_implements_assetGroup_idx` (`assetGroup`),
  ADD INDEX `agricultural_implements_rentalState_rentalEndDate_idx` (`rentalState`, `rentalEndDate`);

UPDATE `catalogs` SET `name` = 'Thiết bị gắn/kéo theo xe',
  `normalizedKey` = 'thiết bị gắn/kéo theo xe',
  `description` = 'Rơ-moóc, gàu, dàn cày và các thiết bị gắn hoặc kéo theo xe.',
  `updatedAt` = CURRENT_TIMESTAMP(3)
WHERE `type` = 'VEHICLE_GROUP' AND `code` = 'THIET_BI_PHU_TRO';

INSERT INTO `catalogs` (`id`, `code`, `name`, `normalizedKey`, `type`, `status`, `description`, `createdAt`, `updatedAt`)
SELECT 'CAT-VEHICLE_GROUP-TAI_SAN_KHAC', 'TAI_SAN_KHAC', 'Tài sản khác', 'tài sản khác', 'VEHICLE_GROUP', 'HOAT_DONG',
  'Thiết bị độc lập: máy phát cỏ cầm tay, cưa, cắt, hàn, mài, bơm và phát điện.', CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3)
WHERE NOT EXISTS (SELECT 1 FROM `catalogs` WHERE `type` = 'VEHICLE_GROUP' AND `code` = 'TAI_SAN_KHAC');

-- Per-asset classification and ownership are reconciled by the audited workbook importer.
ALTER TABLE `operational_audit_logs` MODIFY `entityType` ENUM('WORKSHOP_REQUEST', 'HTTP_REQUEST', 'FLEET_TRANSFER', 'VEHICLE', 'IMPLEMENT', 'VEHICLE_DRIVER_ASSIGNMENT', 'MANAGEMENT_UNIT_MANAGER_ASSIGNMENT', 'DRIVER_UNAVAILABILITY', 'VEHICLE_UNAVAILABILITY', 'MAINTENANCE', 'REPAIR', 'WORK_ORDER', 'PRODUCTION_PLAN', 'PRODUCTION_ORDER', 'DISPATCH_ORDER', 'TRANSPORT_ORDER', 'OPERATION_CONFIRMATION') NOT NULL;
