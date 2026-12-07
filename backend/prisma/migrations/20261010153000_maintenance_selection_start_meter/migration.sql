ALTER TABLE `vehicles`
  ADD COLUMN `maintenanceHourStartMeter` DOUBLE NULL,
  ADD COLUMN `maintenanceKmStartMeter` DOUBLE NULL;

ALTER TABLE `maintenance_occurrences` ADD COLUMN `pausedBySelection` BOOLEAN NOT NULL DEFAULT false;
