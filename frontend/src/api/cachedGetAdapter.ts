import type { AxiosAdapter, AxiosResponse } from 'axios';

export function cachedGetAdapter(network: AxiosAdapter, uri: (config: Parameters<AxiosAdapter>[0]) => string) {
  const cache = new Map<string, { expiresAt: number; response: AxiosResponse }>();
  const pending = new Map<string, Promise<AxiosResponse>>();
  let generation = 0;
  const clear = () => { generation++; cache.clear(); pending.clear(); };
  const adapter: AxiosAdapter = async config => {
    const live = /\/(auth|alerts|dashboard|gps|dispatch-orders|transport|internal-feed|work-orders|unit-dispatch)(\/|$)/.test(config.url || '');
    if (config.method?.toLowerCase() !== 'get' || live || config.url === '/permission-groups/access' || config.url === '/allocation-workflow' || /\/fleet-(transfers|borrowings)\/\d+\/documents\/\d+$/.test(config.url || '')) return network(config);
    const key = `${config.headers.get('Authorization') || ''}:${config.headers.get('X-Fleet-Complex') || ''}:${config.headers.get('X-Fleet-Region') || ''}:${config.headers.get('X-Fleet-Unit') || ''}:${uri(config)}:${config.responseType || 'json'}`;
    const saved = cache.get(key);
    if (saved && saved.expiresAt > Date.now()) return { ...saved.response, config };
    if (saved) cache.delete(key);
    // Independently cancellable requests must keep their own network lifetime.
    const shared = !config.signal && !config.cancelToken;
    const existing = shared ? pending.get(key) : undefined;
    if (existing) return { ...await existing, config };
    const started = generation;
    const request = network(config);
    if (shared) pending.set(key, request);
    try {
      const response = await request;
      if (started === generation && response.status >= 200 && response.status < 300) {
        if (cache.size >= 100) cache.delete(cache.keys().next().value!);
        cache.set(key, { expiresAt: Date.now() + 30_000, response });
      }
      return response;
    } finally {
      if (pending.get(key) === request) pending.delete(key);
    }
  };
  return { adapter, clear };
}
