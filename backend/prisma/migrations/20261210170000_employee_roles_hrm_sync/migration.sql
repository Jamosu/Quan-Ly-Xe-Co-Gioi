ALTER TABLE `employees`
  ADD COLUMN `softwareRole` VARCHAR(16) NOT NULL DEFAULT 'EMPLOYEE',
  ADD COLUMN `isFleetDriver` BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE `employee_hrm_links`
  ADD COLUMN `lastSyncedAt` DATETIME(3) NULL,
  ADD COLUMN `sourceStatus` VARCHAR(80) NULL;

-- Only legacy Fleet labels, never titles on linked HRM profiles.
UPDATE `employees` e LEFT JOIN `employee_hrm_links` h ON h.employeeId = e.id
SET e.softwareRole = CASE e.position
  WHEN 'Ban lãnh đạo KLH' THEN 'A01' WHEN 'Giám đốc Ban Cơ giới' THEN 'A02'
  WHEN 'Chuyên viên Ban Cơ giới' THEN 'A03' WHEN 'Trưởng cơ giới XN' THEN 'A04'
  WHEN 'Kế hoạch XN' THEN 'A05' WHEN 'Quản trị hệ thống' THEN 'A06' ELSE 'EMPLOYEE' END
WHERE h.employeeId IS NULL;
UPDATE `employees` e SET e.isFleetDriver = true
WHERE LOWER(e.position) REGEXP 'tài xế|lái xe|thợ lái'
OR EXISTS (SELECT 1 FROM `users` u WHERE u.employeeRecordId = e.id AND u.application = 'FLEET' AND u.role = 'DRIVER');
