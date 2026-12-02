import { afterEach, expect, it, vi } from 'vitest';
import { apiClient } from './client';

afterEach(() => { localStorage.clear(); vi.restoreAllMocks(); });

it('notifies other tabs only after a successful catalog mutation', async () => {
  const adapter = async (config: any) => ({ data: {}, status: 200, statusText: 'OK', headers: {}, config });
  await apiClient.get('/vehicle-types', { adapter });
  expect(localStorage.getItem('thaco_fleet_catalog_changed')).toBeNull();
  await apiClient.post('/catalogs', { type: 'VEHICLE_GROUP' }, { adapter });
  const revision = localStorage.getItem('thaco_fleet_catalog_changed');
  expect(revision).toBeTruthy();
  await apiClient.patch('/vehicle-types/42', { name: 'Tên mới' }, { adapter });
  expect(localStorage.getItem('thaco_fleet_catalog_changed')).not.toBe(revision);
  await apiClient.post('/vehicles', {}, { adapter });
  const unchanged = localStorage.getItem('thaco_fleet_catalog_changed');
  await expect(apiClient.post('/catalogs', {}, { adapter: async () => { throw new Error('Rejected mutation'); } })).rejects.toThrow();
  expect(localStorage.getItem('thaco_fleet_catalog_changed')).toBe(unchanged);
});

it('reloads the current page when another tab changes a catalog', () => {
  const refreshed = vi.fn();
  window.addEventListener('thaco_refresh_current_page', refreshed);
  window.dispatchEvent(new StorageEvent('storage', { key: 'unrelated', newValue: '1' }));
  expect(refreshed).not.toHaveBeenCalled();
  window.dispatchEvent(new StorageEvent('storage', { key: 'thaco_fleet_catalog_changed', newValue: '2' }));
  expect(refreshed).toHaveBeenCalledTimes(1);
  window.removeEventListener('thaco_refresh_current_page', refreshed);
});
