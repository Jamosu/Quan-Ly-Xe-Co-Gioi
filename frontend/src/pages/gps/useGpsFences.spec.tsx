import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { gpsApi, GpsFence } from '../../api/gpsApi';
import { useGpsFences } from './useGpsFences';

vi.mock('../../api/gpsApi', () => ({ gpsApi: { fences: vi.fn() } }));
afterEach(() => { vi.useRealTimers(); vi.resetAllMocks(); });

it('keeps local fences on a backend failure, retries from the shared header and clears old scope', async () => {
  vi.useFakeTimers();
  const fence: GpsFence = { id: 'source-zone', name: 'Vùng nguồn', type: 'circle', points: [{ lat: 13, lng: 106 }], radius: 200, description: '', alerts: [], vehicles: [], canDelete: false };
  vi.mocked(gpsApi.fences).mockResolvedValueOnce([fence]).mockRejectedValueOnce(new Error('backend unavailable')).mockResolvedValue([]);
  const view = renderHook(({ scope }) => useGpsFences(scope, 'ALL'), { initialProps: { scope: 'KOUN_MOM' } });
  await act(async () => { await vi.advanceTimersByTimeAsync(0); });
  expect(view.result.current.fences).toEqual([fence]);
  await act(async () => { await vi.advanceTimersByTimeAsync(60000); });
  expect(view.result.current.fences).toEqual([fence]);
  expect(view.result.current.error).toContain('nội bộ');
  expect(view.result.current.error).not.toContain('Tracksolid');
  await act(async () => { window.dispatchEvent(new Event('thaco_refresh_current_page')); await vi.advanceTimersByTimeAsync(0); });
  expect(gpsApi.fences).toHaveBeenCalledTimes(3);
  expect(view.result.current.error).toBe('');
  expect(view.result.current.fences).toEqual([]);
  view.rerender({ scope: 'SNOUL' });
  expect(view.result.current.fences).toEqual([]);
  await act(async () => { await vi.advanceTimersByTimeAsync(0); });
  expect(gpsApi.fences).toHaveBeenLastCalledWith('SNOUL', 'ALL');
  view.unmount();
  await act(async () => { await vi.advanceTimersByTimeAsync(120000); });
  expect(gpsApi.fences).toHaveBeenCalledTimes(4);
});
