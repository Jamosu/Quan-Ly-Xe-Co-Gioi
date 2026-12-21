import { FleetDocuments } from './FleetDocuments';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { VehicleFuelHistory } from './VehicleFuelHistory';
import { apiClient } from '../../api/client';
vi.mock('../../api/client', () => ({ apiClient: { get: vi.fn() } }));
afterEach(cleanup);
it('shows previous and new fuel rates, actor, reason and attached proof in read-only details', async () => {
 vi.mocked(apiClient.get).mockResolvedValue({ data: { data: [{ id: 3, createdAt: '2026-11-12T01:00:00Z', actor: { fullName: 'Chuyên viên', username: 'a03' }, reason: 'Kiểm tra thực tế', oldValue: { hour: 17, km: null }, newValue: { hour: 18, km: 0, document: { name: 'Bien-ban.pdf' } } }] } });
 render(<VehicleFuelHistory vehicleId={7} />);
 expect(await screen.findByText('Theo giờ: 17 → 18 lít/giờ')).toBeVisible();
 expect(screen.getByText('Theo km: Không áp dụng → 0 lít/km')).toBeVisible();
 expect(screen.getByRole('button', { name: 'Minh chứng: Bien-ban.pdf' })).toBeVisible();
 expect(screen.queryByRole('textbox')).toBeNull();
 expect(apiClient.get).toHaveBeenCalledWith('/vehicles/7/fuel-history');
});

it('opens Drive evidence directly from the scoped history while keeping file evidence supported', async () => {
 vi.mocked(apiClient.get).mockResolvedValue({ data: { data: [{ id: 4, createdAt: '2026-11-13T01:00:00Z', actor: { fullName: 'A03', username: 'a03' }, reason: 'Kiểm tra', oldValue: { hour: 17 }, newValue: { hour: 18, document: { name: 'Biên bản trực tuyến', url: 'https://drive.google.com/file/d/test/view' } } }] } });
 render(<VehicleFuelHistory vehicleId={7} />);
 const link = await screen.findByRole('link', { name: 'Mở biên bản' });
 expect(link).toHaveAttribute('target', '_blank');
 expect(link).toHaveAttribute('href', 'https://drive.google.com/file/d/test/view');
 expect(link).toHaveAttribute('rel', 'noopener noreferrer');
});

it('renders shared Drive evidence as an external link and uploaded evidence as a download', () => {
 const base = { uploaderName: 'A03', uploaderCode: 'A03', createdAt: '2026-11-13T00:00:00Z', size: 0 };
 render(<FleetDocuments path="/fleet-transfers/1/documents" documents={[{ ...base, id: 1, filename: 'Biên bản trên Drive', externalUrl: 'https://drive.google.com/file/d/test/view' }, { ...base, id: 2, filename: 'Bien-ban.pdf', size: 20 }]} />);
 expect(screen.getByRole('link', { name: 'Mở tài liệu Biên bản trên Drive' })).toHaveAttribute('rel', 'noopener noreferrer');
 expect(screen.getByRole('button', { name: 'Tải xuống Bien-ban.pdf' })).toBeVisible();
 expect(screen.queryByRole('button', { name: 'Tải xuống Biên bản trên Drive' })).toBeNull();
});
