-- Additive UC32 migration. Existing assignments remain XN; no account/permission grants.
ALTER TABLE `fleet_data_contacts`
  ADD COLUMN `sourceCode` VARCHAR(20) NOT NULL DEFAULT 'XN',
  ADD COLUMN `delegatesContactId` INTEGER NULL;
CREATE INDEX `fleet_contact_source_effective_idx` ON `fleet_data_contacts` (`managementUnitId`, `sourceCode`, `effectiveFrom`, `effectiveTo`);
CREATE INDEX `fleet_data_contacts_delegatesContactId_idx` ON `fleet_data_contacts` (`delegatesContactId`);
ALTER TABLE `fleet_data_contacts` ADD CONSTRAINT `fleet_data_contacts_delegatesContactId_fkey` FOREIGN KEY (`delegatesContactId`) REFERENCES `fleet_data_contacts` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
