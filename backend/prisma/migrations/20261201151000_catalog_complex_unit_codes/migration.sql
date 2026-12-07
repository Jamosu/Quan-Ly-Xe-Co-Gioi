-- Store catalog Khu liên hợp codes while preserving existing unit values and defaults.
ALTER TABLE `users` MODIFY `unit` VARCHAR(191) NOT NULL DEFAULT 'KOUN_MOM';
ALTER TABLE `vehicles` MODIFY `unit` VARCHAR(191) NOT NULL DEFAULT 'KOUN_MOM';
ALTER TABLE `agricultural_implements` MODIFY `unit` VARCHAR(191) NOT NULL;
ALTER TABLE `production_plans` MODIFY `unit` VARCHAR(191) NOT NULL DEFAULT 'KOUN_MOM';
ALTER TABLE `production_orders` MODIFY `unit` VARCHAR(191) NOT NULL;
ALTER TABLE `dispatch_orders` MODIFY `unit` VARCHAR(191) NOT NULL;
ALTER TABLE `transport_orders` MODIFY `unit` VARCHAR(191) NOT NULL DEFAULT 'KOUN_MOM';
ALTER TABLE `fuel_warehouses` MODIFY `unit` VARCHAR(191) NOT NULL DEFAULT 'KOUN_MOM';
ALTER TABLE `alert_events` MODIFY `unit` VARCHAR(191) NULL;
ALTER TABLE `operational_work_orders` MODIFY `unit` VARCHAR(191) NOT NULL;
ALTER TABLE `operational_locations` MODIFY `unit` VARCHAR(191) NULL;
