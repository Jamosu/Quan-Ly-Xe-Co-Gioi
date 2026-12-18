ALTER TABLE `alert_events`
  ADD COLUMN `sharedExplanationId` INTEGER NULL,
  ADD INDEX `alert_events_shared_explanation_idx` (`sharedExplanationId`),
  ADD CONSTRAINT `alert_events_shared_explanation_fk`
    FOREIGN KEY (`sharedExplanationId`) REFERENCES `fleet_exception_explanations` (`id`)
    ON DELETE RESTRICT ON UPDATE RESTRICT;
