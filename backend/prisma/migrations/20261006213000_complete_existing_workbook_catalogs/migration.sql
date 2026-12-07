-- Reuse manufacturer-dictionary.ts aliases; add only actual missing master values.
INSERT INTO `vehicle_manufacturers` (`name`,`active`,`createdAt`,`updatedAt`)
SELECT 'YINYI',true,CURRENT_TIMESTAMP(3),CURRENT_TIMESTAMP(3)
WHERE NOT EXISTS (SELECT 1 FROM `vehicle_manufacturers` WHERE `name`='YINYI');

INSERT INTO `vehicle_models` (`name`,`manufacturerId`,`active`,`createdAt`,`updatedAt`)
SELECT '7810',m.`id`,true,CURRENT_TIMESTAMP(3),CURRENT_TIMESTAMP(3)
FROM `vehicle_manufacturers` m
WHERE m.`name`='JOHN DEERE'
AND NOT EXISTS (SELECT 1 FROM `vehicle_models` v WHERE v.`manufacturerId`=m.`id` AND v.`name`='7810');
