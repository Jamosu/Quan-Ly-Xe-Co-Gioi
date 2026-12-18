import { GpsAddressService } from './gps-address.service';
import { GpsController } from './gps.controller';
import { GpsService } from './gps.service';
import { Role, Unit } from '@prisma/client';

const originalFetch = global.fetch;
afterEach(() => { global.fetch = originalFetch; });
const actor = { id: 1, role: Role.SUPER_ADMIN, unit: Unit.TOAN_KLH };

it('coalesces concurrent coordinates and extracts administrative levels by type rather than array order', async () => {
  global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ status: 'OK', results: [{ formatted_address: ' Địa chỉ từ Google ', address_components: [
    { long_name: 'Campuchia', types: ['country', 'political'] }, { long_name: 'Ratanakiri', types: ['administrative_area_level_1'] }, { long_name: 'Đường 1', types: ['route'] }, { long_name: 'Huyện 2', types: ['administrative_area_level_2'] }, { long_name: 'Xã 3', types: ['administrative_area_level_3'] },
  ] }] }) });
  const service = new GpsAddressService({ get: () => 'private-key' } as never);
  const expected = { address: 'Địa chỉ từ Google', parts: { road: 'Đường 1', commune: 'Xã 3', district: 'Huyện 2', province: 'Ratanakiri', country: 'Campuchia' } };
  expect(await Promise.all([service.reverse(13, 106), service.reverse(13, 106)])).toEqual([expected, expected]);
  expect(global.fetch).toHaveBeenCalledTimes(1);
  const url = new URL((global.fetch as jest.Mock).mock.calls[0][0]);
  expect(url.hostname).toBe('maps.googleapis.com');
  expect(url.searchParams.get('latlng')).toBe('13,106');
  expect(url.searchParams.get('language')).toBe('vi');
});

it('does not call the provider without a key and does not echo rejected token details', async () => {
  global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ status: 'REQUEST_DENIED', error_message: 'private-key' }) });
  await expect(new GpsAddressService({ get: () => '' } as never).reverse(13, 106)).rejects.toThrow('Chưa kết nối');
  expect(global.fetch).not.toHaveBeenCalled();
  await expect(new GpsAddressService({ get: () => 'private-key' } as never).reverse(13, 106)).rejects.toThrow('Chưa tra được');
});

it('does not guess a missing road or commune and accepts no-result coverage as empty', async () => {
  global.fetch = jest.fn().mockResolvedValueOnce({ ok: true, json: async () => ({ status: 'OK', results: [{ formatted_address: 'Tỉnh A, Nước B', address_components: [{ long_name: 'Tỉnh A', types: ['administrative_area_level_1'] }, { long_name: 'Nước B', types: ['country'] }] }] }) }).mockResolvedValueOnce({ ok: true, json: async () => ({ status: 'ZERO_RESULTS', results: [] }) });
  const service = new GpsAddressService({ get: () => 'private-key' } as never);
  expect(await service.reverse(13, 106)).toMatchObject({ parts: { road: null, commune: null, district: null, province: 'Tỉnh A', country: 'Nước B' } });
  expect(await service.reverse(14, 106)).toBeNull();
});

it('authorizes a vehicle against both management scope and header filters before exposing its position', async () => {
  const db = { vehicle: { findFirst: jest.fn().mockResolvedValue(null) }, driverManagementAccessScope: { findMany: jest.fn().mockResolvedValue([]) } };
  const gps = new GpsService(db as never, {} as never, {} as never, {} as never);
  await expect(gps.addressVehicle(143, { ...actor, role: Role.FARM_MANAGER }, 'SNOUL', 'REGION')).rejects.toThrow('phạm vi');
  expect(db.vehicle.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 143, AND: { AND: expect.arrayContaining([{ managementUnitId: { in: [] } }, { complexCode: 'SNOUL' }, { regionCode: 'REGION' }]) } } }));
});

it('never geocodes a default position and enriches valid coordinates including zero latitude', async () => {
  const gps = { addressVehicle: jest.fn() }, addresses = { isConfigured: () => true, reverse: jest.fn().mockResolvedValue({ address: 'Địa chỉ Google', parts: { country: 'Nước B' } }) };
  const controller = new GpsController(gps as never, {} as never, {} as never, addresses as never, {} as never);
  gps.addressVehicle.mockResolvedValue({ vehicleId: 143, lat: null, lng: null, address: null });
  expect(await controller.address(143, actor)).toMatchObject({ address: null, source: null });
  expect(addresses.reverse).not.toHaveBeenCalled();
  gps.addressVehicle.mockResolvedValue({ vehicleId: 143, lat: 0, lng: 106, address: 'Địa chỉ Tracksolid' });
  expect(await controller.address(143, actor)).toMatchObject({ address: 'Địa chỉ Tracksolid', source: 'TRACKSOLID', parts: null });
  expect(addresses.reverse).not.toHaveBeenCalled();
  gps.addressVehicle.mockResolvedValue({ vehicleId: 143, lat: 0, lng: 106, address: null });
  expect(await controller.address(143, actor)).toMatchObject({ address: 'Địa chỉ Google', source: 'GOOGLE' });
  expect(addresses.reverse).toHaveBeenCalledWith(0, 106);
  addresses.reverse.mockResolvedValueOnce(null);
  expect(await controller.address(143, actor)).toMatchObject({ address: null, source: null, parts: null });
});

it('returns missing geocoder configuration as a local address state without failing the GPS page', async () => {
  const gps = { addressVehicle: jest.fn().mockResolvedValue({ vehicleId: 143, lat: 13, lng: 106, address: null }) };
  const addresses = { isConfigured: () => false, reverse: jest.fn() };
  const controller = new GpsController(gps as never, {} as never, {} as never, addresses as never, {} as never);
  expect(await controller.address(143, actor)).toMatchObject({ address: null, source: null, parts: null, error: 'Chưa kết nối dịch vụ tra cứu địa chỉ.' });
  expect(addresses.reverse).not.toHaveBeenCalled();
});
