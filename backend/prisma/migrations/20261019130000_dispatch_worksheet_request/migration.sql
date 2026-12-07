ALTER TABLE `operational_work_orders` ADD COLUMN `clientRequestId` VARCHAR(191) NULL;
CREATE UNIQUE INDEX `operational_work_orders_clientRequestId_key` ON `operational_work_orders`(`clientRequestId`);
