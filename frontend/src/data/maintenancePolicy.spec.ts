import { expect, it } from 'vitest';
import { POLICY_HOURS, POLICY_KM, POLICY_DAILY_CHECKLIST, policyChecklist } from './maintenancePolicy';

it('keeps the first-service and recurring tasks in their documented hour/km columns', () => {
  expect(POLICY_HOURS).toEqual([50, 250, 500, 750, 1000, 1250, 1500, 1750, 2000]);
  expect(POLICY_KM).toEqual([500, 5000, 10000, 15000, 20000, 25000, 30000, 35000, 40000]);
  expect(Object.keys(POLICY_DAILY_CHECKLIST)).toHaveLength(6);
  expect(Object.keys(policyChecklist(0)).some((task) => task.startsWith('2.3 · Thay thế'))).toBe(true);
  expect(Object.keys(policyChecklist(1)).some((task) => task.startsWith('2.3 · Thay thế'))).toBe(false);
  expect(Object.keys(policyChecklist(2)).some((task) => task.startsWith('2.1 · Thay thế'))).toBe(true);
  expect(Object.keys(policyChecklist(8)).some((task) => task.startsWith('3.1 · Thay thế'))).toBe(true);
});
