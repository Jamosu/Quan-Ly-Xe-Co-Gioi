ALTER TABLE `fleet_exception_explanations` DROP CONSTRAINT `uc21_one_asset`, DROP CONSTRAINT `uc21_status`;
ALTER TABLE `fleet_exception_explanations`
  ADD COLUMN `diaryDossier` BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN `resolution` JSON NULL,
  ADD CONSTRAINT `uc21_one_asset` CHECK ((`vehicleId` IS NOT NULL) + (`implementId` IS NOT NULL) = 1 OR
    (`diaryDossier` = true AND `alertEventId` IS NOT NULL AND `vehicleId` IS NULL AND `implementId` IS NULL)),
  ADD CONSTRAINT `uc21_status` CHECK (`status` IN ('WAITING','SUBMITTED','SUPPLEMENT','WAITING_RECALL','CLOSED'));
ALTER TABLE `fleet_transfers`
  ADD COLUMN `exceptionExplanationId` INTEGER NULL,
  ADD INDEX `fleet_transfers_exceptionExplanationId_stage_idx` (`exceptionExplanationId`, `stage`),
  ADD CONSTRAINT `fleet_transfers_exceptionExplanationId_fkey` FOREIGN KEY (`exceptionExplanationId`)
    REFERENCES `fleet_exception_explanations` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
