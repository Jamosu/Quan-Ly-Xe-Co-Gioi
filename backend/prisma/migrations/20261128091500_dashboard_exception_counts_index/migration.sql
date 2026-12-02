-- Cover scoped dashboard counts without reading the evidence rows.
CREATE INDEX `alert_events_dashboard_counts_idx` ON `alert_events`
  (`sourceType`, `status`, `exceptionState`, `managementUnitId`, `exceptionPeriodEnd`, `exceptionPeriodStart`, `alertType`, `vehicleId`, `implementId`);
