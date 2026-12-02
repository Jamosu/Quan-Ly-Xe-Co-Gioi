-- Retain the date check and allow only a bounded delegation with a parent assignment.
ALTER TABLE `fleet_data_contacts` DROP CONSTRAINT `fleet_data_contacts_role_check`;
ALTER TABLE `fleet_data_contacts` ADD CONSTRAINT `fleet_data_contacts_role_check`
  CHECK ((`contactRole` IN ('PRIMARY', 'BACKUP') AND `delegatesContactId` IS NULL)
    OR (`contactRole` = 'DELEGATE' AND `delegatesContactId` IS NOT NULL AND `effectiveTo` IS NOT NULL));
ALTER TABLE `fleet_data_contacts` ADD CONSTRAINT `fleet_data_contacts_source_check`
  CHECK (`sourceCode` IN ('XN', 'GNVC', 'COMPANY_CAR'));
