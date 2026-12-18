UPDATE FleetPermissionGroup
SET permissions = JSON_SET(
  permissions,
  '$.allocation', JSON_MERGE_PRESERVE(
    COALESCE(JSON_EXTRACT(permissions, '$.allocation'), JSON_ARRAY()),
    IF(JSON_CONTAINS(JSON_EXTRACT(permissions, '$.allocation'), JSON_QUOTE('view')), JSON_ARRAY(), JSON_ARRAY('view')),
    IF(JSON_CONTAINS(JSON_EXTRACT(permissions, '$.allocation'), JSON_QUOTE('create')), JSON_ARRAY(), JSON_ARRAY('create'))
  ),
  '$.menuAllocation', JSON_ARRAY('view'),
  '$.menuAllocationHistory', JSON_ARRAY('view')
)
WHERE code IN ('A03', 'A04');
