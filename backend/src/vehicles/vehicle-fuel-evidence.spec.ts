import { Role, Unit } from '@prisma/client';
import { assertFuelEvidence } from './vehicle-fuel-evidence';
import { VehiclesService } from './vehicles.service';
const actor = { id: 1, role: Role.FARM_MANAGER, unit: Unit.KOUN_MOM, permissionGroup: { code: 'A03', isActive: true, permissions: { fleet: ['view', 'edit'] } } };
const proof = { key: 'file.pdf', name: 'Biên bản.pdf', reason: 'Kiểm tra thực tế', expectedUpdatedAt: '2026-11-12T00:00:00.000Z' };
it('accepts A06 evidence only for meter changes, never fuel changes', () => {
 const user = { ...actor, permissionGroup: { ...actor.permissionGroup, code: 'A06' } };
 expect(() => assertFuelEvidence(user, proof, 'đồng hồ')).not.toThrow();
 expect(() => assertFuelEvidence(user, undefined, 'đồng hồ')).toThrow('minh chứng');
 expect(() => assertFuelEvidence(user, proof)).toThrow('A03');
});
it('requires new evidence and a reason from A03, with Admin retaining administration', () => {
 expect(() => assertFuelEvidence(actor, proof)).not.toThrow();
 expect(() => assertFuelEvidence({ ...actor, role: Role.SUPER_ADMIN }, proof)).not.toThrow();
 expect(() => assertFuelEvidence(actor)).toThrow('minh chứng');
 expect(() => assertFuelEvidence(actor, { ...proof, reason: '' })).toThrow('minh chứng');
 expect(() => assertFuelEvidence({ ...actor, permissionGroup: { ...actor.permissionGroup, code: 'A04' } }, proof)).toThrow('A03');
});
it('blocks the ordinary profile API from bypassing evidence, and rejects stale vehicle versions', async () => {
 const db = { $transaction: jest.fn() }; const service = new VehiclesService(db as never, {} as never);
 jest.spyOn(service, 'findOne').mockResolvedValue({ id: 1, catalogAttributes: { fuelQuotaHour: '17' }, updatedAt: new Date('2026-11-12T01:00:00Z') } as never);
 await expect(service.update(1, { catalogAttributes: { fuelQuotaHour: '18' } }, actor)).rejects.toThrow('minh chứng');
 await expect(service.update(1, { catalogAttributes: { fuelQuotaHour: '18' } }, actor, proof)).rejects.toThrow('vừa thay đổi');
 expect(db.$transaction).not.toHaveBeenCalled();
});
it('rejects dual quotas before creating ordinary or imported vehicle profiles', async () => {
 const service = new VehiclesService({} as never, {} as never);
 for (const fuelQuotaHour of ['12.5', '0']) {
  const dto = { catalogAttributes: { fuelQuotaHour, fuelQuotaKm: '0.35' } };
  await expect(service.create(dto as never, actor)).rejects.toThrow('một định mức');
  await expect(service.create(dto as never, actor, { receiptSource: { code: 'TEST' } } as never)).rejects.toThrow('một định mức');
 }
});
