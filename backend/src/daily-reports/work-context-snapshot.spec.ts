import { workContextSnapshot } from './work-context-snapshot';
it('snapshots a legacy implement productivity norm with its unit without deriving permissions from free text', async () => {
  const tx = { fleetTransfer: { findFirst: jest.fn().mockResolvedValue(null) } } as never;
  const snapshot = await workContextSnapshot(tx, { catalogAttributes: { productivity: '400 buồng/8h' } }, { vehicleId: null, implementId: 1 }, 1, new Date('2026-11-16'));
  expect(snapshot.productivityNorm).toBe(50); expect(snapshot.productivityUnit).toBe('buồng'); expect(snapshot.purposeJobIds).toBeNull(); expect(snapshot.capabilityJobIds).toBeNull();
});
