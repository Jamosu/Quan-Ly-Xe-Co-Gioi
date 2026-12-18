import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { catalogsApi } from './catalogsApi';
import { apiClient } from './client';
import { useAppStore } from '../store/useAppStore';

beforeEach(() => localStorage.clear());
afterEach(() => { vi.restoreAllMocks(); localStorage.clear(); useAppStore.setState({ headerAlert: null }); });

it('preserves an empty database response instead of reviving old browser rows', async () => {
  localStorage.setItem('thaco_agri_catalogs_companies', JSON.stringify([{ id: 999, name: 'Old demo' }]));
  vi.spyOn(apiClient, 'get').mockResolvedValue({ data: { data: [] } });
  expect(await catalogsApi.getCompanies()).toEqual([]);
  expect(JSON.parse(localStorage.getItem('thaco_agri_catalogs_companies')!)).toEqual([]);
});

it.each(['offline', 'malformed'])('shows an error and no cached catalog rows when %s', async mode => {
  localStorage.setItem('thaco_agri_catalogs_regions', JSON.stringify([{ id: 'DEMO' }]));
  const get = vi.spyOn(apiClient, 'get');
  if (mode === 'offline') get.mockRejectedValue(new Error('offline'));
  else get.mockResolvedValue({ data: { data: {} } });
  expect(await catalogsApi.getCatalogs('REGION', 'catalogs_regions')).toEqual([]);
  expect(useAppStore.getState().headerAlert?.type).toBe('error');
});

it('uses the saved company ID and values returned by the server', async () => {
  const saved = { id: 42, code: 'REAL', name: 'Database company' };
  vi.spyOn(apiClient, 'post').mockResolvedValue({ data: { data: saved } });
  expect(await catalogsApi.saveCompany({ code: 'REAL', name: 'Input' }, [])).toEqual([saved]);
});

it('does not update browser data when saving fails', async () => {
  vi.spyOn(apiClient, 'post').mockRejectedValue(new Error('denied'));
  await expect(catalogsApi.saveCompany({ code: 'REAL' }, [])).rejects.toThrow('denied');
  expect(localStorage.getItem('thaco_agri_catalogs_companies')).toBeNull();
});
