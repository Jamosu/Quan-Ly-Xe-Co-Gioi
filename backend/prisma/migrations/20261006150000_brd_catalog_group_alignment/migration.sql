-- Explicit classification from the user's BRD correction. Operational flags remain unchanged.
UPDATE `vehicle_types`
SET `assetGroup` = CASE `code`
  WHEN 'MAY_PHAT_CO' THEN 'MAY_NONG_NGHIEP'
  WHEN 'XE_NANG' THEN 'XE_VAN_TAI_CONG_VU'
END, `updatedUser` = 'admin', `updatedAt` = CURRENT_TIMESTAMP(3)
WHERE `code` IN ('MAY_PHAT_CO', 'XE_NANG');

UPDATE `vehicles` AS v
INNER JOIN `vehicle_types` AS t ON t.`id` = v.`vehicleTypeId`
SET v.`assetGroup` = t.`assetGroup`
WHERE t.`code` IN ('MAY_PHAT_CO', 'XE_NANG');
