import JSZip = require('jszip');
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GpsOverlayService } from './gps-overlay.service';
import { parseKmz } from './kmz-overlay';
import { GPS_KMZ_UPLOAD, permitsGpsKmzUpload, requestPermission } from '../permissions/permission-catalog';

it('keeps folder names, named points, descriptions and polygon holes from a KMZ', async () => {
  const file = await new JSZip().file('doc.kml', `
    <kml xmlns="http://www.opengis.net/kml/2.2">
      <Document><name>KM</name><Folder><name>LP</name>
        <Placemark><name>Xí nghiệp LP2</name><description>Diện tích quy hoạch</description>
          <Point><coordinates>106,13,0</coordinates></Point>
        </Placemark>
        <Placemark><Polygon>
          <outerBoundaryIs><LinearRing><coordinates>106,13 107,13 107,14 106,13</coordinates></LinearRing></outerBoundaryIs>
          <innerBoundaryIs><LinearRing><coordinates>106.5,13.1 106.6,13.1 106.6,13.2 106.5,13.1</coordinates></LinearRing></innerBoundaryIs>
        </Polygon></Placemark>
        <Placemark><LineString><coordinates>0,0 0,0</coordinates></LineString></Placemark>
      </Folder></Document>
    </kml>`).generateAsync({ type: 'nodebuffer' });
  const result = await parseKmz(file);
  expect(result.skipped).toBe(1);
  expect(result.layers).toHaveLength(1);
  expect(result.layers[0]).toMatchObject({
    name: 'LP', points: [{ position: [106, 13], name: 'Xí nghiệp LP2', description: 'Diện tích quy hoạch' }], lines: [],
  });
  expect(result.layers[0].polygons[0]).toHaveLength(2);
});


it('allows Fleet Admin and active A02/A03 groups to add KMZ and respects delegated revocation', () => {
  const actor = { application: 'FLEET', permissionGroupId: 12, permissionGroup: { code: 'A02', isActive: true, permissions: {} } };
  expect(permitsGpsKmzUpload({ application: 'FLEET', role: 'SUPER_ADMIN' })).toBe(true);
  expect(permitsGpsKmzUpload({ application: 'FLEET', role: 'SUPER_ADMIN', code: 'QLTH-TEST' })).toBe(false);
  expect(permitsGpsKmzUpload({ application: 'UNIT_DISPATCH', role: 'SUPER_ADMIN' })).toBe(false);
  expect(permitsGpsKmzUpload(actor)).toBe(true);
  expect(permitsGpsKmzUpload({ ...actor, permissionGroup: { ...actor.permissionGroup, code: 'A03' } })).toBe(true);
  expect(permitsGpsKmzUpload({ ...actor, permissionGroup: { ...actor.permissionGroup, code: 'A04', permissions: { [GPS_KMZ_UPLOAD]: ['view', 'create'] } } })).toBe(false);
  expect(permitsGpsKmzUpload({ ...actor, permissionGroup: { ...actor.permissionGroup, isActive: false } })).toBe(false);
  expect(permitsGpsKmzUpload({ ...actor, permissionGroup: { ...actor.permissionGroup, permissions: { [GPS_KMZ_UPLOAD]: ['view'] } } })).toBe(false);
  expect(permitsGpsKmzUpload({ application: 'FLEET' })).toBe(false);
  expect(permitsGpsKmzUpload({ ...actor, application: 'UNIT_DISPATCH' })).toBe(false);
  expect(requestPermission('/gps/overlays', 'POST')).toEqual({ screens: [GPS_KMZ_UPLOAD], action: 'create' });
  expect(requestPermission('/gps/overlays/file', 'DELETE')).toEqual({ screens: ['kmzAdministration'], action: 'delete' });
  expect(requestPermission('/gps/overlays/file/activate', 'PUT')).toEqual({ screens: ['kmzAdministration'], action: 'edit' });
});

it.each(['A02', 'A03'])('shares active %s overlays within the complex and preserves file administration scope', async code => {
  const storage = await mkdtemp(join(tmpdir(), 'fleet-kmz-test-'));
  const originalStorage = process.env.GPS_OVERLAY_STORAGE;
  process.env.GPS_OVERLAY_STORAGE = storage;
  try {
    const db = {
      catalogItem: { findFirst: jest.fn().mockResolvedValue({ id: 'complex' }),
        findMany: jest.fn().mockResolvedValue([{ code: 'TEST_KLH' }, { code: 'OTHER_KLH' }, { code: 'ALL' }]) },
      driverManagementAccessScope: { findMany: jest.fn().mockResolvedValue([{ complexCode: 'TEST_KLH', managementUnitId: null }]) },
      driverManagementUnit: { findMany: jest.fn().mockResolvedValue([{ id: 1, complexCode: 'TEST_KLH' }]) },
    };
    const admin = { id: 1, fullName: 'Admin', role: 'SUPER_ADMIN', application: 'FLEET', unit: 'TOAN_KLH' } as const;
    const editor = { id: 2, application: 'FLEET', role: 'FARM_MANAGER', unit: 'TEST_KLH', permissionGroupId: 2,
      permissionGroup: { code, isActive: true, permissions: {} } } as const;
    const observer = { ...editor, permissionGroup: { ...editor.permissionGroup, code: 'A01' } };
    const service = new GpsOverlayService(db as never);
    const buffer = await new JSZip().file('doc.kml', '<kml><Placemark><name>Quy hoạch</name><Point><coordinates>106,13</coordinates></Point></Placemark></kml>').generateAsync({ type: 'nodebuffer' });
    const file = { buffer, originalname: 'quy-hoach.kmz' } as Express.Multer.File;
    const uploaded = await service.add(file, 'TEST_KLH', editor);
    await expect(service.uploadScope(admin)).resolves.toEqual(['TEST_KLH', 'OTHER_KLH']);
    await expect(service.add(file, 'OTHER_KLH', editor)).rejects.toMatchObject({ status: 403 });
    await expect(service.add(file, 'OTHER_KLH', admin)).resolves.toMatchObject({ complexCode: 'OTHER_KLH' });
    const layerId = uploaded.layers[0].id;
    const unitDb = {
      driverManagementAccessScope: { findMany: jest.fn().mockResolvedValue([{ complexCode: 'TEST_KLH', managementUnitId: 1 }]) },
      driverManagementUnit: db.driverManagementUnit,
    };
    const viewer = new GpsOverlayService(unitDb as never);
    for (const group of ['A04', 'A05']) {
      const account = { ...observer, id: 3, permissionGroup: { ...observer.permissionGroup, code: group } };
      await expect(viewer.list(account)).resolves.toEqual([expect.objectContaining({ id: uploaded.id })]);
      await expect(viewer.list(account, 'OTHER_KLH')).resolves.toEqual([]);
      await expect(viewer.layer(account, uploaded.id, layerId)).resolves.toMatchObject({ points: [{ name: 'Quy hoạch' }] });
      const other = (await service.list(admin, 'OTHER_KLH'))[0];
      await expect(viewer.layer(account, other.id, layerId)).rejects.toMatchObject({ status: 404 });
      await expect(viewer.original(account, uploaded.id)).rejects.toMatchObject({ status: 404 });
      await expect(viewer.uploadScope(account)).rejects.toMatchObject({ status: 403 });
      await expect(viewer.setActive(uploaded.id, false, account)).rejects.toMatchObject({ status: 403 });
    }
    unitDb.driverManagementAccessScope.findMany.mockResolvedValueOnce([]);
    const scoped = { ...observer, permissionGroup: { ...observer.permissionGroup, code: 'A04' } };
    await expect(viewer.list(scoped)).resolves.toEqual([]);
    await expect(service.list(editor, 'TEST_KLH')).resolves.toEqual([expect.objectContaining({ id: uploaded.id, active: true })]);
    await expect(service.setActive(uploaded.id, false, editor)).rejects.toMatchObject({ status: 403 });
    await expect(service.setActive(uploaded.id, false, { ...admin, code: 'QLTH-TEST' })).rejects.toMatchObject({ status: 403 });
    await expect(service.setActive(uploaded.id, false, admin)).resolves.toEqual({ id: uploaded.id, active: false });

    await expect(viewer.list(scoped)).resolves.toEqual([]);
    await expect(viewer.layer(scoped, uploaded.id, layerId)).rejects.toMatchObject({ status: 404 });
    const reopened = new GpsOverlayService(db as never);
    await expect(reopened.list(admin, 'TEST_KLH')).resolves.toEqual([]);
    await expect(reopened.layer(admin, uploaded.id, layerId)).rejects.toMatchObject({ status: 404 });
    await expect(reopened.list(editor, 'TEST_KLH', 'ALL', true)).resolves.toEqual([
      expect.objectContaining({ id: uploaded.id, active: false, updatedBy: 'Admin', createdAt: uploaded.createdAt }),
    ]);
    await expect(reopened.list(observer, 'TEST_KLH', 'ALL', true)).resolves.toEqual([]);
    await expect(reopened.original(observer, uploaded.id)).rejects.toMatchObject({ status: 404 });
    await expect(reopened.original(admin, uploaded.id)).resolves.toEqual(buffer);
    await expect(reopened.add(file, 'TEST_KLH', editor)).rejects.toMatchObject({ status: 409 });
    await expect(reopened.setActive(uploaded.id, true, admin)).resolves.toEqual({ id: uploaded.id, active: true });
    await expect(reopened.layer(editor, uploaded.id, layerId)).resolves.toMatchObject({ points: [expect.objectContaining({ name: 'Quy hoạch' })] });
  } finally {
    if (originalStorage === undefined) delete process.env.GPS_OVERLAY_STORAGE;
    else process.env.GPS_OVERLAY_STORAGE = originalStorage;
    await rm(storage, { recursive: true, force: true });
  }
});
