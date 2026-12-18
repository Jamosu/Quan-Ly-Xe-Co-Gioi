import { afterEach, expect, it } from 'vitest';
import { apiClient } from './client';
import { useAppStore } from '../store/useAppStore';

afterEach(() => useAppStore.setState({ selectedKLH: 'ALL', selectedRegion: 'ALL', selectedManagementUnit: 'ALL' }));
it('sends the main scope to lists and Excel jobs, while leaving writes, auth and reference pickers unchanged', async () => {
  useAppStore.setState({ selectedKLH: 'SNOUL', selectedRegion: 'AD', selectedManagementUnit: '14' });
  const configs: any[] = [];
  const adapter = async (config: any) => { configs.push(config); return { data: {}, status: 200, statusText: 'OK', headers: {}, config }; };
  for (const [method, url, params] of [
    ['get', '/fleet-work/assignments', {}], ['get', '/daily-reports', {}],
    ['post', '/dashboard/dispatch-report/exports', {}], ['post', '/daily-reports', {}],
    ['get', '/auth/me', {}], ['get', '/catalogs', { headerScope: 'reference' }],
  ] as const) await apiClient.request({ method, url, params, adapter });
  for (const config of configs.slice(0, 3)) expect(config.headers.get('X-Fleet-Complex')).toBe('SNOUL');
  for (const config of configs.slice(3)) expect(config.headers.get('X-Fleet-Complex')).toBeUndefined();
  expect(configs[0].headers.get('X-Fleet-Unit')).toBe('14');
  for (const config of configs.slice(3)) expect(config.headers.get('X-Fleet-Unit')).toBeUndefined();
  expect(configs[0].headers.get('X-Fleet-Region')).toBe('AD');
  expect(configs[5].params.headerScope).toBeUndefined();
});
