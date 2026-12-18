import { normalizeMasterDataKey } from './master-data-normalization';

export function canonicalPurchaseCondition(value?: string | null): string | undefined {
  const key = normalizeMasterDataKey(value);
  if (['mới', 'mua mới', 'mua mới 100%'].includes(key)) return 'Mua mới';
  if (['đqsd', 'đã qua sử dụng', 'đã qua sử dụng (đqsd)'].includes(key)) return 'Đã qua sử dụng';
}
