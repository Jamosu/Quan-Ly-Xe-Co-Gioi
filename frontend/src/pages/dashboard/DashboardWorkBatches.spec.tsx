import { render, screen, within, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { it, expect, vi } from 'vitest';
import { DashboardWorkBatches } from './DashboardWorkBatches';
vi.mock('../../store/usePermissions', () => ({ canUsePath: () => true }));
const base = { managementUnitId: 8, title: 'Cày đất', workLocation: 'Lô A1 / Thửa 3', managementUnit: { name: 'CGTC DP' }, startDate: '2026-11-01', expectedEndDate: '2026-11-25', daysToDeadline: 7, progress: 40, periodQuantity: 5, quantity: 8, targetQuantity: 20, outputUnit: 'ha' };
it('groups work under separate plans, identifies the requesting enterprise and preserves location and two periods', () => {
 render(<MemoryRouter><DashboardWorkBatches date="2026-11-18" batches={[
  { ...base, id: 1, plan: { id: 71, title: 'Chuẩn bị đất DP1', requestingEnterprise: { id: 'DP1', name: 'XN Chuối DP1' } } },
  { ...base, id: 2, plan: { id: 72, title: 'Chuẩn bị đất DP2', requestingEnterprise: { id: 'DP2', name: 'XN Chuối DP2' } } },
  { ...base, id: 3, plan: null },
 ] as any} /></MemoryRouter>);
 fireEvent.click(screen.getByRole('button', { name: 'Xem kế hoạch' }));
 const enterprise = screen.getByLabelText('Xí nghiệp yêu cầu: XN Chuối DP1');
 fireEvent.click(enterprise.querySelector('summary')!);
 const planElement = screen.getByLabelText('Chuẩn bị đất DP1');
 fireEvent.click(planElement.querySelector('summary')!);
 const plan = within(planElement);
 expect(within(enterprise).getByRole('heading', { name: 'XN Chuối DP1' })).toBeVisible();
 expect(plan.getByText(/Lô A1 \/ Thửa 3/)).toBeVisible();
 expect(plan.getByText('5 ha')).toBeVisible();
 expect(plan.getByText('8 / 20 ha')).toBeVisible();
 expect(plan.getByRole('link', { name: 'Xem kế hoạch ↗' })).toHaveAttribute('href', '/ke-hoach-xi-nghiep/71');
 expect(screen.getByLabelText('Chuẩn bị đất DP2')).toBeInTheDocument();
 expect(screen.getByLabelText('Đợt chưa liên kết kế hoạch')).toBeInTheDocument();
});
it('keeps missing period data distinct from zero and handles a missing target', () => {
 render(<MemoryRouter><DashboardWorkBatches date="2026-11-18" batches={[{ ...base, id: 5, periodQuantity: undefined, progress: null, targetQuantity: 0 }] as any} /></MemoryRouter>);
 fireEvent.click(screen.getByRole('button', { name: 'Xem kế hoạch' }));
 fireEvent.click(screen.getByLabelText('Xí nghiệp yêu cầu: Chưa xác định xí nghiệp yêu cầu').querySelector('summary')!);
 fireEvent.click(screen.getByLabelText('Đợt chưa liên kết kế hoạch').querySelector('summary')!);
 expect(screen.getByText('Chưa có dữ liệu')).toBeVisible();
 expect(screen.getByText('Chưa có mục tiêu')).toBeVisible();
});

it('starts compact, searches without accents by location and opens only matching plans; can clear and collapse', () => {
 render(<MemoryRouter><DashboardWorkBatches date="2026-11-18" batches={[
  { ...base, id: 1, plan: { id: 71, title: 'Kế hoạch DP1', requestingEnterprise: { id: 'DP1', name: 'XN Chuối DP1' } } },
  { ...base, id: 2, workLocation: 'Lô B2', plan: { id: 72, title: 'Kế hoạch DP2', requestingEnterprise: { id: 'DP2', name: 'XN Chuối DP2' } } },
 ] as any} /></MemoryRouter>);
 expect(screen.queryByLabelText('Kế hoạch DP1')).toBeNull();
 const search = screen.getByRole('searchbox', { name: 'Tìm kế hoạch và đợt công việc' });
 fireEvent.change(search, { target: { value: 'lo a1' } });
 fireEvent.submit(search.closest('form')!);
 expect(screen.getByLabelText('Kế hoạch DP1')).toBeVisible();
 expect(screen.getByText(/Lô A1 \/ Thửa 3/)).toBeVisible();
 expect(screen.queryByLabelText('Kế hoạch DP2')).toBeNull();
 fireEvent.change(search, { target: { value: 'zz-no-match' } });
 fireEvent.click(screen.getByRole('button', { name: 'Tìm kiếm' }));
 expect(screen.getByText('Không tìm thấy kế hoạch hoặc công việc phù hợp.')).toBeVisible();
 fireEvent.click(screen.getByRole('button', { name: 'Xóa tìm kiếm kế hoạch' }));
 expect(screen.getByLabelText('Kế hoạch DP2')).toBeInTheDocument();
 fireEvent.click(screen.getByRole('button', { name: 'Thu gọn' }));
 expect(screen.queryByLabelText('Kế hoạch DP1')).toBeNull();
});

it('nests separate plans under their requesting enterprise and keeps the executor separate', () => {
 const dp1 = { id: 'DP1', name: 'XN Chuối DP1' }, dp2 = { id: 'DP2', name: 'XN Chuối DP2' };
 render(<MemoryRouter><DashboardWorkBatches date="2026-11-18" batches={[
  { ...base, id: 1, plan: { id: 71, title: 'Kế hoạch 1 DP1', requestingEnterprise: dp1 } },
  { ...base, id: 2, plan: { id: 72, title: 'Kế hoạch 2 DP1', requestingEnterprise: dp1 } },
  { ...base, id: 3, plan: { id: 73, title: 'Kế hoạch 1 DP2', requestingEnterprise: dp2 } },
 ] as any} /></MemoryRouter>);
 fireEvent.click(screen.getByRole('button', { name: 'Xem kế hoạch' }));
 const enterprise = screen.getByLabelText('Xí nghiệp yêu cầu: XN Chuối DP1');
 expect(enterprise).not.toHaveAttribute('open');
 fireEvent.click(enterprise.querySelector('summary')!);
 expect(within(enterprise).getByText('2 kế hoạch/nhóm · 2 công việc')).toBeVisible();
 expect(within(enterprise).getByRole('heading', { name: 'Kế hoạch 1 DP1' })).toBeVisible();
 expect(within(enterprise).getByRole('heading', { name: 'Kế hoạch 2 DP1' })).toBeVisible();
 expect(within(enterprise).queryByLabelText('Kế hoạch 1 DP2')).toBeNull();
 const plan = within(enterprise).getByLabelText('Kế hoạch 2 DP1');
 fireEvent.click(plan.querySelector('summary')!);
 expect(within(plan).getByText('Thực hiện: CGTC DP')).toBeVisible();
 expect(within(plan).getByText('Còn 7 ngày đến hạn')).toBeVisible();
});
it('distinguishes late, due today, remaining, missing deadline/target and quantity reached without claiming closure', () => {
 render(<MemoryRouter><DashboardWorkBatches date="2026-11-18" batches={[
  { ...base, id: 1, title: 'Việc trễ', expectedEndDate: '2026-11-15', daysToDeadline: -3 },
  { ...base, id: 2, title: 'Việc hôm nay', expectedEndDate: '2026-11-18', daysToDeadline: 0 },
  { ...base, id: 3, title: 'Việc còn hạn' },
  { ...base, id: 4, title: 'Việc thiếu hạn', expectedEndDate: null, daysToDeadline: null },
  { ...base, id: 5, title: 'Việc đủ khối lượng', quantity: 20, progress: 100, daysToDeadline: -3 },
  { ...base, id: 6, title: 'Việc thiếu mục tiêu', targetQuantity: 0, progress: null, daysToDeadline: -3 },
 ] as any} /></MemoryRouter>);
 expect(screen.getByText('Toàn phạm vi: 1 công việc trễ hạn')).toBeVisible();
 const search = screen.getByRole('searchbox');
 fireEvent.change(search, { target: { value: 'Việc' } });
 fireEvent.submit(search.closest('form')!);
 const late = within(screen.getByLabelText('Đợt Việc trễ'));
 expect(late.getByText('Trễ 3 ngày')).toBeVisible();
 expect(late.getByText('12 ha')).toBeVisible();
 expect(late.getByText(/Từ 1\/11\/2026 đến 15\/11\/2026/)).toBeVisible();
 expect(screen.getByText('Đến hạn hôm nay')).toBeVisible();
 expect(screen.getByText('Còn 7 ngày đến hạn')).toBeVisible();
 expect(screen.getByText('Chưa có hạn kết thúc')).toBeVisible();
 expect(screen.getByText('Đủ khối lượng · Chưa đóng đợt')).toBeVisible();
 expect(screen.getByText('Đã qua hạn 3 ngày · Chưa có mục tiêu')).toBeVisible();
 expect(screen.getByText(/Chưa đủ hạn kết thúc/)).toBeVisible();
});
