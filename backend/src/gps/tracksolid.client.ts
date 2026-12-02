import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'crypto';

export interface TracksolidDevice extends Record<string, unknown> {
  imei: string;
  deviceName?: string;
  vehicleNumber?: string;
  mcType?: string;
  sim?: string;
  expiration?: string;
}

export interface TracksolidLocation extends Record<string, unknown> {
  imei: string;
  mcType?: string;
  lat?: number | string;
  lng?: number | string;
  speed?: number | string;
  direction?: number | string;
  gpsTime?: string;
  hbTime?: string;
  status?: number | string;
  expireFlag?: number | string;
  activationFlag?: number | string;
  accStatus?: number | string;
  gpsNum?: number | string;
  locDesc?: string;
  posType?: string;
}

export function tracksolidSign(params: Record<string, string>, secret: string) {
  const content = Object.keys(params).filter(key => key !== 'sign').sort().map(key => key + params[key]).join('');
  return createHash('md5').update(secret + content + secret).digest('hex').toUpperCase();
}

export class TracksolidRateLimitError extends ServiceUnavailableException {
  constructor(readonly retryAfterMs: number, readonly providerCode: string, readonly method?: string, readonly limitScope: 'DAY' | 'UNKNOWN' = 'UNKNOWN') {
    super({ code: 'TRACKSOLID_RATE_LIMIT', providerCode, limitScope, retryAfterMs, message: limitScope === 'DAY' ? `Tracksolid báo tần suất yêu cầu trong ngày quá cao (mã ${providerCode}). Chưa lấy được vị trí GPS mới; hệ thống sẽ thử lại sau.` : `Tracksolid đang giới hạn yêu cầu (mã ${providerCode}). Hệ thống sẽ tự thử lại.` });
  }
}

class TracksolidTokenError extends ServiceUnavailableException {
  constructor() { super('Phiên Tracksolid không còn hiệu lực. Chưa lấy được dữ liệu GPS mới.'); }
}

interface TracksolidToken { accessToken: string; refreshToken?: string; expiresIn: number | string }

@Injectable()
export class TracksolidClient {
  private token?: { value: string; refreshValue?: string; expiresAt: number };
  private tokenRequest?: Promise<string>;
  private devices?: { items: TracksolidDevice[]; expiresAt: number };
  private deviceRequest?: Promise<TracksolidDevice[]>;
  private retryAt = 0;
  private limitCode = '1006';
  private limitMethod?: string;
  private limitScope: 'DAY' | 'UNKNOWN' = 'UNKNOWN';
  private rateLimitDelayMs = 60000;
  private requestQueue: Promise<void> = Promise.resolve();
  private nextRequestAt = 0;

  constructor(private readonly config: ConfigService) {}
  get pollIntervalMs() {
    const value = Number(this.config.get<string>('TRACKSOLID_POLL_INTERVAL_MS') || 60000);
    return [30000, 45000, 60000, 120000].includes(value) ? value : 60000;
  }

  isConfigured() {
    return ['TRACKSOLID_USER_ID', 'TRACKSOLID_APP_KEY', 'TRACKSOLID_APP_SECRET'].every(key => !!this.config.get<string>(key)?.trim()) && /^[a-f0-9]{32}$/i.test(this.config.get<string>('TRACKSOLID_USER_PWD_MD5') || '');
  }

  private rateLimit(response: Response, code: string, method: string, limitScope: 'DAY' | 'UNKNOWN' = 'UNKNOWN'): never {
    const retry = response.headers?.get('Retry-After');
    const seconds = retry ? Number(retry) : NaN;
    const requested = Number.isFinite(seconds) ? seconds * 1000 : retry ? Date.parse(retry) - Date.now() : 0;
    const delay = Number.isFinite(requested) ? Math.max(this.rateLimitDelayMs, requested) : this.rateLimitDelayMs;
    this.retryAt = Date.now() + delay;
    this.limitCode = code;
    this.limitMethod = method;
    this.limitScope = limitScope;
    this.rateLimitDelayMs = Math.min(600000, this.rateLimitDelayMs * 2);
    throw new TracksolidRateLimitError(delay, code, method, limitScope);
  }

  private post<T>(method: string, values: Record<string, string>, field: 'result' | 'data' = 'result', allowNull = false): Promise<T> {
    const request = this.requestQueue.then(() => this.postNow<T>(method, values, field, allowNull));
    this.requestQueue = request.then(() => undefined, () => undefined);
    return request;
  }

  private async postNow<T>(method: string, values: Record<string, string>, field: 'result' | 'data', allowNull: boolean): Promise<T> {
    if (Date.now() < this.retryAt) throw new TracksolidRateLimitError(this.retryAt - Date.now(), this.limitCode, this.limitMethod || method, this.limitScope);
    if (!this.isConfigured()) throw new ServiceUnavailableException('Chưa cấu hình đầy đủ kết nối Tracksolid trong backend.');
    // shortcut: this process owns the API queue; share a limiter before running multiple GPS workers.
    const waitMs = this.nextRequestAt - Date.now();
    if (waitMs > 0) await new Promise(resolve => setTimeout(resolve, waitMs));
    this.nextRequestAt = Date.now() + 5000;
    const params = {
      ...values, method, app_key: this.config.get<string>('TRACKSOLID_APP_KEY')!,
      timestamp: new Date().toISOString().slice(0, 19).replace('T', ' '),
      sign_method: 'md5', v: '1.0', format: 'json',
    };
    const baseUrl = this.config.get<string>('TRACKSOLID_BASE_URL') || 'https://hk-open.tracksolidpro.com/route/rest';
    if (new URL(baseUrl).protocol !== 'https:') throw new ServiceUnavailableException('Kết nối Tracksolid yêu cầu HTTPS.');
    let response: Response;
    let payload: { code?: number | string; message?: string; result?: T; data?: T };
    try {
      response = await fetch(baseUrl, {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ ...params, sign: tracksolidSign(params, this.config.get<string>('TRACKSOLID_APP_SECRET')!) }),
        signal: AbortSignal.timeout(15_000), redirect: 'error',
      });
      if (response.status === 429) this.rateLimit(response, '429', method);
      payload = await response.json();
    } catch (error) {
      if (error instanceof TracksolidRateLimitError) throw error;
      throw new ServiceUnavailableException('Không liên lạc được Tracksolid. Kiểm tra kết nối hoặc thử lại sau.');
    }
    if (!response.ok || String(payload?.code) !== '0' || (!allowNull && payload[field] == null)) {
      const code = String(payload?.code ?? response.status).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 20);
      if (['1005', '1006'].includes(code)) this.rateLimit(response, code, method, code === '1006' && /当天.*请求.*频率|daily.*(?:limit|frequen)|(?:limit|frequen).*daily/i.test(String(payload?.message || '')) ? 'DAY' : 'UNKNOWN');
      if (code === '1004') throw new TracksolidTokenError();
      throw new ServiceUnavailableException(`Tracksolid từ chối yêu cầu (mã ${code}). Kiểm tra tài khoản và cấu hình API.`);
    }
    if (method === this.limitMethod) { this.rateLimitDelayMs = 60000; this.limitMethod = undefined; this.limitScope = 'UNKNOWN'; }
    return payload[field];
  }

  private async accessToken(invalidToken?: string) {
    if (!this.isConfigured()) throw new ServiceUnavailableException('Chưa cấu hình đầy đủ kết nối Tracksolid trong backend.');
    if (invalidToken && this.token?.value === invalidToken) this.token.expiresAt = 0;
    if (this.token && Date.now() < this.token.expiresAt) return this.token.value;
    if (!this.tokenRequest) {
      const previous = this.token;
      const login = () => this.post<TracksolidToken>('jimi.oauth.token.get', {
        user_id: this.config.get<string>('TRACKSOLID_USER_ID')!,
        user_pwd_md5: this.config.get<string>('TRACKSOLID_USER_PWD_MD5')!.toLowerCase(), expires_in: '7200',
      });
      const request = previous?.refreshValue ? this.post<TracksolidToken>('jimi.oauth.token.refresh', {
        access_token: previous.value, refresh_token: previous.refreshValue, expires_in: '7200',
      }).catch(error => { if (error instanceof TracksolidTokenError) return login(); throw error; }) : login();
      this.tokenRequest = request.then(result => {
        const seconds = Number(result.expiresIn);
        if (!result.accessToken || !Number.isFinite(seconds) || seconds <= 0) throw new ServiceUnavailableException('Tracksolid trả về phiên đăng nhập không hợp lệ.');
        this.token = { value: result.accessToken, refreshValue: typeof result.refreshToken === 'string' && result.refreshToken ? result.refreshToken : undefined, expiresAt: Date.now() + Math.max(1, seconds - 60) * 1000 };
        return result.accessToken;
      }).finally(() => { this.tokenRequest = undefined; });
    }
    return this.tokenRequest;
  }

  private async authenticatedPost<T>(method: string, values: Record<string, string>, field: 'result' | 'data' = 'result', allowNull = false): Promise<T> {
    const token = await this.accessToken();
    try { return await this.post<T>(method, { ...values, access_token: token }, field, allowNull); }
    catch (error) {
      if (!(error instanceof TracksolidTokenError)) throw error;
      return this.post<T>(method, { ...values, access_token: await this.accessToken(token) }, field, allowNull);
    }
  }

  async listDevices() {
    if (this.devices && Date.now() < this.devices.expiresAt) return this.devices.items;
    if (!this.deviceRequest) this.deviceRequest = (async () => {
      const items = await this.authenticatedPost<TracksolidDevice[]>('jimi.user.device.list', { target: this.config.get<string>('TRACKSOLID_USER_ID')! });
      if (!Array.isArray(items) || items.some(item => !item || !/^\d{15}$/.test(String(item.imei)))) throw new ServiceUnavailableException('Danh sách thiết bị Tracksolid không hợp lệ.');
      this.devices = { items, expiresAt: Date.now() + 30_000 };
      return items;
    })().finally(() => { this.deviceRequest = undefined; });
    return this.deviceRequest;
  }

  async locations(imeis: string[]) {
    if (!imeis.length) return [];
    const items = await this.authenticatedPost<TracksolidLocation[]>('jimi.user.device.location.list', { target: this.config.get<string>('TRACKSOLID_USER_ID')! });
    if (!Array.isArray(items)) throw new ServiceUnavailableException('Dữ liệu vị trí Tracksolid không hợp lệ.');
    const linkedImeis = new Set(imeis);
    return items.filter(item => item && linkedImeis.has(String(item.imei)));
  }

  async track(imei: string, begin: string, end: string) {
    const rows = await this.authenticatedPost<TracksolidTrack[]>('jimi.device.track.list', { imei, begin_time: begin, end_time: end });
    if (!Array.isArray(rows)) throw new ServiceUnavailableException('Hành trình Tracksolid không hợp lệ.');
    return rows;
  }

  async alarms(imei: string, begin: string, end: string, page: number) {
    const rows = await this.authenticatedPost<TracksolidAlarm[]>('jimi.device.alarm.list', { imei, begin_time: begin, end_time: end, page_no: String(page), page_size: '100' });
    if (!Array.isArray(rows)) throw new ServiceUnavailableException('Cảnh báo Tracksolid không hợp lệ.');
    return rows.filter(row => row && String(row.imei) === imei);
  }


}

export interface TracksolidTrack { lat?: unknown; lng?: unknown; gpsTime?: string; gpsSpeed?: unknown; direction?: unknown; satellite?: unknown; accStatus?: string | number; ignition?: string; gpsMode?: number | string; posType?: number | string }
export interface TracksolidAlarm extends Record<string, unknown> { imei: string; alertTypeId?: string | number; alertTypeName?: string; alarmTypeName?: string; alertTime?: string; positioningTime?: string; lat?: unknown; lng?: unknown; speed?: unknown; geoid?: string }
