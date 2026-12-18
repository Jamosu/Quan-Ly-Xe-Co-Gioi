ALTER TABLE `daily_reports`
  ADD COLUMN `meterType` VARCHAR(191) NULL,
  ADD COLUMN `actualHours` DOUBLE NULL,
  ADD COLUMN `idleHours` DOUBLE NULL,
  ADD COLUMN `fuelRate` DOUBLE NULL,
  ADD COLUMN `receivedFuelLiters` DOUBLE NULL;
