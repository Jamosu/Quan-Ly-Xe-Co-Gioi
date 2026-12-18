import { TracksolidClient, TracksolidRateLimitError } from './tracksolid.client';
import { tracksolidDeviceFields, tracksolidFields, tracksolidLocationFields } from './tracksolid-fields';
import { normalizeLocation } from './gps.utils';

const credentials = { TRACKSOLID_USER_ID: 'test', TRACKSOLID_USER_PWD_MD5: '0'.repeat(32), TRACKSOLID_APP_KEY: 'key', TRACKSOLID_APP_SECRET: 'secret' };
const originalFetch = global.fetch;
afterEach(() => { global.fetch = originalFetch; jest.useRealTimers(); });

it('preserves provider business fields, casing, zeros and nested sensors, without forwarding credentials', () => {
  expect(tracksolidFields({ imei: '123', reMark: 'Nguồn', driverPhone: '0123', status: 0, access_token: 'private', app_secret: 'private' }, tracksolidDeviceFields)).toEqual({ imei: '123', reMark: 'Nguồn', driverPhone: '0123', status: 0 });
  const source = { imei: '123', locDesc: null, speed: 0, humidity: 0, sensorHumTemList: [{ temperature: 25 }], confidence: false, access_token: 'private' };
  const fields = tracksolidFields(source, tracksolidLocationFields);
  expect(fields).toMatchObject({ locDesc: null, speed: 0, humidity: 0, sensorHumTemList: [{ temperature: 25 }], confidence: false });
  expect(normalizeLocation(source).source).toEqual(fields);
  expect(fields).not.toHaveProperty('access_token');
});

it.each([[undefined, 60000], ['0', 60000], ['-1', 60000], ['garbage', 60000], ['1000', 60000], ['5000', 60000], ['20000', 60000], ['30000', 30000], ['45000', 45000], ['60000', 60000], ['120000', 120000]])('defaults to sixty seconds and accepts supported intervals for configuration %s', (value, expected) => {
  const client = new TracksolidClient({ get: (key: string) => key === 'TRACKSOLID_POLL_INTERVAL_MS' ? value : credentials[key] } as never);
  expect(client.pollIntervalMs).toBe(expected);
});

it.each(['1005', '1006', '429'])('honors cooldown for provider limit %s without repeatedly calling it', async code => {
  jest.useFakeTimers().setSystemTime(new Date('2026-10-21T00:00:00Z'));
  global.fetch = jest.fn().mockResolvedValueOnce({ status: code === '429' ? 429 : 200, ok: code !== '429', headers: new Headers({ 'Retry-After': '90' }), json: async () => { if (code === '429') throw new Error('not JSON'); return { code }; } });
  const client = new TracksolidClient({ get: (key: string) => credentials[key] } as never);
  await expect(client.listDevices()).rejects.toBeInstanceOf(TracksolidRateLimitError);
  await expect(client.listDevices()).rejects.toMatchObject({ retryAfterMs: 90000 });
  expect(global.fetch).toHaveBeenCalledTimes(1);
  jest.advanceTimersByTime(90000);
  (global.fetch as jest.Mock).mockResolvedValue({ ok: true, json: async () => ({ code: 0, result: { accessToken: 'token', expiresIn: 7200 } }) });
  await client.locations([]);
  // An actual request is permitted again after the cooldown.
  const recovered = expect(client.listDevices()).rejects.toThrow('Danh sách thiết bị');
  await jest.advanceTimersByTimeAsync(5000);
  await recovered;
  expect(global.fetch).toHaveBeenCalledTimes(3);
});

it('serializes token, location and history calls with a five-second gap across concurrent consumers', async () => {
  jest.useFakeTimers().setSystemTime(new Date('2026-10-21T00:00:00Z'));
  const calls: { method: string; time: number }[] = [];
  let inflight = 0, maximumInflight = 0;
  global.fetch = jest.fn(async (_url, options) => {
    const method = (options!.body as URLSearchParams).get('method')!;
    calls.push({ method, time: Date.now() });
    maximumInflight = Math.max(maximumInflight, ++inflight);
    await new Promise(resolve => setTimeout(resolve, 100)); inflight--;
    return { ok: true, json: async () => ({ code: 0, result: method === 'jimi.oauth.token.get' ? { accessToken: 'token', expiresIn: 7200 } : [] }) } as Response;
  });
  const client = new TracksolidClient({ get: (key: string) => credentials[key] } as never);
  const requests = Promise.all([client.locations(['123456789012345']), client.track('123456789012345', '2026-10-20 00:00:00', '2026-10-20 01:00:00')]);
  await jest.advanceTimersByTimeAsync(15000); await requests;
  expect(calls.map(call => call.time - calls[0].time)).toEqual([0, 5000, 10000]);
  expect(calls.filter(call => call.method === 'jimi.oauth.token.get')).toHaveLength(1);
  expect(maximumInflight).toBe(1);
});

it('returns structured cooldown details and stops queued requests from reaching the provider after rejection', async () => {
  jest.useFakeTimers();
  global.fetch = jest.fn().mockResolvedValue({ status: 200, ok: true, json: async () => ({ code: 1006 }) });
  const client = new TracksolidClient({ get: (key: string) => credentials[key] } as never);
  const errors = await Promise.all([client.locations(['123456789012345']).catch(error => error), client.track('123456789012345', '2026-10-20 00:00:00', '2026-10-20 01:00:00').catch(error => error)]);
  expect(global.fetch).toHaveBeenCalledTimes(1);
  for (const error of errors) expect(error.getResponse()).toMatchObject({ code: 'TRACKSOLID_RATE_LIMIT', retryAfterMs: 60000 });
});

it('backs off repeated provider rejections and resets only when that method recovers', async () => {
  jest.useFakeTimers();
  global.fetch = jest.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ code: 1006 }) });
  const client = new TracksolidClient({ get: (key: string) => credentials[key] } as never);
  await expect(client.listDevices()).rejects.toMatchObject({ retryAfterMs: 60000 });
  await jest.advanceTimersByTimeAsync(60000);
  await expect(client.listDevices()).rejects.toMatchObject({ retryAfterMs: 120000 });
  await expect(client.listDevices()).rejects.toMatchObject({ retryAfterMs: 120000 });
  expect(global.fetch).toHaveBeenCalledTimes(2);
  await jest.advanceTimersByTimeAsync(120000);
  (global.fetch as jest.Mock).mockImplementation(async (_url, options) => ({ ok: true, json: async () => ({ code: 0, result: (options.body as URLSearchParams).get('method') === 'jimi.oauth.token.get' ? { accessToken: 'token', expiresIn: 7200 } : [] }) }));
  const recovery = client.listDevices();
  await jest.advanceTimersByTimeAsync(5000); await recovery;
  (global.fetch as jest.Mock).mockResolvedValue({ ok: true, status: 200, json: async () => ({ code: 1006 }) });
  const rejection = expect(client.locations(['123456789012345'])).rejects.toMatchObject({ retryAfterMs: 60000 });
  await jest.advanceTimersByTimeAsync(5000); await rejection;
});
