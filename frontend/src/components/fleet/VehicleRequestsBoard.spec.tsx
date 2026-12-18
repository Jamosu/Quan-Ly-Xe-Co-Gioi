import { fireEvent, render, screen } from '@testing-library/react';
import { VehicleRequestsBoard } from './VehicleRequestsBoard';
import { VehicleRequest } from '../../api/allocationWorkflowApi';

it('keeps approved and unmet requests under consideration until actual fulfillment', () => {
  const records = ['SUBMITTED', 'SEEN', 'CONSIDERING', 'APPROVED', 'UNMET', 'FULFILLED'].map((stage, id) => ({ id: id + 1, stage, quantity: 1, managementUnit: { name: 'XN thử' }, vehicleType: { name: 'Máy đào' }, purpose: 'Đào đất', reason: 'Thiếu xe', startAt: '2026-11-10', endAt: '2026-11-11', createdAt: '2026-11-10' } as VehicleRequest));
  const open = vi.fn();
  render(<VehicleRequestsBoard records={records} columns={[]} onOpen={open} />);
  expect(screen.getByRole('button', { name: 'Danh sách' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('table')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Kanban' }));
  expect(screen.getByRole('region', { name: 'Giai đoạn Đang xem xét' })).toHaveTextContent('YC-4');
  expect(screen.getByRole('region', { name: 'Giai đoạn Đang xem xét' })).toHaveTextContent('YC-5');
  expect(screen.getByRole('region', { name: 'Giai đoạn Hoàn thành' })).toHaveTextContent('YC-6');
  fireEvent.change(screen.getByLabelText('Tìm yêu cầu bổ sung xe'), { target: { value: 'YC-6' } });
  expect(screen.queryByText('YC-4')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /YC-6/ }));
  expect(open).toHaveBeenCalledWith(records[5]);
});
