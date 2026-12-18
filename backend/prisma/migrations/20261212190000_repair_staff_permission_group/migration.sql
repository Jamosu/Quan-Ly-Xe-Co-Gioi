INSERT INTO `FleetPermissionGroup`
  (`code`, `name`, `description`, `isActive`, `permissions`, `createdBy`, `updatedBy`, `updatedAt`)
VALUES
  ('REPAIR_STAFF', 'Nhân sự sửa chữa', 'Xem, theo dõi và cập nhật phiếu sửa chữa trong một khu liên hợp.',
   TRUE, JSON_OBJECT('repairs', JSON_ARRAY('view', 'edit')), 'system', 'system', CURRENT_TIMESTAMP(3))
ON DUPLICATE KEY UPDATE `code` = `FleetPermissionGroup`.`code`;
