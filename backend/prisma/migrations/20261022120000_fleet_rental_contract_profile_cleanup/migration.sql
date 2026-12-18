-- Nullable contract number preserves legacy rental profiles.
ALTER TABLE vehicles ADD COLUMN rentalContractNumber VARCHAR(191) NULL;
ALTER TABLE agricultural_implements ADD COLUMN rentalContractNumber VARCHAR(191) NULL;

-- User-requested removal. Archive affected JSON/catalog rows before deployment.
UPDATE vehicles SET catalogAttributes = JSON_REMOVE(catalogAttributes, '$.classification', '$.newClassification')
WHERE JSON_CONTAINS_PATH(catalogAttributes, 'one', '$.classification', '$.newClassification');
UPDATE agricultural_implements SET catalogAttributes = JSON_REMOVE(catalogAttributes, '$.classification', '$.newClassification')
WHERE JSON_CONTAINS_PATH(catalogAttributes, 'one', '$.classification', '$.newClassification');
DELETE FROM catalogs WHERE type IN ('ASSET_CLASSIFICATION', 'ASSET_CLASSIFICATION_NEW');
