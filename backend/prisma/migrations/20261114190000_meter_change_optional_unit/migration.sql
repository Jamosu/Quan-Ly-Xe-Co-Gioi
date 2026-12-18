-- Meter replacement belongs to the asset even while it has no assigned unit.
ALTER TABLE `fleet_meter_changes` MODIFY `managementUnitId` INTEGER NULL;
