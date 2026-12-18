import { validateSync } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { requestPermission, PERMISSION_SCREENS, TCG_UNIT_ACTIONS } from '../permissions/permission-catalog';
import { CreateExplanationDto, ReviewExplanationDto, SaveExplanationDto } from './explanation.dto';
import { ExplanationsService } from './explanations.service';
import { Role, Unit } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { qualifiesForExplanation } from './explanation-automation';

describe('UC21 validation and permission boundaries', () => {
  it.each([
    ['GET', '/exception-explanations', 'view'],
    ['GET', '/exception-explanations/2/documents/3', 'view'],
    ['GET', '/exception-explanations/reminders', 'view'],
    ['PATCH', '/exception-explanations/reminders/3/read', 'view'],
    ['POST', '/exception-explanations', 'create'],
    ['PATCH', '/exception-explanations/2/draft', 'edit'],
    ['POST', '/exception-explanations/2/submit', 'edit'],
    ['POST', '/exception-explanations/2/review', 'approve'],
  ])('maps %s %s to %s', (method, path, action) => {
    expect(requestPermission(path, method, {}, {})).toMatchObject({ screens: ['exceptionExplanations'], action });
  });
  it('allows A04 to be explicitly granted view/edit, without approval or creation', () => {
    expect(TCG_UNIT_ACTIONS.exceptionExplanations).toEqual(['view', 'edit']);
    expect(PERMISSION_SCREENS.find(row => row.key === 'exceptionExplanations')?.actions).toEqual(['view', 'create', 'edit', 'approve']);
  });
  it('opens automatic requests for confirmed UC19 violations and red scheduling gaps', () => {
    expect(qualifiesForExplanation('MISSING', 'VIOLATION')).toBe(true);
    expect(qualifiesForExplanation('MISSING', 'REVIEW', { scheduleGap: { active: true, level: 'ALERT' } })).toBe(true);
    expect(qualifiesForExplanation('MISSING', 'REVIEW', { scheduleGap: { active: true, level: 'REMINDER' } })).toBe(false);
    expect(qualifiesForExplanation('FUEL', 'VIOLATION')).toBe(true);
    expect(qualifiesForExplanation('FUEL', 'REVIEW')).toBe(false);
    expect(qualifiesForExplanation('PURPOSE', 'VIOLATION')).toBe(true);
    expect(qualifiesForExplanation('PURPOSE', 'INSUFFICIENT')).toBe(false);
    expect(qualifiesForExplanation('GPS', 'VIOLATION')).toBe(false);
  });
  it('rejects a client-supplied status, invalid source, foreign document types and missing version', () => {
    expect(validateSync(plainToInstance(CreateExplanationDto, { source: 'ALERT', sourceId: -1, requestText: [] })).length).toBeGreaterThan(0);
    expect(validateSync(plainToInstance(SaveExplanationDto, { cause: '', result: '', documentIds: ['2'] })).length).toBeGreaterThan(0);
    expect(validateSync(plainToInstance(ReviewExplanationDto, { expectedVersion: 0, decision: 'OPEN', note: 'x' })).length).toBeGreaterThan(0);
    expect(validateSync(plainToInstance(SaveExplanationDto, { expectedVersion: 1, cause: '', result: '', documentIds: [1, 1] })).length).toBeGreaterThan(0);
  });
  it('fails before querying data when a legacy user has no explicit UC21 permission', async () => {
    const db = { fleetExceptionExplanation: { findMany: jest.fn() } };
    const service = new ExplanationsService(db as unknown as PrismaService);
    await expect(service.list({ limit: 10 }, { id: 7, role: Role.FARM_MANAGER, unit: Unit.KOUN_MOM })).rejects.toThrow('Chưa được cấp quyền');
    expect(db.fleetExceptionExplanation.findMany).not.toHaveBeenCalled();
  });
});
