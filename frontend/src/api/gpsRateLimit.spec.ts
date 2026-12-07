import { AxiosError, AxiosHeaders } from 'axios';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { apiClient } from './client';
import { useAppStore } from '../store/useAppStore';

const originalAdapter = apiClient.defaults.adapter;
beforeEach(() => { useAppStore.setState({ headerAlert: null }); });
afterEach(() => { apiClient.defaults.adapter = originalAdapter; useAppStore.setState({ headerAlert: null }); });

function rejectResponse(providerLimit: boolean) {
  apiClient.defaults.adapter = async config => {
    throw new AxiosError('Request failed', 'ERR_BAD_RESPONSE', config, undefined, { config, status: 503, statusText: 'Service Unavailable', headers: new AxiosHeaders(), data: { message: 'Tracksolid đang giới hạn yêu cầu (mã 1006). Hệ thống sẽ tự thử lại.', error: providerLimit ? { code: 'TRACKSOLID_RATE_LIMIT', retryAfterMs: 60000 } : null } });
  };
}

it('keeps a known GPS provider limit local while rejecting the response so the page still displays it', async () => {
  rejectResponse(true);
  useAppStore.setState({ headerAlert: { type: 'error', message: 'Đang chờ cập nhật dữ liệu GPS.', source: 'gps-rate-limit' } });
  await expect(apiClient.get('/gps/geofences')).rejects.toMatchObject({ response: { status: 503 } });
  expect(useAppStore.getState().headerAlert).toBeNull();
});

it('preserves unrelated header errors during a GPS cooldown', async () => {
  rejectResponse(true);
  useAppStore.setState({ headerAlert: { type: 'error', message: 'Lỗi dữ liệu khác' } });
  await expect(apiClient.get('/gps/geofences')).rejects.toBeDefined();
  expect(useAppStore.getState().headerAlert?.message).toBe('Lỗi dữ liệu khác');
});

it('clears an old GPS limit banner after a successful GPS response', async () => {
  apiClient.defaults.adapter = async config => ({ config, status: 200, statusText: 'OK', headers: new AxiosHeaders(), data: { data: { error: null } } });
  useAppStore.setState({ headerAlert: { type: 'error', message: 'Đang chờ cập nhật dữ liệu GPS.', source: 'gps-rate-limit' } });
  await apiClient.get('/gps/live');
  expect(useAppStore.getState().headerAlert).toBeNull();
});

it.each([['/gps/geofences', 'get', false], ['/vehicles', 'get', true], ['/gps/geofences', 'post', true]])('still reports actual failures for %s %s', async (url, method, structuredLimit) => {
  rejectResponse(structuredLimit);
  await expect(apiClient.request({ url, method })).rejects.toBeDefined();
  expect(useAppStore.getState().headerAlert?.message).toMatch(/dữ liệu GPS/);
  expect(useAppStore.getState().headerAlert?.message).not.toMatch(/HTTP_503|Tracksolid|1006/);
});
