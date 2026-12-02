ALTER TABLE `fleet_exception_explanations`
  MODIFY COLUMN `createdById` INTEGER NULL,
  ADD COLUMN `automatic` BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN `recipientId` INTEGER NULL,
  ADD COLUMN `assignmentCheckedAt` DATETIME(3) NULL,
  ADD INDEX `uc21_assignment_retry_idx` (`status`, `automatic`, `assignmentCheckedAt`);

ALTER TABLE `fleet_field_inspections`
  ADD COLUMN `requiresExplanation` BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN `sharedExplanationId` INTEGER NULL,
  ADD CONSTRAINT `fleet_field_inspections_sharedExplanationId_fkey`
    FOREIGN KEY (`sharedExplanationId`) REFERENCES `fleet_exception_explanations` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE `alert_events`
  ADD COLUMN `explanationClosedAt` DATETIME(3) NULL,
  ADD COLUMN `explanationRearmedAt` DATETIME(3) NULL;
