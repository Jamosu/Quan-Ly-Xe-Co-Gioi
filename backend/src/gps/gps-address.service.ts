import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

interface AddressComponent { long_name?: unknown; types?: string[] }
export interface GpsAddressParts { road: string | null; commune: string | null; district: string | null; province: string | null; country: string | null }
interface GeocodedAddress { address: string; parts: GpsAddressParts }

@Injectable()
export class GpsAddressService {
  private readonly pending = new Map<string, Promise<GeocodedAddress | null>>();
  constructor(private readonly config: ConfigService) {}
  isConfigured() { return !!this.config.get<string>('GOOGLE_GEOCODING_API_KEY')?.trim(); }

  async reverse(lat: number, lng: number) {
    const token = this.config.get<string>('GOOGLE_GEOCODING_API_KEY')?.trim();
    if (!token) throw new ServiceUnavailableException('Chưa kết nối dịch vụ tra cứu địa chỉ.');
    const key = `${lat},${lng}`;
    const existing = this.pending.get(key);
    if (existing) return existing;
    const request = (async () => {
      try {
        const params = new URLSearchParams({ latlng: key, language: 'vi', key: token });
        const response = await fetch(`https://maps.googleapis.com/maps/api/geocode/json?${params}`, {
          signal: AbortSignal.timeout(8000), redirect: 'error',
        });
        const result: { status?: string; results?: { formatted_address?: unknown; address_components?: AddressComponent[] }[] } = await response.json();
        if (response.ok && result.status === 'ZERO_RESULTS') return null;
        const first = result.results?.[0], address = first?.formatted_address;
        if (!response.ok || result.status !== 'OK' || typeof address !== 'string' || !address.trim() || !Array.isArray(first?.address_components)) throw new Error('No address');
        const component = (type: string) => {
          const value = first.address_components!.find(item => Array.isArray(item.types) && item.types.includes(type))?.long_name;
          return typeof value === 'string' ? value.trim() || null : null;
        };
        return { address: address.trim(), parts: { road: component('route'), commune: component('administrative_area_level_3'), district: component('administrative_area_level_2'), province: component('administrative_area_level_1'), country: component('country') } };
      } catch { throw new ServiceUnavailableException('Chưa tra được địa chỉ. Dùng Làm mới trên header để thử lại.'); }
    })().finally(() => this.pending.delete(key));
    this.pending.set(key, request);
    return request;
  }
}
