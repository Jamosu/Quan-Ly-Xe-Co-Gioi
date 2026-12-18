import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { AuditQueryDto } from './audit-query.dto';
import { AuditService, csvCell } from './audit.service';

describe('Audit date bounds, pagination and download', () => {
  const query = () => plainToInstance(AuditQueryDto, { from: '2026-10-09T00:00:00Z', to: '2026-10-09T23:59:59Z', actor: 'admin', action: 'END' });
  it('rejects missing dates, timezone-less dates and unbounded page sizes', () => {
    expect(validateSync(plainToInstance(AuditQueryDto, {})).length).toBeGreaterThan(0);
    expect(validateSync(plainToInstance(AuditQueryDto, { ...query(), from: '2026-10-09T00:00:00', limit: 10000 })).length).toBeGreaterThan(0);
    expect(validateSync(query())).toHaveLength(0);
    expect(query().limit).toBe(30);
    expect(validateSync(plainToInstance(AuditQueryDto, { ...query(), limit: 200 }))).toHaveLength(0);
    expect(validateSync(plainToInstance(AuditQueryDto, { ...query(), limit: 201 })).length).toBeGreaterThan(0);
  });
  it('does not query the database for a reversed range', async () => {
    const prisma = { $transaction: jest.fn() };
    await expect(new AuditService(prisma as any).list({ ...query(), from: '2027-01-01T00:00:00Z' })).rejects.toThrow('khoảng thời gian');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
  it('bounds the query and paginates on the server without exposing passwords or domain JSON', async () => {
    const prisma = { operationalAuditLog: { findMany: jest.fn().mockResolvedValue([
      { id: 1, entityType: 'HTTP_REQUEST', action: 'LOGIN', actor: { id: 3, fullName: 'Tên mới' },
        newValue: { method: 'POST', path: '/api/auth/login?token=secret', status: 200, actor: { username: 'admin', fullName: 'Tên lúc đăng nhập', passwordHash: 'secret' }, body: { password: 'secret' } } },
      { id: 2, entityType: 'VEHICLE', actor: { id: 3 }, newValue: { passwordHash: 'secret' } },
    ]), count: jest.fn().mockResolvedValue(123) }, $transaction: (jobs: Promise<any>[]) => Promise.all(jobs) };
    const result = await new AuditService(prisma as any).list({ ...query(), page: 2 });
    expect(result.pagination).toEqual({ total: 123, totalPages: 5, page: 2, limit: 30 });
    const args = prisma.operationalAuditLog.findMany.mock.calls[0][0];
    expect(args.orderBy).toEqual([{ createdAt: 'asc' }, { id: 'asc' }]);
    expect(args.take).toBe(30); expect(args.skip).toBe(30);
    expect(args.where.createdAt).toEqual({ gte: new Date(query().from), lte: new Date(query().to) });
    expect(result.items[0]).toMatchObject({
      actor: { id: 3, fullName: 'Tên lúc đăng nhập', username: 'admin' },
      activity: { operation: 'Đăng nhập', path: '/api/auth/login', outcome: 'Thành công' },
    });
    expect(result.items.every(row => !('newValue' in row))).toBe(true);
    expect(JSON.stringify(result)).not.toContain('secret');
    expect(args.select.actor.select).not.toHaveProperty('passwordHash');
  });
  it('downloads every filtered record across batches and escapes CSV formulas', async () => {
    const rows = Array.from({ length: 501 }, (_, index) => ({ id: 501 - index, createdAt: new Date(), actor: { fullName: '=CMD()', username: 'admin' }, action: 'END', entityType: 'MANAGEMENT_UNIT_MANAGER_ASSIGNMENT', entityId: 1, reason: 'Một, "nội dung"' }));
    const prisma = { operationalAuditLog: { findFirst: jest.fn().mockResolvedValue({ id: 501 }), findMany: jest.fn().mockResolvedValueOnce(rows.slice(0, 500)).mockResolvedValueOnce(rows.slice(500)).mockResolvedValueOnce([]) } };
    const chunks: string[] = [];
    for await (const chunk of new AuditService(prisma as any).exportCsv(query())) chunks.push(chunk);
    expect(chunks).toHaveLength(502);
    expect(chunks[1]).toContain('"\'=CMD()"');
    expect(prisma.operationalAuditLog.findMany.mock.calls[1][0].where.AND[1]).toEqual({ id: { lte: 501 } });
    expect(prisma.operationalAuditLog.findMany.mock.calls[1][0]).toMatchObject({ cursor: { id: 2 }, skip: 1, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    expect(csvCell('a,"b"')).toBe('"a,""b"""');
  });
});
