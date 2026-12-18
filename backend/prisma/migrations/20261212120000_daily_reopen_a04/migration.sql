UPDATE `FleetPermissionGroup`
SET `permissions` = JSON_SET(
  `permissions`,
  '$.reportWindows',
  JSON_MERGE_PRESERVE(
    COALESCE(JSON_EXTRACT(`permissions`, '$.reportWindows'), JSON_ARRAY()),
    IF(JSON_CONTAINS(JSON_EXTRACT(`permissions`, '$.reportWindows'), JSON_QUOTE('view')), JSON_ARRAY(), JSON_ARRAY('view')),
    IF(JSON_CONTAINS(JSON_EXTRACT(`permissions`, '$.reportWindows'), JSON_QUOTE('create')), JSON_ARRAY(), JSON_ARRAY('create'))
  )
)
WHERE `code` = 'A04'
  AND `isActive` = TRUE
  AND JSON_CONTAINS(JSON_EXTRACT(`permissions`, '$.dailyReports'), JSON_QUOTE('view')) = 1
  AND COALESCE(JSON_CONTAINS(JSON_EXTRACT(`permissions`, '$.reportWindows'), JSON_ARRAY('view', 'create')), 0) = 0;
