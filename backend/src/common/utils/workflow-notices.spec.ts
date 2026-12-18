import { workflowNotices } from './workflow-notices';

it('retains read tasks with the same user and open scope without reducing unread capacity', async () => {
  const findMany = jest.fn().mockResolvedValueOnce([{ id: 1 }]).mockResolvedValueOnce([{ id: 2 }]);
  const scope = { sourceType: 'FLEET_UC21_NOTICE', status: 'OPEN' as const, managementUnitId: { in: [8] } };
  const items = await workflowNotices({ alertEvent: { findMany } } as never, 20, scope);
  expect(items).toEqual([{ id: 1, isRead: false }, { id: 2, isRead: true }]);
  for (const [index, operator] of ['none','some'].entries()) {
    expect(findMany.mock.calls[index][0]).toMatchObject({ where: { ...scope, readReceipts: { [operator]: { userId: 20 } } }, take: 50 });
  }
});
