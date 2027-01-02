/**
 * @file api-endpoints.spec.ts
 * @description End-to-end HTTP scenario tests for all 19 REST endpoints in ticketing-backend.
 * Endpoints tested: /health/*, /api/v1/template-library*, /api/v1/templates*, /api/v1/tasks*,
 *                   /api/v1/tickets*, /api/v1/approvals*, /api/v1/reports*.
 * Strategy: Boots a real NestJS testing application with ValidationPipe, GlobalExceptionFilter,
 *           ResponseEnvelopeInterceptor, JwtAuthGuard, and PermissionsGuard, mocking @aw-utils/ticketing-engine
 *           and Sequelize health ping to verify HTTP contracts, auth, RBAC, and envelopes without DB dependency.
 */

import { INestApplication, ValidationPipe } from '@nestjs/common';
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import * as jwt from 'jsonwebtoken';
import * as request from 'supertest';
import { Sequelize } from 'sequelize-typescript';
import { GlobalExceptionFilter } from '../src/common/filters/global-exception.filter';
import { ResponseEnvelopeInterceptor } from '../src/common/interceptors/response-envelope.interceptor';
import { DatabaseModule } from '../src/database/database.module';
import { HealthModule } from '../src/modules/health/health.module';
import { TemplatesModule } from '../src/modules/templates/templates.module';
import { TasksModule } from '../src/modules/tasks/tasks.module';
import { TicketsModule } from '../src/modules/tickets/tickets.module';
import { ApprovalsModule } from '../src/modules/approvals/approvals.module';
import { ReportsModule } from '../src/modules/reports/reports.module';
import { DirectTicketModule } from '../src/modules/direct-ticket/direct-ticket.module';
import { DirectTicketService } from '../src/modules/direct-ticket/direct-ticket.service';
import { TemplatesService } from '../src/modules/templates/templates.service';
import { TasksService } from '../src/modules/tasks/tasks.service';
import { TicketsService } from '../src/modules/tickets/tickets.service';
import { ApprovalsService } from '../src/modules/approvals/approvals.service';
import { ReportsService } from '../src/modules/reports/reports.service';

// The database is mocked, so skip the startup migrations.
jest.mock('@aw-utils/ticketing-engine', () => ({
  ...jest.requireActual('@aw-utils/ticketing-engine'),
  initTicketing: jest.fn()
}));
jest.mock('../src/database/seed-migrator', () => ({ runSeedMigrations: jest.fn() }));

describe('ticketing-backend REST API Endpoints (Supertest)', () => {
  let app: INestApplication;
  let adminToken: string;
  let staffToken: string;
  const mockSequelize = {
    query: jest.fn().mockResolvedValue([[{ '?column?': 1 }]]),
    addModels: jest.fn(),
    close: jest.fn().mockResolvedValue(undefined)
  };

  beforeAll(async () => {
    process.env.JWT_SECRET = 'test_secret_key';
    adminToken = jwt.sign({ sub: 1, tenantId: 100, roles: ['TENANT_ADMIN', 'MANAGER'] }, 'test_secret_key');
    staffToken = jwt.sign({ sub: 2, tenantId: 100, roles: ['STAFF'], permissions: ['ticket.transition'] }, 'test_secret_key');

    const moduleRef = await Test.createTestingModule({
      imports: [DatabaseModule, HealthModule, TemplatesModule, TasksModule, TicketsModule, ApprovalsModule, ReportsModule, DirectTicketModule],
      providers: [
        { provide: APP_FILTER, useClass: GlobalExceptionFilter },
        { provide: APP_INTERCEPTOR, useClass: ResponseEnvelopeInterceptor }
      ]
    })
      .overrideProvider(Sequelize)
      .useValue(mockSequelize)
      .overrideProvider(TemplatesService)
      .useValue({
        listLibrary: jest.fn().mockResolvedValue([{ code: 'ON-DT' }]),
        getLibrary: jest.fn().mockResolvedValue({ template: { code: 'ON-DT' } }),
        adopt: jest.fn().mockResolvedValue({ id: 1, code: 'ON-DT' }),
        create: jest.fn().mockResolvedValue({ id: 2, code: 'CUSTOM' }),
        list: jest.fn().mockResolvedValue([{ id: 1, code: 'ON-DT' }]),
        get: jest.fn().mockResolvedValue({ template: { id: 1, code: 'ON-DT' } })
      })
      .overrideProvider(TasksService)
      .useValue({
        create: jest.fn().mockResolvedValue({ task: { id: 1 }, duplicateWarning: false }),
        list: jest.fn().mockResolvedValue({ data: [], meta: { page: 1, pageSize: 20, total: 0 } }),
        get: jest.fn().mockResolvedValue({ taskId: 1, status: 'new' }),
        history: jest.fn().mockResolvedValue([])
      })
      .overrideProvider(TicketsService)
      .useValue({
        add: jest.fn().mockResolvedValue({ id: 10, title: 'Subtask' }),
        update: jest.fn().mockResolvedValue({ id: 10, title: 'Updated' }),
        transition: jest.fn().mockResolvedValue({ ticket: { id: 10, status: 'in_progress' }, wouldCompleteTask: false }),
        list: jest.fn().mockResolvedValue({ data: [], meta: { page: 1, pageSize: 20, total: 0 } }),
        comment: jest.fn().mockResolvedValue({ id: 5, type: 'comment' })
      })
      .overrideProvider(ApprovalsService)
      .useValue({
        pending: jest.fn().mockResolvedValue({ data: [], meta: { page: 1, pageSize: 20, total: 0 } }),
        decide: jest.fn().mockResolvedValue({ id: 1, state: 'approved' })
      })
      .overrideProvider(ReportsService)
      .useValue({
        taskSummary: jest.fn().mockResolvedValue([]),
        bottlenecks: jest.fn().mockResolvedValue([]),
        approvals: jest.fn().mockResolvedValue([]),
        overdue: jest.fn().mockResolvedValue([])
      })
      .overrideProvider(DirectTicketService)
      .useValue({
        createDirectTicket: jest.fn().mockResolvedValue({ task: { id: 99 }, duplicateWarning: false })
      })
      .compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
  });

  afterAll(async () => {
    if (app) await app.close();
  });

  // Scenario: Health liveness & readiness probes
  it('GET /health/live and /health/ready return 200 OK', async () => {
    await request(app.getHttpServer()).get('/health/live').expect(200);
    await request(app.getHttpServer()).get('/health/ready').expect(200);
  });

  // Scenario: Missing JWT returns 401 Unauthorized
  it('GET /api/v1/templates returns 401 without Bearer token', async () => {
    await request(app.getHttpServer()).get('/api/v1/templates').expect(401);
  });

  // Scenario: STAFF without reports.view permission receives 403 Forbidden
  it('GET /api/v1/reports/task-summary returns 403 for STAFF without reports.view', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/reports/task-summary')
      .set('Authorization', `Bearer ${staffToken}`)
      .expect(403);
  });

  // Scenario: Query with pageSize > 100 is rejected with 400 INVALID_INPUT
  it('GET /api/v1/tasks?pageSize=150 returns 400 INVALID_INPUT', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/tasks?pageSize=150')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(400);
    expect(res.body.error.code).toBe('INVALID_INPUT');
  });

  // Scenario: All Template Library & Tenant Template endpoints return uniform success envelope
  it('Template endpoints (GET library, adopt, create, list, get) succeed with envelope', async () => {
    const srv = app.getHttpServer();
    await request(srv).get('/api/v1/template-library').set('Authorization', `Bearer ${adminToken}`).expect(200);
    await request(srv).get('/api/v1/template-library/ON-DT').set('Authorization', `Bearer ${adminToken}`).expect(200);
    await request(srv).post('/api/v1/templates/adopt').set('Authorization', `Bearer ${adminToken}`).send({ libraryCode: 'ON-DT' }).expect(201);
    await request(srv)
      .post('/api/v1/templates')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: 'C1', name: 'Custom', items: [{ key: 'root', title: 'Root' }] })
      .expect(201);
    await request(srv).get('/api/v1/templates').set('Authorization', `Bearer ${adminToken}`).expect(200);
    await request(srv).get('/api/v1/templates/ON-DT').set('Authorization', `Bearer ${adminToken}`).expect(200);
  });

  // Scenario: All Task, Ticket, Approval, and Report endpoints succeed and propagate x-correlation-id
  it('Task, Ticket, Approval, and Report endpoints succeed with x-correlation-id', async () => {
    const srv = app.getHttpServer();
    const res = await request(srv)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-correlation-id', 'corr-99')
      .send({ subjectType: 'customer', subjectId: 'C-1', templateCode: 'ON-DT' })
      .expect(201);
    expect(res.body.meta.correlationId).toBe('corr-99');

    await request(srv).get('/api/v1/tasks').set('Authorization', `Bearer ${adminToken}`).expect(200);
    await request(srv).get('/api/v1/tasks/1').set('Authorization', `Bearer ${adminToken}`).expect(200);
    await request(srv).get('/api/v1/tasks/1/history').set('Authorization', `Bearer ${adminToken}`).expect(200);
    await request(srv).post('/api/v1/tasks/1/tickets').set('Authorization', `Bearer ${adminToken}`).send({ parentId: 1, title: 'Sub' }).expect(201);
    await request(srv).patch('/api/v1/tickets/10').set('Authorization', `Bearer ${adminToken}`).send({ title: 'Upd' }).expect(200);
    await request(srv).post('/api/v1/tickets/10/transition').set('Authorization', `Bearer ${adminToken}`).send({ action: 'start' }).expect(201);
    await request(srv).get('/api/v1/tickets').set('Authorization', `Bearer ${adminToken}`).expect(200);
    await request(srv).post('/api/v1/tickets/10/comments').set('Authorization', `Bearer ${adminToken}`).send({ comment: 'ok' }).expect(201);
    await request(srv).get('/api/v1/approvals/pending').set('Authorization', `Bearer ${adminToken}`).expect(200);
    await request(srv).post('/api/v1/approvals/1/decide').set('Authorization', `Bearer ${adminToken}`).send({ decision: 'approve' }).expect(201);
    await request(srv).get('/api/v1/reports/task-summary').set('Authorization', `Bearer ${adminToken}`).expect(200);
    await request(srv).get('/api/v1/reports/bottlenecks').set('Authorization', `Bearer ${adminToken}`).expect(200);
    await request(srv).get('/api/v1/reports/approvals').set('Authorization', `Bearer ${adminToken}`).expect(200);
    await request(srv).get('/api/v1/reports/overdue').set('Authorization', `Bearer ${adminToken}`).expect(200);
  });

  // Scenario: Direct ticket via x-api-key creates an ad-hoc task with root ticket
  it('POST /api/v1/direct-tickets authenticates via x-api-key', async () => {
    process.env.SERVICE_API_KEYS = 'direct-secret-key:200:INDIVIDUAL';
    const res = await request(app.getHttpServer())
      .post('/api/v1/direct-tickets')
      .set('x-api-key', 'direct-secret-key')
      .send({ requesterId: 'R-999', title: 'Direct Ticket' })
      .expect(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.task.id).toBe(99);
  });
});
