export function dailyDuplicateKey(row: { reportDate: string; assetKey: string; operatorName: string; managementUnitId?: string }) {
  const operator = row.operatorName.normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi-VN');
  return row.reportDate && row.assetKey && operator ? JSON.stringify([row.reportDate, row.managementUnitId || '', row.assetKey, operator]) : '';
}
