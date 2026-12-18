-- CreateTable
CREATE TABLE `fleet_documents` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `filename` VARCHAR(191) NOT NULL,
    `content` LONGBLOB NOT NULL,
    `size` INTEGER NOT NULL,
    `uploaderId` INTEGER NOT NULL,
    `uploaderName` VARCHAR(191) NOT NULL,
    `uploaderCode` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `note` TEXT NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `_TransferDocuments` (
    `A` INTEGER NOT NULL,
    `B` INTEGER NOT NULL,

    UNIQUE INDEX `_TransferDocuments_AB_unique`(`A`, `B`),
    INDEX `_TransferDocuments_B_index`(`B`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `_BorrowingDocuments` (
    `A` INTEGER NOT NULL,
    `B` INTEGER NOT NULL,

    UNIQUE INDEX `_BorrowingDocuments_AB_unique`(`A`, `B`),
    INDEX `_BorrowingDocuments_B_index`(`B`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `_TransferDocuments` ADD CONSTRAINT `_TransferDocuments_A_fkey` FOREIGN KEY (`A`) REFERENCES `fleet_documents`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `_TransferDocuments` ADD CONSTRAINT `_TransferDocuments_B_fkey` FOREIGN KEY (`B`) REFERENCES `fleet_transfers`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `_BorrowingDocuments` ADD CONSTRAINT `_BorrowingDocuments_A_fkey` FOREIGN KEY (`A`) REFERENCES `fleet_borrowings`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `_BorrowingDocuments` ADD CONSTRAINT `_BorrowingDocuments_B_fkey` FOREIGN KEY (`B`) REFERENCES `fleet_documents`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

