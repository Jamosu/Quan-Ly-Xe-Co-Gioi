UPDATE `FleetPermissionGroup`
SET `permissions` = JSON_SET(
  `permissions`,
  '$.borrowing',
  JSON_MERGE_PRESERVE(
    COALESCE(JSON_EXTRACT(`permissions`, '$.borrowing'), JSON_ARRAY()),
    IF(JSON_CONTAINS(JSON_EXTRACT(`permissions`, '$.borrowing'), JSON_QUOTE('view')), JSON_ARRAY(), JSON_ARRAY('view')),
    IF(JSON_CONTAINS(JSON_EXTRACT(`permissions`, '$.borrowing'), JSON_QUOTE('approve')), JSON_ARRAY(), JSON_ARRAY('approve'))
  )
)
WHERE `code` IN ('A02', 'A03');
