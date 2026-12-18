ALTER TABLE `vehicles`
  MODIFY `status` ENUM('HOAT_DONG','TAM_DUNG','BAO_DUONG','SUA_CHUA','CHO_PHAN_CONG','DANG_XU_LY_XUONG') NOT NULL DEFAULT 'CHO_PHAN_CONG';

ALTER TABLE `agricultural_implements`
  MODIFY `status` ENUM('ATTACHED','IN_DEPOT','MAINTENANCE','HOAT_DONG','TAM_DUNG','BAO_DUONG','SUA_CHUA','CHO_PHAN_CONG','DANG_XU_LY_XUONG') NOT NULL DEFAULT 'CHO_PHAN_CONG';

UPDATE `vehicles` AS v
SET v.`status` = 'DANG_XU_LY_XUONG'
WHERE v.`status` IN ('BAO_DUONG','SUA_CHUA')
  AND (v.`assignedUnitCode` IS NULL OR v.`assignedUnitCode` NOT IN ('Loại biên','Thanh lý','Đã loại biên','Đã thanh lý','Lưu trữ'))
  AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(v.`catalogAttributes`, '$.contractStatus')), v.`contractStatus`, '') NOT IN ('Loại biên','Thanh lý','Đã loại biên','Đã thanh lý','Lưu trữ')
  AND (v.`rentalState` IS NULL OR v.`rentalState` <> 'PAUSED')
  AND EXISTS (SELECT 1 FROM `workshop_requests` AS w WHERE w.`vehicleId` = v.`id`
    AND w.`type` IN ('REPAIR','MAINTENANCE')
    AND w.`status` IN ('IN_PROGRESS','WAITING_PARTS','WAITING_VENDOR','READY_FOR_ACCEPTANCE','REWORK_REQUIRED','HANDED_OVER'));

UPDATE `agricultural_implements` AS i
SET i.`status` = CASE
  WHEN i.`assignedUnitCode` IN ('Loại biên','Thanh lý','Đã loại biên','Đã thanh lý','Lưu trữ') THEN 'TAM_DUNG'
  WHEN EXISTS (SELECT 1 FROM `workshop_requests` AS w WHERE w.`implementId` = i.`id`
    AND w.`type` IN ('REPAIR','MAINTENANCE')
    AND w.`status` IN ('IN_PROGRESS','WAITING_PARTS','WAITING_VENDOR','READY_FOR_ACCEPTANCE','REWORK_REQUIRED','HANDED_OVER')) THEN 'DANG_XU_LY_XUONG'
  WHEN i.`technicalCondition` = 'NEED_REPAIR' THEN 'SUA_CHUA'
  WHEN i.`status` = 'MAINTENANCE' OR i.`technicalCondition` = 'WORN_OUT' THEN 'BAO_DUONG'
  ELSE 'CHO_PHAN_CONG'
END
WHERE i.`status` IN ('ATTACHED','IN_DEPOT','MAINTENANCE');

ALTER TABLE `agricultural_implements`
  MODIFY `status` ENUM('HOAT_DONG','TAM_DUNG','BAO_DUONG','SUA_CHUA','CHO_PHAN_CONG','DANG_XU_LY_XUONG') NOT NULL DEFAULT 'CHO_PHAN_CONG',
  DROP COLUMN `technicalCondition`;
