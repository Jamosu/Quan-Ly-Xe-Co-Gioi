ALTER TABLE `driver_management_units`
  ADD COLUMN `enterpriseCatalogId` VARCHAR(191) NULL,
  ADD COLUMN `regionCatalogId` VARCHAR(191) NULL,
  ADD UNIQUE INDEX `driver_management_units_enterpriseCatalogId_key` (`enterpriseCatalogId`),
  ADD INDEX `driver_management_units_regionCatalogId_idx` (`regionCatalogId`),
  ADD CONSTRAINT `driver_management_units_enterpriseCatalogId_fkey` FOREIGN KEY (`enterpriseCatalogId`) REFERENCES `catalogs` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT `driver_management_units_regionCatalogId_fkey` FOREIGN KEY (`regionCatalogId`) REFERENCES `catalogs` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
