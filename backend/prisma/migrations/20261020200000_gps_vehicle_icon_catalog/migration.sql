-- Add one catalog type; preserve the order and values of all existing enum members.
ALTER TABLE `catalogs` MODIFY `type` ENUM('COMPLEX','REGION','DEPARTMENT','ENTERPRISE','FARM','TEAM','PLOT','LAND_PARCEL','VEHICLE_CATEGORY','JOB_TYPE','POSITION','JOB_ITEM','ORDER_TYPE','ROUTE','CONSTRUCTION_SITE','SPARE_PART','TECHNICAL_QUOTA','CG_MANAGER','VEHICLE_ORIGIN','PURCHASE_CONDITION','SUPPLIER','COMPANY_OWNER','VEHICLE_GROUP','ASSET_STATUS','INSPECTION_TYPE','CONTRACT_STATUS','ASSET_CLASSIFICATION','ASSET_CLASSIFICATION_NEW','ASSET_WORK','ASSET_OWNERSHIP','METER_STATUS','FUEL_TYPE','DISPATCH_JOB_GROUP','DISPATCH_JOB_ITEM','GPS_MAP_LAYER','GPS_VEHICLE_ICON') NOT NULL;

-- Seed system icon slots only; preserve vehicle selections and all fleet data.
INSERT INTO `catalogs` (`id`,`code`,`name`,`type`,`normalizedKey`,`status`,`metadataJson`,`createdUser`,`updatedUser`,`createdAt`,`updatedAt`) VALUES
('gps-icon-car','car','Xe con / Công vụ','GPS_VEHICLE_ICON','car','HOAT_DONG',JSON_OBJECT('imageDataUrl',NULL),'system','system',NOW(3),NOW(3)),
('gps-icon-truck','truck','Xe tải vận chuyển','GPS_VEHICLE_ICON','truck','HOAT_DONG',JSON_OBJECT('imageDataUrl',NULL),'system','system',NOW(3),NOW(3)),
('gps-icon-bus','bus','Xe khách / Chở người','GPS_VEHICLE_ICON','bus','HOAT_DONG',JSON_OBJECT('imageDataUrl',NULL),'system','system',NOW(3),NOW(3)),
('gps-icon-taxi','taxi','Xe công vụ / Taxi','GPS_VEHICLE_ICON','taxi','HOAT_DONG',JSON_OBJECT('imageDataUrl',NULL),'system','system',NOW(3),NOW(3)),
('gps-icon-motorcycle','motorcycle','Xe máy 2 bánh','GPS_VEHICLE_ICON','motorcycle','HOAT_DONG',JSON_OBJECT('imageDataUrl',NULL),'system','system',NOW(3),NOW(3)),
('gps-icon-police','police','Xe tuần tra / Kiểm soát','GPS_VEHICLE_ICON','police','HOAT_DONG',JSON_OBJECT('imageDataUrl',NULL),'system','system',NOW(3),NOW(3)),
('gps-icon-scooter','scooter','Xe tay ga / Tuần tra','GPS_VEHICLE_ICON','scooter','HOAT_DONG',JSON_OBJECT('imageDataUrl',NULL),'system','system',NOW(3),NOW(3)),
('gps-icon-heavy_truck','heavy_truck','Xe đầu kéo / Xe ben','GPS_VEHICLE_ICON','heavy_truck','HOAT_DONG',JSON_OBJECT('imageDataUrl',NULL),'system','system',NOW(3),NOW(3)),
('gps-icon-van','van','Xe chuyên dùng / Van','GPS_VEHICLE_ICON','van','HOAT_DONG',JSON_OBJECT('imageDataUrl',NULL),'system','system',NOW(3),NOW(3)),
('gps-icon-excavator','excavator','Máy đào / Máy xúc / Máy ủi','GPS_VEHICLE_ICON','excavator','HOAT_DONG',JSON_OBJECT('imageDataUrl',NULL),'system','system',NOW(3),NOW(3)),
('gps-icon-boat','boat','Tàu / Thuyền đường thủy','GPS_VEHICLE_ICON','boat','HOAT_DONG',JSON_OBJECT('imageDataUrl',NULL),'system','system',NOW(3),NOW(3)),
('gps-icon-concrete_mixer','concrete_mixer','Xe bồn / Téc nhiên liệu','GPS_VEHICLE_ICON','concrete_mixer','HOAT_DONG',JSON_OBJECT('imageDataUrl',NULL),'system','system',NOW(3),NOW(3)),
('gps-icon-pickup','pickup','Máy cày / Xe bán tải','GPS_VEHICLE_ICON','pickup','HOAT_DONG',JSON_OBJECT('imageDataUrl',NULL),'system','system',NOW(3),NOW(3)),
('gps-icon-buggy','buggy','Xe nâng / Xe điện','GPS_VEHICLE_ICON','buggy','HOAT_DONG',JSON_OBJECT('imageDataUrl',NULL),'system','system',NOW(3),NOW(3)),
('gps-icon-tracker','tracker','Thiết bị GPS / Máy nổ','GPS_VEHICLE_ICON','tracker','HOAT_DONG',JSON_OBJECT('imageDataUrl',NULL),'system','system',NOW(3),NOW(3));
