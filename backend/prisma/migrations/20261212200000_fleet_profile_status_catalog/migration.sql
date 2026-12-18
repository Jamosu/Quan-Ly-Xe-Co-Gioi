START TRANSACTION;

UPDATE `catalogs`
SET `name` = 'Cần bảo dưỡng',
    `description` = 'Xe/MMTB cần bảo dưỡng, bao gồm xe đã đến hạn hoặc quá hạn được ghi nhận trong hồ sơ xe.',
    `updatedUser` = 'system', `updatedDate` = '2026-12-12', `updatedAt` = CURRENT_TIMESTAMP(3)
WHERE `type` = 'ASSET_STATUS' AND `code` = 'BAO_DUONG' AND `name` = 'Bảo dưỡng / Cần bảo dưỡng';

UPDATE `catalogs`
SET `name` = 'Đang sửa chữa / bảo dưỡng',
    `description` = 'Xe/MMTB đang được sửa chữa hoặc bảo dưỡng. Có thể ghi nhận trên hồ sơ khi xe không có phiếu kỹ thuật đang mở.',
    `updatedUser` = 'system', `updatedDate` = '2026-12-12', `updatedAt` = CURRENT_TIMESTAMP(3)
WHERE `type` = 'ASSET_STATUS' AND `code` = 'DANG_XU_LY_XUONG' AND BINARY `name` = 'Đang sửa chữa / Bảo dưỡng';

INSERT INTO `catalogs`
  (`id`, `code`, `name`, `type`, `description`, `status`, `createdUser`, `createdDate`, `updatedUser`, `updatedDate`, `createdAt`, `updatedAt`)
SELECT 'FLEET-STATUS-HU_HONG', 'HU_HONG', 'Hư hỏng', 'ASSET_STATUS',
       'Lựa chọn ghi nhận tình trạng báo hỏng trong hồ sơ xe. Hồ sơ lưu mã SUA_CHUA kèm tình trạng kỹ thuật Hư hỏng.',
       'HOAT_DONG', 'system', '2026-12-12', 'system', '2026-12-12', CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3)
WHERE NOT EXISTS (SELECT 1 FROM `catalogs` WHERE `type` = 'ASSET_STATUS' AND `code` = 'HU_HONG');

COMMIT;
