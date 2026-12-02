import { AxiosHeaders, type AxiosAdapter, type InternalAxiosRequestConfig } from 'axios';
import { afterEach, expect, it, vi } from 'vitest';
import { cachedGetAdapter } from './cachedGetAdapter';

afterEach(() => { vi.useRealTimers(); });
const config = (extra: Partial<InternalAxiosRequestConfig> = {}): InternalAxiosRequestConfig => ({ method: 'get', url: '/vehicles', headers: new AxiosHeaders({ Authorization: 'Bearer user-1' }), ...extra });
const response = (request: InternalAxiosRequestConfig, value = 1) => ({ config: request, status: 200, statusText: 'OK', headers: new AxiosHeaders(), data: { value } });
const uri = (request: InternalAxiosRequestConfig) => `${request.url}?${new URLSearchParams(request.params)}`;

it('never reuses one header scope response for another scope at the same URL', async () => {
  const network = vi.fn(async request => response(request, request.headers.get('X-Fleet-Complex') === 'SNOUL' ? 2 : 1));
  const cache = cachedGetAdapter(network, uri);
  const request = (complex: string) => config({ headers: new AxiosHeaders({ Authorization: 'Bearer user-1', 'X-Fleet-Complex': complex, 'X-Fleet-Region': 'AD' }) });
  expect((await cache.adapter(request('KOUN_MOM'))).data.value).toBe(1);
  expect((await cache.adapter(request('SNOUL'))).data.value).toBe(2);
  expect((await cache.adapter(request('KOUN_MOM'))).data.value).toBe(1);
  expect(network).toHaveBeenCalledTimes(2);
});

it('coalesces concurrent reads and reuses fresh results without changing caller configuration', async () => {
  let complete: (result: ReturnType<typeof response>) => void;
  const network = vi.fn<Parameters<AxiosAdapter>, ReturnType<AxiosAdapter>>(() => new Promise(resolve => { complete = resolve; }));
  const cache = cachedGetAdapter(network, uri);
  const requests = Array.from({ length: 100 }, () => config());
  const reads = requests.map(request => cache.adapter(request));
  expect(network).toHaveBeenCalledTimes(1);
  complete!(response(requests[0]));
  const results = await Promise.all(reads);
  results.forEach((result, index) => expect(result.config).toBe(requests[index]));
  expect((await cache.adapter(config())).data).toEqual({ value: 1 });
  expect(network).toHaveBeenCalledTimes(1);
});

it('isolates accounts, filters and response formats and expires data after 30 seconds', async () => {
  vi.useFakeTimers();
  const network = vi.fn(async request => response(request));
  const cache = cachedGetAdapter(network, uri);
  await cache.adapter(config());
  await cache.adapter(config({ headers: new AxiosHeaders({ Authorization: 'Bearer user-2' }) }));
  await cache.adapter(config({ params: { complexCode: 'SNOUL' } }));
  await cache.adapter(config({ responseType: 'blob' }));
  expect(network).toHaveBeenCalledTimes(4);
  vi.advanceTimersByTime(30001);
  await cache.adapter(config()); expect(network).toHaveBeenCalledTimes(5);
});

it('keeps cancellations independent and never caches operational reads or writes', async () => {
  const network = vi.fn(async request => response(request));
  const cache = cachedGetAdapter(network, uri);
  await Promise.all([cache.adapter(config({ signal: new AbortController().signal })), cache.adapter(config({ signal: new AbortController().signal }))]);
  expect(network).toHaveBeenCalledTimes(2);
  for (const url of ['/auth/me', '/alerts', '/dashboard/fleet-report', '/gps/live', '/work-orders', '/unit-dispatch/sheet-import/report', '/dispatch-orders', '/transport/orders', '/internal-feed']) {
    await cache.adapter(config({ url })); await cache.adapter(config({ url }));
  }
  await cache.adapter(config({ method: 'post' })); await cache.adapter(config({ method: 'post' }));
  expect(network).toHaveBeenCalledTimes(22);
});

it('does not restore obsolete data when a read completes after refresh or a mutation', async () => {
  const complete: Array<(result: ReturnType<typeof response>) => void> = [];
  const network = vi.fn<Parameters<AxiosAdapter>, ReturnType<AxiosAdapter>>(() => new Promise(resolve => complete.push(resolve)));
  const cache = cachedGetAdapter(network, uri);
  const oldRead = cache.adapter(config());
  cache.clear();
  const freshRead = cache.adapter(config());
  complete[1](response(config(), 2)); await freshRead;
  complete[0](response(config(), 1)); await oldRead;
  expect((await cache.adapter(config())).data).toEqual({ value: 2 });
  expect(network).toHaveBeenCalledTimes(2);
});

it('does not cache failures or retain rejected pending requests', async () => {
  const network = vi.fn().mockRejectedValueOnce(new Error('offline')).mockImplementation(async request => response(request));
  const cache = cachedGetAdapter(network, uri);
  await expect(cache.adapter(config())).rejects.toThrow('offline');
  expect((await cache.adapter(config())).status).toBe(200);
  expect(network).toHaveBeenCalledTimes(2);
});

it('fetches permission access every time for any assigned group', async () => {
  const network = vi.fn(async request => response(request));
  const cache = cachedGetAdapter(network, uri);
  await cache.adapter(config({ url: '/permission-groups/access' }));
  await cache.adapter(config({ url: '/permission-groups/access' }));
  expect(network).toHaveBeenCalledTimes(2);
});

it('separates cached unit selections', async () => {
  const network = vi.fn(async request => response(request));
  const cache = cachedGetAdapter(network, uri);
  for (const unit of ['', '2', '3', '']) {
    await cache.adapter(config({ headers: new AxiosHeaders({ 'X-Fleet-Unit': unit }) }));
  }
  expect(network).toHaveBeenCalledTimes(3);
});
