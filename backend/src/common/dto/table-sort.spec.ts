import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { DailyReportFilterDto } from '../../daily-reports/daily-reports.dto';
import { ConfirmationFilterDto } from '../../operation-confirmations/dto/confirmation-filter.dto';
import { FleetHistoryFilterDto } from '../../vehicles/dto/fleet-history-filter.dto';
import { AuditQueryDto } from '../../audit/audit-query.dto';
import { FleetWorkFilterDto } from '../../fleet-work/fleet-work.dto';
import { ExceptionFilterDto } from '../../fleet-operations/work-exceptions.dto';
import { DispatchExportDto } from '../../dashboard/dto/dispatch-export.dto';
import { Role, Unit } from '@prisma/client';
import { OperationConfirmationsService } from '../../operation-confirmations/operation-confirmations.service';

it.each([DailyReportFilterDto, ConfirmationFilterDto, FleetHistoryFilterDto, AuditQueryDto, FleetWorkFilterDto, ExceptionFilterDto, DispatchExportDto])('validates direction and defaults %p to ascending', (Dto: any) => {
  expect((plainToInstance(Dto, {}) as any).sortDirection).toBe('asc');
  for (const sortDirection of ['asc', 'desc']) {
    expect(validateSync(plainToInstance(Dto, { sortDirection }) as object).some(error => error.property === 'sortDirection')).toBe(false);
  }
  for (const sortDirection of ['DESC; DROP TABLE users', 'random', '', 1, ['desc']]) {
    expect(validateSync(plainToInstance(Dto, { sortDirection }) as object).some(error => error.property === 'sortDirection')).toBe(true);
  }
});

it.each(['asc', 'desc'] as const)('sorts confirmations %s before server pagination with stable ties', async sortDirection => {
  const db = { operationConfirmation: { findMany: jest.fn().mockResolvedValue([]), count: jest.fn().mockResolvedValue(90) } };
  const service = new OperationConfirmationsService(db as never);
  await service.findAll(plainToInstance(ConfirmationFilterDto, { page: 2, limit: 30, sortDirection }), { id: 1, role: Role.SUPER_ADMIN, unit: Unit.TOAN_KLH });
  expect(db.operationConfirmation.findMany).toHaveBeenCalledWith(expect.objectContaining({ orderBy: [{ createdAt: sortDirection }, { id: sortDirection }], skip: 30, take: 30 }));
});
