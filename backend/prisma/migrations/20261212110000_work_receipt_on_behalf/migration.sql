UPDATE `FleetPermissionGroup`
SET `permissions` = JSON_ARRAY_APPEND(`permissions`, '$.workAssignments', 'confirm')
WHERE `code` IN ('A04', 'A05')
  AND `isActive` = TRUE
  AND JSON_CONTAINS(JSON_EXTRACT(`permissions`, '$.workAssignments'), JSON_QUOTE('view')) = 1
  AND JSON_CONTAINS(JSON_EXTRACT(`permissions`, '$.workAssignments'), JSON_QUOTE('confirm')) = 0;
