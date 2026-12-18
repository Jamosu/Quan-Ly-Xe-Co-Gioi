-- Xe cẩu thuộc nhóm Phương tiện vận tải & Chuyên dùng.
-- Keep vehicle identifiers, history, and operational status unchanged.
UPDATE `vehicle_types`
SET `assetGroup` = 'XE_VAN_TAI_CONG_VU',
    `category` = 'XE_CHUYEN_DUNG',
    `updatedAt` = CURRENT_TIMESTAMP(3)
WHERE `name` LIKE '%cẩu%';

UPDATE `vehicles`
SET `assetGroup` = 'XE_VAN_TAI_CONG_VU',
    `category` = 'XE_CHUYEN_DUNG',
    `updatedAt` = CURRENT_TIMESTAMP(3)
WHERE `name` LIKE '%cẩu%';
