ALTER TABLE `fleet_daily_reports`
  ADD COLUMN `assignmentId` INTEGER NULL,
  ADD COLUMN `operatorEmployeeId` INTEGER NULL;
CREATE INDEX `fleet_daily_reports_assignmentId_reportDate_idx` ON `fleet_daily_reports` (`assignmentId`, `reportDate`);
CREATE INDEX `fleet_daily_reports_operatorEmployeeId_reportDate_idx` ON `fleet_daily_reports` (`operatorEmployeeId`, `reportDate`);
ALTER TABLE `fleet_daily_reports`
  ADD CONSTRAINT `fleet_daily_reports_assignmentId_fkey` FOREIGN KEY (`assignmentId`) REFERENCES `fleet_work_assignments` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT `fleet_daily_reports_operatorEmployeeId_fkey` FOREIGN KEY (`operatorEmployeeId`) REFERENCES `employees` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
