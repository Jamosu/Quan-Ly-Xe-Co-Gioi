CREATE TABLE `fleet_account_permissions` (
  `userId` INT NOT NULL PRIMARY KEY,
  `groupId` INT NOT NULL,
  `permissions` JSON NOT NULL,
  `revision` INT NOT NULL DEFAULT 1,
  CONSTRAINT `fleet_account_permissions_userId_fkey` FOREIGN KEY (`userId`)
    REFERENCES `users` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
