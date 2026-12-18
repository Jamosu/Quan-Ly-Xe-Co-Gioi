-- Restore reference choices from existing dossiers; never replace vehicles or history.
INSERT INTO `catalogs` (`id`, `code`, `name`, `type`, `status`, `createdUser`, `createdDate`, `createdAt`, `updatedAt`)
SELECT CONCAT('CAT-RESTORE-', source.`type`, '-', MD5(source.`name`)), CONCAT('REF_', MD5(source.`name`)), source.`name`, source.`type`, 'HOAT_DONG', 'admin', '2026-10-06', CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3)
FROM (
  SELECT DISTINCT TRIM(`origin`) AS `name`, 'VEHICLE_ORIGIN' AS `type` FROM `vehicles` WHERE `origin` IS NOT NULL AND TRIM(`origin`) <> ''
  UNION
  SELECT DISTINCT TRIM(`purchaseCondition`), 'PURCHASE_CONDITION' FROM `vehicles` WHERE `purchaseCondition` IS NOT NULL AND TRIM(`purchaseCondition`) <> ''
  UNION
  SELECT DISTINCT TRIM(`supplier`), 'SUPPLIER' FROM `vehicles` WHERE `supplier` IS NOT NULL AND TRIM(`supplier`) <> ''
  UNION
  SELECT DISTINCT TRIM(`companyOwner`), 'COMPANY_OWNER' FROM `vehicles` WHERE `companyOwner` IS NOT NULL AND TRIM(`companyOwner`) <> ''
) AS source
WHERE NOT EXISTS (SELECT 1 FROM `catalogs` AS existing WHERE existing.`type` = source.`type` AND existing.`name` = source.`name`);
