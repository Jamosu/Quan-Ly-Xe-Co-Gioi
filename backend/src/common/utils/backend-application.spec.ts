import { Application, Role, WorkOrderCategory } from '@prisma/client';
import { AuthService } from '../../auth/auth.service';
import { JwtStrategy } from '../../auth/strategies/jwt.strategy';
import { assertBackendApplication, backendApplication, backendDispatchScope } from './backend-application';
import { WorkOrdersService } from '../../work-orders/work-orders.service';
import { DispatchOrdersService } from '../../dispatch-orders/dispatch-orders.service';

const original = process.env.BACKEND_APPLICATION;
afterEach(() => { if (original === undefined) delete process.env.BACKEND_APPLICATION; else process.env.BACKEND_APPLICATION = original; });

it.each([Application.FLEET, Application.UNIT_DISPATCH])('rejects a web login and signed user of the other application on %s', async application => {
  process.env.BACKEND_APPLICATION = application;
  const other = application === Application.FLEET ? Application.UNIT_DISPATCH : Application.FLEET;
  const db = { user: { findUnique: jest.fn().mockResolvedValue({ id: 1, application: other, role: Role.SUPER_ADMIN, isActive: true }) } };
  await expect(new AuthService(db as never, {} as never).login({ username: 'test', password: 'test-only', application: other })).rejects.toThrow('phần mềm này');
  expect(db.user.findUnique).not.toHaveBeenCalled();
  const strategy = new JwtStrategy(db as never);
  await expect(strategy.validate({ sub: 1, username: 'test', role: Role.SUPER_ADMIN, unit: 'KOUN_MOM', application: other })).rejects.toThrow('phần mềm này');
  const extract = (strategy as any)._jwtFromRequest;
  expect(extract({ headers: {}, cookies: { access_token: 'fleet-cookie', unit_dispatch_token: 'dispatch-cookie' } })).toBe(application === Application.FLEET ? 'fleet-cookie' : 'dispatch-cookie');
});

it('keeps shared driver accounts usable through a Dispatch-issued mobile session', () => {
  process.env.BACKEND_APPLICATION = Application.UNIT_DISPATCH;
  expect(() => assertBackendApplication(Application.FLEET, Role.DRIVER)).not.toThrow();
  expect(() => assertBackendApplication(Application.FLEET, Role.FARM_MANAGER)).toThrow();
});

it('partitions background scans, preserving legacy Fleet orders without a work task', () => {
  process.env.BACKEND_APPLICATION = Application.UNIT_DISPATCH;
  expect(backendDispatchScope()).toEqual({ workTask: { is: { category: WorkOrderCategory.UNIT_DISPATCH } } });
  process.env.BACKEND_APPLICATION = Application.FLEET;
  expect(backendDispatchScope()).toEqual({ OR: [{ workTask: { is: { category: { not: WorkOrderCategory.UNIT_DISPATCH } } } }, { workTask: { is: null } }] });
  process.env.BACKEND_APPLICATION = 'invalid'; expect(backendApplication).toThrow('BACKEND_APPLICATION');
});

it.each([Application.FLEET, Application.UNIT_DISPATCH])('applies %s scope to report and delay workers', async application => {
  process.env.BACKEND_APPLICATION = application;
  const db = { dispatchOrder: { findMany: jest.fn().mockResolvedValue([]) } };
  await new WorkOrdersService(db as never, {} as never).scanDailyReportDeadlines();
  await new DispatchOrdersService(db as never).checkDelayedOrders();
  expect(db.dispatchOrder.findMany).toHaveBeenCalledTimes(3);
  for (const [query] of db.dispatchOrder.findMany.mock.calls as any[]) expect(query.where.AND).toContainEqual(backendDispatchScope());
});
