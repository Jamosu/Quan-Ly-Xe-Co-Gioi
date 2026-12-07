import { TechnicalStandardsService } from './technical-standards.service';
const service = new TechnicalStandardsService({} as never);
it('uses the vehicle quota already calculated for new reports instead of obsolete type/job standards', async () => {
 const tx = { fleetTechnicalStandard: { findFirst: jest.fn() } };
 expect(await service.apply(tx as never, {} as never, { meterType: 'HOURS', fuelRate: 17, standardFuel: 34 })).toMatchObject({ fuelRate: 17, standardFuel: 34, technicalStandardId: null });
 expect(tx.fleetTechnicalStandard.findFirst).not.toHaveBeenCalled();
});
it('preserves the technical-standard snapshot of an existing historical diary', async () => {
 const prior = { technicalStandardId: 9, technicalStandardVersion: 1, technicalStandardFuelBasis: 'KM', technicalStandardFuelRate: 0.1, productivityNorm: 5 };
 expect(await service.apply({} as never, {} as never, { meterType: 'KM', operatingTotal: 20 }, prior)).toMatchObject({ technicalStandardId: 9, standardFuel: 2 });
 expect(await service.apply({} as never, {} as never, { fuelRate: 2, standardFuel: 4 }, { technicalStandardId: null })).toMatchObject({ technicalStandardId: null, fuelRate: 2, standardFuel: 4 });
});
it('rejects the retired approval workflow', async () => {
 await expect(service.save({} as never, {} as never)).rejects.toThrow('mã xe');
 await expect(service.transition(1, {} as never, {} as never)).rejects.toThrow('không cần');
});
