import 'reflect-metadata';
import { CatalogType, Role, Unit } from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { GPS_MAP_LAYERS, GpsMapSettingsDto } from './dto/gps-map-settings.dto';
import { GpsMapSettingsService } from './gps-map-settings.service';
import { CatalogsService } from '../catalogs/catalogs.service';
const actor = { id: 1, role: Role.SUPER_ADMIN, unit: Unit.KOUN_MOM };
const defaults = () => ({ layers: GPS_MAP_LAYERS.map(layer => ({ id: layer.id, enabled: true })), defaultLayer: 'ARCGIS_SATELLITE' as const });
function fixture() {
  const db = { catalogItem: { findMany: jest.fn().mockResolvedValue([]), findUnique: jest.fn().mockResolvedValue(null), upsert: jest.fn() }, operationalAuditLog: { create: jest.fn() }, $transaction: jest.fn() };
  db.$transaction.mockImplementation(async callback => callback(db));
  return { db, service: new GpsMapSettingsService(db as never) };
}
it('returns nine standard layers, only four ready without a Google key, without persisting anything on GET', async () => {
  const { db, service } = fixture(); const result = await service.read();
  expect(result.layers).toHaveLength(9); expect(result.layers.filter(layer => layer.ready)).toHaveLength(4); expect(result.defaultLayer).toBe('ARCGIS_SATELLITE'); expect(db.catalogItem.upsert).not.toHaveBeenCalled();
});
it('only lets administrators save and rejects unavailable default layers', async () => {
  const { db, service } = fixture();
  await expect(service.save(defaults(), { ...actor, role: Role.DISPATCHER })).rejects.toThrow('Admin'); expect(db.$transaction).not.toHaveBeenCalled();
  await expect(service.save({ ...defaults(), defaultLayer: 'GOOGLE_TRAFFIC' }, actor)).rejects.toThrow('API key');
  await expect(service.save({ ...defaults(), layers: defaults().layers.map(layer => ({ ...layer, enabled: false })) }, actor)).rejects.toThrow('mặc định');
  expect(db.catalogItem.upsert).not.toHaveBeenCalled();
});
it('validates all nine unique known ids and browser key format', async () => {
  const dto = plainToInstance(GpsMapSettingsDto, { ...defaults(), layers: Array(9).fill({ id: 'OSM', enabled: true }), googleApiKey: '<script>' });
  expect((await validate(dto)).map(error => error.property)).toEqual(expect.arrayContaining(['layers', 'googleApiKey']));
});
it('preserves an existing key on ordinary edits and never puts it in the audit record', async () => {
  const { db, service } = fixture(); db.catalogItem.findUnique.mockResolvedValue({ metadataJson: { googleApiKey: 'browser-key-for-test-only' } });
  await service.save(defaults(), actor);
  expect(db.catalogItem.upsert).toHaveBeenCalledTimes(9);
  const google = db.catalogItem.upsert.mock.calls.find(([args]) => args.where.id === 'gps-map-GOOGLE_STREET')![0];
  expect(google.update.metadataJson.googleApiKey).toBe('browser-key-for-test-only');
  expect(JSON.stringify(db.operationalAuditLog.create.mock.calls)).not.toContain('browser-key-for-test-only');
  expect(db.operationalAuditLog.create.mock.calls[0][0].data.newValue).toMatchObject({ hasGoogleKey: true, keyChanged: false });
});
it('clears the browser key explicitly and sanitizes database failures', async () => {
  const { db, service } = fixture(); db.catalogItem.findUnique.mockResolvedValue({ metadataJson: { googleApiKey: 'browser-key-for-test-only' } });
  await service.save({ ...defaults(), googleApiKey: null }, actor);
  expect(db.catalogItem.upsert.mock.calls.find(([args]) => args.where.id === 'gps-map-GOOGLE_STREET')![0].update.metadataJson.googleApiKey).toBe('');
  db.$transaction.mockRejectedValueOnce(new Error('browser-key-for-test-only'));
  await expect(service.save(defaults(), actor)).rejects.not.toThrow('browser-key-for-test-only');
});
it('keeps the map catalog and keys out of generic catalog endpoints', async () => {
  const { db } = fixture(); const catalogs = new CatalogsService(db as never);
  await expect(catalogs.findAll(CatalogType.GPS_MAP_LAYER)).rejects.toThrow('bản đồ');
  db.catalogItem.findUnique.mockResolvedValue({ type: CatalogType.GPS_MAP_LAYER });
  await expect(catalogs.findOne('gps-map-OSM')).rejects.toThrow('bản đồ');
  await expect(catalogs.create({ id: 'gps-polling-settings', type: CatalogType.COMPLEX, code: 'other', name: 'Other' })).rejects.toThrow('GPS chuyên biệt');
  expect(db.catalogItem.upsert).not.toHaveBeenCalled();
});
