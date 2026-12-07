ALTER TABLE `fleet_technical_standards` ADD COLUMN `fuelTolerancePercent` DOUBLE NULL;
ALTER TABLE `fleet_meter_changes` ADD CONSTRAINT `fleet_meter_change_asset_check` CHECK ((`vehicleId` IS NOT NULL) + (`implementId` IS NOT NULL) = 1 AND `oldReading` >= 0 AND `newReading` >= 0);
ALTER TABLE `fleet_vehicle_day_reports` ADD CONSTRAINT `fleet_day_report_asset_check` CHECK ((`vehicleId` IS NOT NULL) + (`implementId` IS NOT NULL) = 1 AND `activity` IN ('READY_IDLE', 'BROKEN_WAITING', 'IN_WORKSHOP'));
