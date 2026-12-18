import React from 'react';
import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ContractorRentalHistory } from './ContractorRentalHistory';
import { apiClient } from '../../api/client';

vi.mock('../../api/client', () => ({ apiClient: { get: vi.fn() } }));
it('shows recorded rental activity and reports a failed request without showing another contractor history', async () => {
  vi.mocked(apiClient.get).mockResolvedValueOnce({ data: { data: [{ id: 1, action: 'RENTAL_CREATE', assetCode: 'MAY-01', createdAt: '2026-10-22T00:00:00Z', actor: { fullName: 'Người tạo' }, rental: { rentalContractNumber: 'HD-01', rentalStartDate: '2026-10-01', rentalEndDate: '2026-12-31' } }] } } as any);
  const view = render(<ContractorRentalHistory name="Nhà thầu A" />);
  expect(await screen.findByText(/Tạo hồ sơ thuê · MAY-01/)).toBeVisible();
  expect(screen.getByText(/HĐ: HD-01/)).toBeVisible();
  vi.mocked(apiClient.get).mockRejectedValueOnce(new Error('Forbidden'));
  view.rerender(<ContractorRentalHistory name="Nhà thầu B" />);
  expect(screen.queryByText(/HD-01/)).toBeNull();
  expect(await screen.findByRole('alert')).toHaveTextContent('Không tải được lịch sử');
});
