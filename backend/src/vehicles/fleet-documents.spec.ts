import { documentUrl } from '../common/utils/document-url';
import { requireFleetFiles, saveFleetDocuments } from './fleet-documents';
import { assertFuelEvidence } from './vehicle-fuel-evidence';
import { Role, Unit } from '@prisma/client';

const link = 'https://drive.google.com/file/d/test/view?usp=sharing';
it('accepts a URL instead of a file, preserving valid file uploads and the combined limit', () => {
  expect(documentUrl(` ${link} `)).toBe(link);
  expect(() => requireFleetFiles(undefined, [link])).not.toThrow();
  expect(() => requireFleetFiles([{ buffer: Buffer.from('x') } as Express.Multer.File])).not.toThrow();
  expect(() => requireFleetFiles()).toThrow('tệp hoặc đường dẫn');
  expect(() => requireFleetFiles([], Array(6).fill(link))).toThrow();
});
it.each(['javascript:alert(1)', 'file:///C:/private.pdf', 'data:text/html,hello', 'https://user:secret@example.com/a', 'https://example.com/a\nHeader:x', 'x'.repeat(2049)])('rejects unsafe or malformed document URLs: %s', value => {
  expect(() => documentUrl(value)).toThrow();
});
it('stores links with uploader metadata without fetching remote content or saving a fake file', async () => {
  const create = jest.fn().mockResolvedValue({ id: 8 });
  const db = { user: { findUniqueOrThrow: jest.fn().mockResolvedValue({ fullName: 'A03', code: 'A03' }) }, fleetDocument: { create } };
  expect(await saveFleetDocuments(db as never, undefined, 1, 'Biên bản', [link])).toEqual([{ id: 8 }]);
  expect(create.mock.calls[0][0].data).toMatchObject({ externalUrl: link, size: 0, uploaderName: 'A03', note: 'Biên bản' });
});
it('requires the same A03 permission and reason for fuel evidence given by URL', () => {
  const actor = { id: 1, role: Role.SUPER_ADMIN, unit: Unit.KOUN_MOM };
  const proof = { url: link, name: 'Biên bản', reason: 'Kiểm tra', expectedUpdatedAt: '2026-11-13T00:00:00Z' };
  expect(() => assertFuelEvidence(actor, proof)).not.toThrow();
  expect(() => assertFuelEvidence(actor, { ...proof, url: 'javascript:alert(1)' })).toThrow();
  expect(() => assertFuelEvidence(actor, { ...proof, reason: '' })).toThrow();
  expect(() => assertFuelEvidence({ ...actor, role: Role.FARM_MANAGER, permissionGroup: { code: 'A04', isActive: true, permissions: {} } }, proof)).toThrow('A03');
});
