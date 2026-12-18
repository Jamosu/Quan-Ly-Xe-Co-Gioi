-- Only the approved active Koun Mom units. Retain archived classifications.
START TRANSACTION;
UPDATE `driver_management_units`
SET `unitType` = 'KHAC'
WHERE `complexCode` = 'KOUN_MOM' AND `status` = 'ACTIVE'
  AND `level` = 'TEAM' AND `unitType` = 'DOI'
  AND `code` IN (
    'CG-KM-BAN-CG-CK-SXCN', 'CG-KM-BAN-DIEN-NUOC', 'CG-KM-BUOI-AD',
    'CG-KM-CGLD-DP', 'CG-KM-CGLD-LP', 'CG-KM-CGLD-XN-BO',
    'CG-KM-CGTC-AD', 'CG-KM-CGTC-DP', 'CG-KM-CGTC-LP',
    'CG-KM-HANH-CHINH-KLH', 'CG-KM-NM-NHUA-XOP-DP', 'CG-KM-PHONG-GNVC',
    'CG-KM-THADICONS-A-I', 'CG-KM-THAGRICONS', 'CG-KM-TONG-KHO',
    'CG-KM-TRAM-TRON-BE-TONG', 'CG-KM-XN-BO-AD',
    'CG-KM-XN-CHUOI-DP1', 'CG-KM-XN-CHUOI-DP2', 'CG-KM-XN-CHUOI-DP3',
    'CG-KM-XN-CHUOI-DP4', 'CG-KM-XN-CHUOI-LP1', 'CG-KM-XN-CHUOI-LP2',
    'CG-KM-XN-CHUOI-LP3', 'CG-KM-XOAI-AD', 'CG-KM-XOAI-DP', 'CG-KM-XUONG-CO-KHI-DP'
  );
COMMIT;
