-- Keep evidence and its history in JSON, and index fields used by scoped list and report queries.
ALTER TABLE `alert_events`
  ADD COLUMN `exceptionPeriodStart` VARCHAR(10) CHARACTER SET ascii COLLATE ascii_bin
    GENERATED ALWAYS AS (CASE WHEN `sourceType` = 'FLEET_UC19' AND JSON_TYPE(JSON_EXTRACT(`metadataJson`, '$.evidence.from')) = 'STRING' THEN LEFT(JSON_UNQUOTE(JSON_EXTRACT(`metadataJson`, '$.evidence.from')), 10) END) STORED,
  ADD COLUMN `exceptionPeriodEnd` VARCHAR(10) CHARACTER SET ascii COLLATE ascii_bin
    GENERATED ALWAYS AS (CASE WHEN `sourceType` = 'FLEET_UC19' AND JSON_TYPE(JSON_EXTRACT(`metadataJson`, '$.evidence.to')) = 'STRING' THEN LEFT(JSON_UNQUOTE(JSON_EXTRACT(`metadataJson`, '$.evidence.to')), 10) END) STORED,
  ADD COLUMN `exceptionState` VARCHAR(12) CHARACTER SET ascii COLLATE ascii_bin
    GENERATED ALWAYS AS (CASE WHEN `sourceType` = 'FLEET_UC19' AND JSON_TYPE(JSON_EXTRACT(`metadataJson`, '$.evidence.state')) = 'STRING' THEN LEFT(JSON_UNQUOTE(JSON_EXTRACT(`metadataJson`, '$.evidence.state')), 12) END) STORED,
  ADD COLUMN `exceptionScheduleActive` BOOLEAN
    GENERATED ALWAYS AS (CASE WHEN `sourceType` = 'FLEET_UC19' AND JSON_TYPE(JSON_EXTRACT(`metadataJson`, '$.evidence.details.scheduleGap.active')) = 'BOOLEAN' THEN JSON_UNQUOTE(JSON_EXTRACT(`metadataJson`, '$.evidence.details.scheduleGap.active')) = 'true' END) STORED,
  ADD INDEX `alert_events_exception_period_idx` (`sourceType`, `managementUnitId`, `exceptionPeriodEnd`, `exceptionPeriodStart`, `alertType`, `status`, `exceptionState`),
  ADD INDEX `alert_events_exception_schedule_idx` (`sourceType`, `managementUnitId`, `alertType`, `exceptionScheduleActive`, `status`);
