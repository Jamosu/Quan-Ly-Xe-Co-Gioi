import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

it.each([
  [false, '', '/api'],
  [false, 'https://example.com/api', 'https://example.com/api'],
  [true, '', 'https://backend-qlxcg.onrender.com/api'],
  [true, '/api', '/api'],
])('resolves the API URL with production=%s and override=%s', async (production, override, expected) => {
  vi.stubEnv('PROD', production);
  vi.stubEnv('VITE_API_URL', override);
  const { API_BASE_URL, apiClient } = await import('./client');
  expect(API_BASE_URL).toBe(expected);
  expect(apiClient.defaults.baseURL).toBe(expected);
});
