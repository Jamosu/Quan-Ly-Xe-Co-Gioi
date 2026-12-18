ALTER TABLE `maintenance_standards` ADD COLUMN `isDefault` BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE `agricultural_implements`
  ADD COLUMN `totalMachineHours` DOUBLE NULL,
  ADD COLUMN `odoKm` DOUBLE NULL;
ALTER TABLE `maintenance_occurrences`
  MODIFY `vehicleId` INTEGER NULL,
  ADD COLUMN `implementId` INTEGER NULL;
CREATE UNIQUE INDEX `maintenance_occurrences_implementId_milestoneId_cycleIndex_key`
  ON `maintenance_occurrences` (`implementId`, `milestoneId`, `cycleIndex`);
ALTER TABLE `maintenance_occurrences` ADD CONSTRAINT `maintenance_occurrences_implementId_fkey`
  FOREIGN KEY (`implementId`) REFERENCES `agricultural_implements` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `maintenance_occurrences` ADD CONSTRAINT `maintenance_occurrences_single_asset`
  CHECK ((`vehicleId` IS NOT NULL AND `implementId` IS NULL) OR (`vehicleId` IS NULL AND `implementId` IS NOT NULL));
