import { checkExceptionDate, exceptionStart } from './exception-start';
import { WorkExceptionsService } from './work-exceptions.service';

describe('first day for UC19–21', () => {
  const original = process.env.FLEET_EXCEPTION_START_ON;
  beforeEach(() => { process.env.FLEET_EXCEPTION_START_ON = '2026-12-21'; });
  afterEach(() => {
    if (original === undefined) delete process.env.FLEET_EXCEPTION_START_ON;
    else process.env.FLEET_EXCEPTION_START_ON = original;
  });

  it('uses midnight in Vietnam, including Excel timestamps', () => {
    expect(() => checkExceptionDate(new Date('2026-12-20T16:59:59Z'))).toThrow('21/12/2026');
    expect(() => checkExceptionDate(new Date('2026-12-20T17:00:00Z'))).not.toThrow();
    expect(exceptionStart('2026-12-01')).toBe('2026-12-21');
    expect(exceptionStart('2027-01-01')).toBe('2027-01-01');
  });

  it('skips old queued and manual checks before accessing source records', async () => {
    const service = new WorkExceptionsService({} as never);
    await expect(service['evaluate']([{ id: 1, complexCode: 'KM' }], { from: '2026-12-01', to: '2026-12-20' })).resolves.toBeUndefined();
  });
});
