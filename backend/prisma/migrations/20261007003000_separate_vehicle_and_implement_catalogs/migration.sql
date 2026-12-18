-- User-confirmed scope: groups 1-3 are vehicles; group 4 is equipment/implements.
-- Preserve classifier IDs, technical metadata, asset records and transfer history.
START TRANSACTION;

UPDATE `catalogs`
SET `metadataJson` = JSON_SET(COALESCE(`metadataJson`, JSON_OBJECT()), '$.assetGroup', 'THIET_BI_PHU_TRO'),
    `updatedAt` = CURRENT_TIMESTAMP(3)
WHERE `type` = 'VEHICLE_CATEGORY';

UPDATE `vehicle_types` SET `assetGroup` = 'XE_VAN_TAI_CONG_VU', `updatedAt` = CURRENT_TIMESTAMP(3)
WHERE `code` = 'XE_MAY_2_BANH';
UPDATE `vehicle_types` SET `assetGroup` = 'THIET_BI_PHU_TRO', `updatedAt` = CURRENT_TIMESTAMP(3)
WHERE `code` = 'MAY_PHAT_CO';

UPDATE `catalogs` SET `description` = 'Máy đào, máy ủi, xe lu, máy san, máy xúc lật', `updatedAt` = CURRENT_TIMESTAMP(3)
WHERE `type` = 'VEHICLE_GROUP' AND `code` = 'MAY_CONG_TRINH';
UPDATE `catalogs` SET `description` = 'Máy cày, máy kéo, máy thu hoạch', `updatedAt` = CURRENT_TIMESTAMP(3)
WHERE `type` = 'VEHICLE_GROUP' AND `code` = 'MAY_NONG_NGHIEP';
UPDATE `catalogs` SET `description` = 'Xe tải, xe ben, đầu kéo, xe nâng/xe cẩu, xe bồn/cấp dầu, xe máy hai bánh', `updatedAt` = CURRENT_TIMESTAMP(3)
WHERE `type` = 'VEHICLE_GROUP' AND `code` = 'XE_VAN_TAI_CONG_VU';
UPDATE `catalogs` SET `description` = 'Dàn cày/bừa/xới, rơ-moóc, thiết bị phun/rải, máy phát cỏ cầm tay, máy phát điện, máy bơm, thiết bị điện nước', `updatedAt` = CURRENT_TIMESTAMP(3)
WHERE `type` = 'VEHICLE_GROUP' AND `code` = 'THIET_BI_PHU_TRO';

COMMIT;
