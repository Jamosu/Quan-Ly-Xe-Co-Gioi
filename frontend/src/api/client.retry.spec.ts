import { AxiosError, type AxiosAdapter } from 'axios';
import { afterEach, expect, it, vi } from 'vitest';
import { apiClient } from './client';

afterEach(() => { vi.useRealTimers(); });
const offline: AxiosAdapter = async config => { throw new AxiosError('Network Error', 'ERR_NETWORK', config); };

it('does not clear a valid Fleet tab session when a separate Workplace exchange fails', async () => {
  const key = 'thaco_agri_jwt_token';
  const adapter: AxiosAdapter = async config => {
    throw new AxiosError('Unauthorized', 'ERR_BAD_REQUEST', config, undefined, {
      status: 401, statusText: 'Unauthorized', config, headers: {}, data: { error: { code: 'SSO_INVALID' } },
    });
  };
  try {
    sessionStorage.setItem(key, 'existing-test-session');
    await expect(apiClient.post('/auth/sso', {}, { adapter })).rejects.toBeDefined();
    expect(sessionStorage.getItem(key)).toBe('existing-test-session');
  } finally { sessionStorage.removeItem(key); }
});

it.each(['post', 'patch', 'put', 'delete'])('never replays %s after a lost response', async method => {
  const adapter = vi.fn(offline);
  await expect(apiClient.request({ url: '/test', method, adapter })).rejects.toBeDefined();
  expect(adapter).toHaveBeenCalledTimes(1);
});
it('still recovers a read after a temporary network error', async () => {
  vi.useFakeTimers();
  const adapter = vi.fn(offline).mockImplementationOnce(offline).mockImplementationOnce(async config =>
    ({ status: 200, statusText: 'OK', config, data: { ready: true }, headers: {} }));
  const read = apiClient.get('/test', { adapter });
  await vi.advanceTimersByTimeAsync(650);
  expect((await read).data.ready).toBe(true);
  expect(adapter).toHaveBeenCalledTimes(2);
});

it('does not replay a delayed read after the signed-in account changes', async () => {
  vi.useFakeTimers();
  const adapter = vi.fn(offline);
  const key = 'thaco_agri_jwt_token';
  try {
    sessionStorage.setItem(key, 'first-test-session');
    const rejected = expect(apiClient.get('/test', { adapter })).rejects.toBeDefined();
    await vi.advanceTimersByTimeAsync(100);
    expect(adapter).toHaveBeenCalledTimes(1);
    sessionStorage.setItem(key, 'second-test-session');
    await vi.advanceTimersByTimeAsync(2000);
    await rejected;
    expect(adapter).toHaveBeenCalledTimes(1);
  } finally { sessionStorage.removeItem(key); }
});
