CREATE TABLE `fleet_document_chunks` (
    `documentId` INTEGER NOT NULL,
    `position` INTEGER NOT NULL,
    `content` MEDIUMBLOB NOT NULL,
    PRIMARY KEY (`documentId`, `position`),
    CONSTRAINT `fleet_document_chunks_documentId_fkey` FOREIGN KEY (`documentId`) REFERENCES `fleet_documents`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
