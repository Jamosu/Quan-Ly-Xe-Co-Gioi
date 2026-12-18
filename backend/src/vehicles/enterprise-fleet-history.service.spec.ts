import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Application, Role } from '@prisma/client';
import { OperationalActor } from '../common/utils/operational-access';
import { requestPermission } from '../permissions/permission-catalog';
import { EnterpriseHistoryFilterDto } from './dto/enterprise-history-filter.dto';
import { EnterpriseFleetHistoryService } from './enterprise-fleet-history.service';

const admin = { id: 1, role: Role.SUPER_ADMIN, application: Application.FLEET } as OperationalActor;

function fixtures() {
  const row = (id: number, day: number) => ({
    id, createdAt: new Date(Date.UTC(2026, 10, day)), createdBy: { fullName: 'Người lập' },
  });
  const transfers = [
    { ...row(1, 1), kind: 'INITIAL_ALLOCATION', workflowVersion: 0 },
    { ...row(2, 3), kind: 'RECALL', workflowVersion: 1 },
    { ...row(3, 4), kind: 'TRANSFER', workflowVersion: 1 },
    { ...row(4, 5), kind: 'ADMIN_BASELINE', workflowVersion: 1 },
  ];
  const borrowings = [{ ...row(1, 2), code: 'PM-1', stage: 'COMPLETED' }];
  const db = {
    driverManagementUnit: { findMany: jest.fn().mockResolvedValue([
      { id: 10, name: 'XN', complexCode: 'SNOUL' },
      { id: 11, parentId: 10, name: 'Đội', complexCode: 'SNOUL' },
    ]) },
    driverManagementAccessScope: { findMany: jest.fn().mockResolvedValue([]) },
    fleetTransfer: {
      count: jest.fn(async ({ where }) => transfers.filter(row => row.kind === where.kind).length),
      findMany: jest.fn(async ({ where, skip, take }) => transfers.filter(row => where.kind.in.includes(row.kind)).slice(skip, skip + take)),
      findFirst: jest.fn().mockResolvedValue(null),
    },
    fleetBorrowing: {
      count: jest.fn().mockResolvedValue(1),
      findMany: jest.fn().mockResolvedValue(borrowings),
    },
  };
  const legacyWhere = { fromUnitId: { in: [10] } };
  const modernWhere = { toUnitId: { in: [11] } };
  const borrowingWhere = { toUnitId: { in: [10] } };
  const service = new EnterpriseFleetHistoryService(...([
    db, { historyScope: jest.fn().mockResolvedValue({ where: modernWhere }) },
    { readScope: jest.fn().mockResolvedValue(legacyWhere) },
    { historyScope: jest.fn().mockResolvedValue(borrowingWhere) },
  ] as unknown as ConstructorParameters<typeof EnterpriseFleetHistoryService>));
  return { service, db, legacyWhere, modernWhere, borrowingWhere };
}

it('trộn hai nguồn trước khi phân trang và lọc cả hai phía của xí nghiệp', async () => {
  const { service, db, legacyWhere, modernWhere, borrowingWhere } = fixtures();
  const filter = { ...new EnterpriseHistoryFilterDto(), unitId: 10, page: 2, limit: 1, to: '2026-11-03' };
  const result = await service.list(filter, admin);

  expect(result.counts).toEqual({ ALLOCATION: 1, TRANSFER: 1, RECALL: 1, BORROWING: 1 });
  expect(result.total).toBe(4);
  expect(result.items.map(row => [row.id, row.recordId, row.stage])).toEqual([['borrowing:1', 1, 'COMPLETED']]);
  expect(db.fleetTransfer.count.mock.calls[0][0].where).toEqual(expect.objectContaining({
    kind: 'INITIAL_ALLOCATION',
    createdAt: expect.objectContaining({ lt: new Date('2026-11-03T17:00:00Z') }),
    AND: [
      { OR: [{ workflowVersion: 0, ...legacyWhere }, { workflowVersion: 1, ...modernWhere }] },
      { OR: [{ fromUnitId: { in: [10, 11] } }, { toUnitId: { in: [10, 11] } }] },
    ],
  }));
  expect(db.fleetBorrowing.count.mock.calls[0][0].where.AND[0]).toEqual(borrowingWhere);
  expect(db.fleetTransfer.findMany.mock.calls[0][0]).toEqual(expect.objectContaining({ skip: 0, take: 2 }));
});

it('tách Thu hồi khỏi Điều chuyển và bỏ nháp mặc định khỏi danh sách', async () => {
  const { service } = fixtures();
  const filter = new EnterpriseHistoryFilterDto();
  expect((await service.list(filter, admin)).items.map(row => row.kind))
    .toEqual(['ALLOCATION', 'BORROWING', 'RECALL', 'TRANSFER']);
  for (const kind of ['RECALL', 'TRANSFER'] as const) {
    const result = await service.list({ ...filter, kind }, admin);
    expect(result.total).toBe(1);
    expect(result.items.map(row => row.operation)).toEqual([kind]);
  }
});

it('chỉ đọc nguồn được cấp quyền, kể cả số thẻ và phiếu mở từ liên kết', async () => {
  const { service, db } = fixtures();
  const actor = {
    ...admin, role: Role.FARM_MANAGER, permissionGroupId: 7,
    permissionGroup: { isActive: true, permissions: { borrowing: ['view'] } },
  };
  const result = await service.list(new EnterpriseHistoryFilterDto(), actor);
  expect(result.counts).toEqual({ ALLOCATION: 0, TRANSFER: 0, RECALL: 0, BORROWING: 1 });
  expect(db.fleetTransfer.count).not.toHaveBeenCalled();
  await expect(service.transfer(3, actor)).rejects.toBeInstanceOf(ForbiddenException);
  expect(db.fleetTransfer.findFirst).not.toHaveBeenCalled();
  await expect(service.transfer(99, admin)).rejects.toBeInstanceOf(NotFoundException);
});

it('yêu cầu quyền đọc tương ứng trên API tổng hợp và API chi tiết', () => {
  expect(requestPermission('/enterprise-fleet-history', 'GET')).toEqual({ screens: ['allocation', 'borrowing'], action: 'view' });
  expect(requestPermission('/enterprise-fleet-history/transfers/1', 'GET')).toEqual({ screens: ['allocation'], action: 'view' });
});

