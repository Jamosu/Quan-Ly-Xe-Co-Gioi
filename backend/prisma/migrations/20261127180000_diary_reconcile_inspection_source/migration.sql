CREATE TABLE `fleet_diary_reconcile_jobs` (
    `managementUnitId` INTEGER NOT NULL,
    `reportDate` DATE NOT NULL,
    `revision` INTEGER NOT NULL DEFAULT 1,
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `runAfter` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX `fleet_diary_reconcile_jobs_runAfter_idx`(`runAfter`),
    PRIMARY KEY (`managementUnitId`, `reportDate`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `fleet_field_inspections` ADD COLUMN `alertEventId` INTEGER NULL,
    ADD INDEX `fleet_field_inspections_alertEventId_idx`(`alertEventId`),
    ADD CONSTRAINT `fleet_field_inspections_alertEventId_fkey`
      FOREIGN KEY (`alertEventId`) REFERENCES `alert_events`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX `alert_events_exception_scope_idx`
    ON `alert_events`(`sourceType`, `managementUnitId`, `alertType`, `occurredAt`);
