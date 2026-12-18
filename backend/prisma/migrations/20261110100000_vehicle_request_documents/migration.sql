CREATE TABLE `_RequestDocuments` (
    `A` INTEGER NOT NULL,
    `B` INTEGER NOT NULL,
    UNIQUE INDEX `_RequestDocuments_AB_unique`(`A`, `B`),
    INDEX `_RequestDocuments_B_index`(`B`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `_RequestDocuments` ADD CONSTRAINT `_RequestDocuments_A_fkey` FOREIGN KEY (`A`) REFERENCES `fleet_documents`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `_RequestDocuments` ADD CONSTRAINT `_RequestDocuments_B_fkey` FOREIGN KEY (`B`) REFERENCES `fleet_vehicle_requests`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
