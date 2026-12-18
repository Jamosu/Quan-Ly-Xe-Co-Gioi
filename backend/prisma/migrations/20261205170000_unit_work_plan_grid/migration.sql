ALTER TABLE `unit_personnel_assignments`
  ADD COLUMN `kind` VARCHAR(20) NOT NULL DEFAULT 'MECHANICAL_HEAD',
  ADD INDEX `unit_personnel_kind_active_idx` (`managementUnitId`, `kind`, `endedAt`);

ALTER TABLE `fleet_work_batches` ADD COLUMN `notes` TEXT NULL;
