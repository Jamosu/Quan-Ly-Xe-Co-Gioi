import { canonicalPurchaseCondition } from './purchase-condition';

it.each(['MỚI', 'MUA MỚI', 'Mua mới 100%', 'MUA MỚI'])('normalizes %s as a new purchase', value => {
  expect(canonicalPurchaseCondition(value)).toBe('Mua mới');
});
it.each(['ĐQSD', 'Đã qua sử dụng', 'Đã qua sử dụng (ĐQSD)'])('normalizes %s as used', value => {
  expect(canonicalPurchaseCondition(value)).toBe('Đã qua sử dụng');
});
it.each(['MỚI (ĐQSD)', 'Thuê ngoài', 'ATT-A23-0015', null])('preserves uncertain %s for review', value => {
  expect(canonicalPurchaseCondition(value)).toBeUndefined();
});
