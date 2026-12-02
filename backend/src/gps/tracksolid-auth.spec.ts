import { TracksolidClient, TracksolidRateLimitError, tracksolidSign } from './tracksolid.client';

const credentials = { TRACKSOLID_USER_ID: 'account', TRACKSOLID_USER_PWD_MD5: 'A'.repeat(32), TRACKSOLID_APP_KEY: 'app', TRACKSOLID_APP_SECRET: 'private-secret' };
const originalFetch = global.fetch;
beforeEach(() => jest.useFakeTimers().setSystemTime(new Date('2026-10-21T00:00:00Z')));
afterEach(() => { global.fetch = originalFetch; jest.useRealTimers(); });
const client = () => new TracksolidClient({ get: (key: string) => credentials[key] } as never);
async function complete<T>(request: Promise<T>) {
  const outcome = request.then(value => ({ value }), error => ({ error }));
  await jest.advanceTimersByTimeAsync(30000);
  const result = await outcome;
  if ('error' in result) throw result.error;
  return result.value;
}
function respond(handler: (body: URLSearchParams) => object) {
  const calls: URLSearchParams[] = [];
  global.fetch = jest.fn(async (_url, options) => {
    const body = options!.body as URLSearchParams; calls.push(body);
    return { ok: true, status: 200, json: async () => handler(body) } as Response;
  });
  return calls;
}
const token = { accessToken: 'access-original', refreshToken: 'refresh-original', expiresIn: '120' };

it('uses the PDF common parameters, UTC timestamp, lowercase password MD5 and unescaped signed values', async () => {
  const calls = respond(body => ({ code: 0, result: body.get('method') === 'jimi.oauth.token.get' ? token : [] }));
  await complete(client().locations(['123456789012345', '123456789012346']));
  const auth = calls[0], location = calls[1];
  expect(auth.get('user_pwd_md5')).toBe('a'.repeat(32));
  expect(auth.get('expires_in')).toBe('7200');
  expect(auth.get('timestamp')).toBe('2026-10-21 00:00:00');
  expect(location.get('method')).toBe('jimi.user.device.location.list');
  expect(location.get('target')).toBe('account');
  expect(location.get('imeis')).toBeNull();
  expect(location.get('access_token')).toBe(token.accessToken);
  expect(location.get('map_type')).toBeNull();
  for (const body of calls) {
    expect(body.get('v')).toBe('1.0'); expect(body.get('format')).toBe('json'); expect(body.get('sign_method')).toBe('md5');
    expect(body.get('sign')).toBe(tracksolidSign(Object.fromEntries(body.entries()), credentials.TRACKSOLID_APP_SECRET));
  }
});

it('refreshes an expired cached token using exactly the PDF refresh fields without logging in again', async () => {
  const calls = respond(body => ({ code: 0, result: body.get('method') === 'jimi.oauth.token.get' ? token : body.get('method') === 'jimi.oauth.token.refresh' ? { ...token, accessToken: 'access-new', refreshToken: 'refresh-new', expiresIn: '7200' } : [] }));
  const provider = client();
  await complete(provider.listDevices());
  await jest.advanceTimersByTimeAsync(90000);
  await complete(provider.listDevices());
  const refresh = calls.find(body => body.get('method') === 'jimi.oauth.token.refresh')!;
  expect(refresh.get('access_token')).toBe(token.accessToken);
  expect(refresh.get('refresh_token')).toBe(token.refreshToken);
  expect(refresh.get('expires_in')).toBe('7200');
  expect(refresh.has('user_pwd_md5')).toBe(false);
  expect(calls.filter(body => body.get('method') === 'jimi.oauth.token.get')).toHaveLength(1);
  expect(calls[calls.length - 1]?.get('access_token')).toBe('access-new');
});

it('coalesces concurrent invalid-token responses into one refresh, then retries each data request once', async () => {
  const calls = respond(body => {
    const method = body.get('method');
    if (method === 'jimi.oauth.token.get') return { code: 0, result: { ...token, expiresIn: 7200 } };
    if (method === 'jimi.oauth.token.refresh') return { code: 0, result: { ...token, accessToken: 'access-new', expiresIn: 7200 } };
    if (method !== 'jimi.user.device.list' && body.get('access_token') === token.accessToken) return { code: 1004 };
    return { code: 0, result: [] };
  });
  const provider = client(); await complete(provider.listDevices());
  await complete(Promise.all([provider.locations(['123456789012345']), provider.track('123456789012345', '2026-10-20 00:00:00', '2026-10-20 01:00:00')]));
  expect(calls.filter(body => body.get('method') === 'jimi.oauth.token.refresh')).toHaveLength(1);
  for (const method of ['jimi.user.device.location.list', 'jimi.device.track.list']) {
    expect(calls.filter(body => body.get('method') === method).map(body => body.get('access_token'))).toEqual(['access-original', 'access-new']);
  }
});

it('obtains a new login only when the refresh token is itself rejected as invalid', async () => {
  let logins = 0;
  const calls = respond(body => {
    if (body.get('method') === 'jimi.oauth.token.get') return { code: 0, result: { ...token, accessToken: ++logins === 1 ? token.accessToken : 'login-new' } };
    return body.get('method') === 'jimi.oauth.token.refresh' ? { code: 1004 } : { code: 0, result: [] };
  });
  const provider = client(); await complete(provider.listDevices());
  await jest.advanceTimersByTimeAsync(90000);
  await complete(provider.listDevices());
  expect(logins).toBe(2);
  expect(calls.filter(body => body.get('method') === 'jimi.oauth.token.refresh')).toHaveLength(1);
  expect(calls[calls.length - 1]?.get('access_token')).toBe('login-new');
});

it('stops after one data retry when the provider still rejects the new token', async () => {
  const calls = respond(body => body.get('method') === 'jimi.oauth.token.get' ? { code: 0, result: { accessToken: 'token', expiresIn: 7200 } } : { code: 1004 });
  await expect(complete(client().listDevices())).rejects.toThrow('không còn hiệu lực');
  expect(calls.filter(body => body.get('method') === 'jimi.oauth.token.get')).toHaveLength(2);
  expect(calls.filter(body => body.get('method') === 'jimi.user.device.list')).toHaveLength(2);
});

it('identifies the observed daily-frequency rejection and never refreshes or logs in to bypass it', async () => {
  const calls = respond(body => body.get('method') === 'jimi.oauth.token.get' ? { code: 0, result: { ...token, expiresIn: 7200 } } : body.get('method') === 'jimi.user.device.location.list' ? { code: 1006, message: '非法访问,当天请求频率过高!' } : { code: 0, result: [] });
  const provider = client(); await complete(provider.listDevices());
  const error = await complete(provider.locations(['123456789012345'])).catch(value => value);
  expect(error).toBeInstanceOf(TracksolidRateLimitError);
  expect(error.getResponse()).toMatchObject({ code: 'TRACKSOLID_RATE_LIMIT', providerCode: '1006', limitScope: 'DAY' });
  expect(error.message).toContain('trong ngày');
  await expect(provider.locations(['123456789012345'])).rejects.toMatchObject({ method: 'jimi.user.device.location.list', limitScope: 'DAY' });
  expect(calls.map(body => body.get('method'))).toEqual(['jimi.oauth.token.get', 'jimi.user.device.list', 'jimi.user.device.location.list']);
});
