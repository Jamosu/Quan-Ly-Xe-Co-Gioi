import { expect, it } from 'vitest';
import type { WorkPlan } from '../api/fleetOperationsApi';
import { planSchedule } from './planSchedule';

it('separates early, on-time and late completion from unfinished and missing deadlines', () => {
  const batches = [
    { expectedEndDate: '2026-12-10', completedDate: '2026-12-09', displayStatus: 'COMPLETED' },
    { expectedEndDate: '2026-12-10', completedDate: '2026-12-10', displayStatus: 'COMPLETED' },
    { expectedEndDate: '2026-12-10', completedDate: '2026-12-11', displayStatus: 'COMPLETED' },
    { expectedEndDate: '2026-12-10' }, { expectedEndDate: '2026-12-11' }, { expectedEndDate: '2026-12-12' },
    { expectedEndDate: null },
  ];
  expect(planSchedule({ batches, itemsJson: [] } as unknown as WorkPlan, '2026-12-11')).toEqual({
    total: 7, completed: 3, late: 2, early: 1, onTime: 1, dueToday: 1, remaining: 1, missingDeadline: 1,
  });
});
