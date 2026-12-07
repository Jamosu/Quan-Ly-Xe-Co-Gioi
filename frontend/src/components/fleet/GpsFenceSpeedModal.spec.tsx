import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { gpsApi, GpsFence } from '../../api/gpsApi';
import { GpsFenceSpeedModal } from './GpsFenceSpeedModal';

vi.mock('../../api/gpsApi', () => ({ gpsApi: { saveFenceSpeed: vi.fn() } }));
afterEach(() => { vi.clearAllMocks(); });
const fence = { id: 'zone', name: 'Vùng 1', vehicles: [] } as unknown as GpsFence;
it('starts without invented limits, validates both thresholds and sends explicit null to disable one', async () => {
  const saved = vi.fn(); vi.mocked(gpsApi.saveFenceSpeed).mockResolvedValue();
  render(<GpsFenceSpeedModal fence={fence} onClose={vi.fn()} onSaved={saved} />);
  expect(screen.getByLabelText('Tốc độ tối thiểu')).toHaveValue(null);
  expect(screen.getByLabelText('Tốc độ tối đa')).toHaveValue(null);
  fireEvent.change(screen.getByLabelText('Tốc độ tối thiểu'), { target: { value: '40' } });
  fireEvent.change(screen.getByLabelText('Tốc độ tối đa'), { target: { value: '30' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu giới hạn' }));
  expect(screen.getByRole('alert')).toHaveTextContent('giới hạn dưới phải nhỏ hơn');
  expect(gpsApi.saveFenceSpeed).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Tốc độ tối thiểu'), { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu giới hạn' }));
  await waitFor(() => expect(gpsApi.saveFenceSpeed).toHaveBeenCalledWith('zone', { minSpeedKmH: null, maxSpeedKmH: 30 }));
  expect(saved).toHaveBeenCalledOnce();
});
it('keeps a failed save open without claiming that Tracksolid settings changed', async () => {
  vi.mocked(gpsApi.saveFenceSpeed).mockRejectedValue(new Error('offline'));
  const saved = vi.fn(); render(<GpsFenceSpeedModal fence={fence} onClose={vi.fn()} onSaved={saved} />);
  fireEvent.click(screen.getByRole('button', { name: 'Lưu giới hạn' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Không lưu được giới hạn');
  expect(saved).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Lưu giới hạn' })).toBeEnabled();
});
