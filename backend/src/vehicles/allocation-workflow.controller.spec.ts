import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request = require('supertest');
import { AllocationWorkflowController } from './allocation-workflow.controller';
import { AllocationWorkflowService } from './allocation-workflow.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';

describe('vehicle request HTTP routes', () => {
  let app: INestApplication;
  const service = { planRequest: jest.fn().mockResolvedValue({ id: 123 }) };
  beforeAll(async () => {
    const module = await Test.createTestingModule({ controllers: [AllocationWorkflowController], providers: [{ provide: AllocationWorkflowService, useValue: service }] })
      .overrideGuard(JwtAuthGuard).useValue({ canActivate: () => true })
      .overrideGuard(RolesGuard).useValue({ canActivate: () => true }).compile();
    app = module.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
  });
  afterAll(async () => { await app.close(); });
  it.each(['propose', 'decide', 'reopen'])('routes %s to request planning rather than asset handover', async action => {
    const body = { action, plan: 'UNMET', note: 'Không có nguồn', expectedUpdatedAt: '2026-11-10T00:00:00.000Z' };
    await request(app.getHttpServer()).patch('/allocation-workflow/requests/123').send(body).expect(200);
    expect(service.planRequest).toHaveBeenLastCalledWith(123, body, null);
  });
  it('rejects an unknown plan at the HTTP boundary', async () => {
    await request(app.getHttpServer()).patch('/allocation-workflow/requests/123').send({ action: 'decide', plan: 'UNKNOWN', note: 'test', expectedUpdatedAt: 'test' }).expect(400);
  });
});
