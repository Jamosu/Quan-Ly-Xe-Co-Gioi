const assert = require('node:assert/strict');
const { randomUUID, randomBytes } = require('node:crypto');
const { readFile, mkdir, unlink } = require('node:fs/promises');
const { resolve } = require('node:path');
const http = require('node:http');
const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcrypt');
require('dotenv').config();

const target = new URL(process.env.FLEET_TEST_DATABASE_URL || process.env.DATABASE_URL);
if (!process.env.FLEET_TEST_DATABASE_URL) target.pathname = '/fleet_test';
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(target.hostname));
assert.equal(target.pathname, '/fleet_test');
process.env.DATABASE_URL = String(target);
const client = new PrismaClient({ datasourceUrl: String(target) });
const rollback = new Error('Roll back work plan verification');
const sourceKeys = new Set();
const outcomes = [];
const passed = message => { outcomes.push(message); console.log(message); };

async function check(tx) {
  const [connection] = await tx.$queryRaw`SELECT DATABASE() AS name`;
  assert.equal(connection.name, 'fleet_test');
  const codes = ['CG-KM-XN-BO-AD', 'CG-KM-CGLD-DP'];
  const units = await tx.driverManagementUnit.findMany({
    where: { code: { in: codes }, status: 'ACTIVE', level: 'TEAM' },
    include: { responsibleEmployee: { include: { accounts: { where: { application: 'FLEET', isActive: true } } } } },
  });
  assert.equal(units.length, 2);
  const cow = units.find(row => row.code === codes[0]);
  const cgl = units.find(row => row.code === codes[1]);
  const head = cgl.responsibleEmployee.accounts.find(row => row.permissionGroupId);
  assert.ok(head);
  const admin = await tx.user.findFirstOrThrow({ where: { username: 'admin', role: 'SUPER_ADMIN', application: 'FLEET', isActive: true, permissionGroupId: null } });
  const planner = await tx.user.findFirstOrThrow({ where: { application: 'FLEET', isActive: true, permissionGroup: { code: 'A05' } } });
  const group = await tx.fleetPermissionGroup.findUniqueOrThrow({ where: { id: planner.permissionGroupId } });
  const headGroup = await tx.fleetPermissionGroup.findUniqueOrThrow({ where: { id: head.permissionGroupId } });
  const job = await tx.catalogItem.findFirstOrThrow({ where: { type: 'DISPATCH_JOB_ITEM', status: 'HOAT_DONG', metadataJson: { path: '$.usage', equals: 'WORK' } } });
  const password = randomBytes(18).toString('base64url');
  const passwordHash = await bcrypt.hash(password, 4);
  await tx.user.updateMany({ where: { id: { in: [admin.id, planner.id, head.id] } }, data: { passwordHash } });
  await tx.user.update({ where: { id: planner.id }, data: { enterpriseId: null } });
  await tx.driverManagementAccessScope.updateMany({ where: { userId: planner.id, isManagerProjection: false }, data: { complexCode: cgl.complexCode, managementUnitId: cgl.id } });
  await tx.fleetPermissionGroup.update({ where: { id: group.id }, data: { permissions: { ...group.permissions, workPlans: ['view','create','edit'], workAssignments: ['view'], catalogs: ['view'] } } });
  await tx.fleetPermissionGroup.update({ where: { id: headGroup.id }, data: { permissions: { ...headGroup.permissions, workPlans: ['view','edit'], dailyReports: ['view','edit','confirm','cancel'] } } });

  const proxy = new Proxy(tx, { get(target, key) {
    if (key === '$transaction') return work => typeof work === 'function' ? work(proxy) : Promise.all(work);
    return Reflect.get(target, key);
  } });
  const { Test } = require('@nestjs/testing');
  const { ValidationPipe } = require('@nestjs/common');
  const { AppModule } = require('../dist/app.module');
  const { PrismaService } = require('../dist/prisma/prisma.service');
  const { TransformInterceptor } = require('../dist/common/interceptors/transform.interceptor');
  const { HttpExceptionFilter } = require('../dist/common/filters/http-exception.filter');
  const module = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(PrismaService).useValue(proxy).compile();
  const app = module.createNestApplication({ logger: false });
  app.setGlobalPrefix('api');
  app.enableCors({ origin: true, credentials: true });
  app.use(require('cookie-parser')());
  if (process.env.CHECK_BROWSER !== '0') app.use((req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    const request = http.request({ hostname: '127.0.0.1', port: 5173, path: req.url, method: req.method, headers: { ...req.headers, host: 'localhost:5173' } }, response => {
      res.writeHead(response.statusCode, response.headers);
      response.pipe(res);
    });
    request.on('error', () => { if (!res.headersSent) res.status(502).end(); });
    req.pipe(request);
  });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, transformOptions: { enableImplicitConversion: true } }));
  app.useGlobalInterceptors(new TransformInterceptor());
  app.useGlobalFilters(new HttpExceptionFilter());
  await app.listen(0, '127.0.0.1');
  const origin = 'http://127.0.0.1:' + app.getHttpServer().address().port;
  let browser;
  try {
    const api = async (method, path, token, data, status = 200) => {
      const isForm = data instanceof FormData;
      const headers = { ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(data && !isForm ? { 'Content-Type': 'application/json' } : {}) };
      const response = await fetch(origin + '/api' + path, { method, headers, signal: AbortSignal.timeout(12000), body: isForm ? data : data && JSON.stringify(data) });
      if (response.status !== status) {
        const error = await response.json().catch(() => ({}));
        throw new Error(method + ' ' + path + ': received ' + response.status + ', expected ' + status + ' ' + JSON.stringify(error.message));
      }
      if (response.headers.get('content-type')?.includes('spreadsheetml')) return Buffer.from(await response.arrayBuffer());
      return (await response.json()).data;
    };
    const login = async account => (await api('POST', '/auth/login', null, { username: account.username, password }));
    const route = '/fleet-work-plans';
    await api('GET', route, null, undefined, 401);
    const [adminAuth, planAuth, headAuth] = await Promise.all([login(admin), login(planner), login(head)]);
    const adminToken = adminAuth.accessToken;
    const planToken = planAuth.accessToken;
    const headToken = headAuth.accessToken;
    const workCatalogUrl = '/catalogs/work/' + encodeURIComponent(job.id);
    const workCatalogData = {
      type: job.type, code: job.code, name: job.name, parentCode: job.parentCode,
      status: job.status, description: job.description, usage: 'WORK',
      targetUnit: job.metadataJson?.targetUnit, design: job.metadataJson?.design, vehicleHint: job.metadataJson?.vehicleHint,
    };
    const translatedWork = { en: 'Grade farm roads', km: 'ឈូសឆាយផ្លូវកសិកម្ម' };
    await api('PUT', workCatalogUrl, planToken, { ...workCatalogData, nameKm: translatedWork.km }, 403);
    await api('PUT', workCatalogUrl, adminToken, { ...workCatalogData, nameEn: 'a'.repeat(192) }, 400);
    await api('PUT', workCatalogUrl, adminToken, { ...workCatalogData, nameEn: ' ' + translatedWork.en + ' ', nameKm: '' });
    const savedWorkCatalog = await api('PUT', workCatalogUrl, adminToken, workCatalogData);
    assert.equal(savedWorkCatalog.name, job.name);
    assert.equal(savedWorkCatalog.metadataJson.nameEn, translatedWork.en);
    assert.equal(savedWorkCatalog.metadataJson.nameKm, undefined);
    const readOnlyCatalog = await api('GET', '/catalogs/work', planToken);
    assert.equal(readOnlyCatalog.jobs.find(row => row.id === job.id).metadataJson.nameEn, translatedWork.en);
    await tx.catalogItem.update({ where: { id: job.id }, data: { metadataJson: {
      ...savedWorkCatalog.metadataJson, nameEnSource: 'GOOGLE_TRANSLATE',
      nameKm: 'បកប្រែដោយម៉ាស៊ីន', nameKmSource: 'GOOGLE_TRANSLATE',
    } } });
    passed('API validates work translations and preserves omitted languages on existing catalog saves');

    const ref = await api('GET', route + '/context', planToken);
    assert.deepEqual(ref.planningUnits.map(row => row.id), [cgl.id]);
    const xlsx = await api('GET', route + '/template', planToken);
    const output = resolve('../outputs/unit-work-plan');
    await mkdir(output, { recursive: true });
    const source = await readFile(resolve('../docs/ỦI ĐƯỜNG THÁNG 10.xlsx'));
    const form = new FormData();
    form.append('file', new Blob([source]), 'ỦI ĐƯỜNG THÁNG 10.xlsx');
    const preview = await api('POST', route + '/preview', planToken, form, 201);
    assert.equal(preview.items.length, 43);
    assert.equal(preview.items.find(row => row.workLocation === '7.2').expectedEndDate, '31/11/2026');
    await api('POST', route + '/preview', headToken, form, 403);
    passed('API upload Excel 43 lines, invalid date and permissions');

    const { sourceRow, quantityInput, ...previewItem } = preview.items[0];
    const item = { ...previewItem, jobId: job.id, notes: 'Ghi chú kiểm tra' };
    const data = { mode: 'manual', title: 'Bảng kế hoạch kiểm thử', clientRequestId: randomUUID(), managementUnitId: String(cgl.id), itemsJson: JSON.stringify([item]) };
    await api('POST', route, planToken, { ...data, managementUnitId: String(cow.id) }, 403);
    const plan = await api('POST', route, planToken, data, 201);
    assert.equal(plan.requestingUnitId, plan.managementUnitId);
    assert.equal((await api('GET', route + '/' + plan.id, planToken)).displayStatus, 'DRAFT');
    assert.equal((await api('POST', route, planToken, data, 201)).id, plan.id);
    await api('PUT', route + '/' + plan.id + '/review', planToken, { expectedVersion: plan.version, items: [item] }, 403);
    const sent = await api('PUT', route + '/' + plan.id + '/send', planToken, { expectedVersion: plan.version, items: [item] });
    assert.equal(sent.extractionStatus, 'SUBMITTED');
    assert.equal((await api('GET', route + '/' + plan.id, planToken)).displayStatus, 'IN_REVIEW');
    const alert = await tx.alertEvent.findUniqueOrThrow({ where: { dedupeKey: 'FLEET_PLAN_SUBMITTED:' + plan.id } });
    assert.equal(alert.metadataJson.recipientId, head.id);
    const review = { expectedVersion: sent.version, items: [item] };
    await api('PUT', route + '/' + plan.id + '/review', headToken, review);
    await api('PUT', route + '/' + plan.id + '/review', headToken, review, 409);
    const batch = await tx.fleetWorkBatch.findFirstOrThrow({ where: { planId: plan.id } });
    assert.equal(batch.notes, item.notes);
    assert.equal((await api('GET', route + '/' + plan.id, planToken)).displayStatus, 'WORK_CREATED');
    const pendingQuery = new URLSearchParams({ startAt: batch.startDate.toISOString(), endAt: new Date(+batch.startDate + 86400000).toISOString(),
      managementUnitId: String(cgl.id), search: batch.title, limit: 100 });
    const pendingPlan = await api('GET', '/fleet-work/pending?' + pendingQuery, planToken);
    assert.equal(pendingPlan.items.find(row => row.id === batch.id)?.displayStatus, 'PENDING_ASSIGNMENT');
    await api('GET', '/fleet-work/pending?' + new URLSearchParams({ ...Object.fromEntries(pendingQuery), managementUnitId: cow.id }), planToken, undefined, 403);
    await tx.fleetPermissionGroup.update({ where: { id: group.id }, data: { permissions: { ...group.permissions, workPlans: ['view','create','edit'], workAssignments: ['view','create','edit'], dailyReports: ['view','create'] } } });
    const excel = new FormData();
    for (const [key, value] of Object.entries({ ...data, mode: 'file', clientRequestId: randomUUID() })) excel.append(key, value);
    excel.append('file', new Blob([source]), 'ỦI ĐƯỜNG THÁNG 10.xlsx');
    const direct = await api('POST', route, planToken, excel, 201);
    assert.ok(direct.sourceFilePath);
    sourceKeys.add(direct.sourceFilePath);
    const document = await fetch(origin + '/api' + route + '/' + direct.id + '/source', { headers: { Authorization: 'Bearer ' + planToken } });
    assert.equal(document.status, 200);
    assert.deepEqual(Buffer.from(await document.arrayBuffer()), source);
    await api('PUT', route + '/' + direct.id + '/review', planToken, { expectedVersion: direct.version, items: [item] });
    passed('API unit isolation, submit, mechanical review, direct batch creation and duplicate protection');
    const checkDiaryChain = require('./check-plan-diary-chain.cjs');
    const chain = await checkDiaryChain({ api, tx, cgl, item, plan: direct, planToken, headToken, adminToken, headId: head.id, password, passwordHash });
    const banana = await tx.driverManagementUnit.findUniqueOrThrow({ where: { complexCode_code: { complexCode: cow.complexCode, code: 'CG-KM-XN-CHUOI-DP1' } } });
    const ordered = await checkDiaryChain.checkUnitCodeOrder({ api, tx, adminToken, units: [cow, banana], date: chain.date });
    passed('API XN Bò AD and XN Chuối DP1: plan order, work order, reversed diary order');
    const sameUnitPlan = await api('POST', route, adminToken, {
      ...data, title: 'Kế hoạch cùng đơn vị do người khác lập', clientRequestId: randomUUID(),
    }, 201);
    const visiblePlans = await api('GET', route, planToken);
    assert.ok(visiblePlans.some(row => row.id === sameUnitPlan.id));
    for (const outside of ordered) {
      assert.ok(!visiblePlans.some(row => row.id === outside.plan.id));
      await api('GET', route + '/' + outside.plan.id, planToken, undefined, 403);
    }
    passed('API lists plans by unit grant across creators and rejects out-of-scope detail');
    const combinedDiaryPath = '/daily-reports?includeActivity=1&limit=1&date=' + chain.date;
    const combined = await api('GET', combinedDiaryPath, adminToken);
    const awaiting = await api('GET', combinedDiaryPath + '&status=SUBMITTED_ON_TIME', adminToken);
    assert.ok(combined.statusCounts.SUBMITTED_ON_TIME >= 2);
    assert.equal(combined.total, Object.values(combined.statusCounts).reduce((sum, value) => sum + value, 0));
    assert.deepEqual(awaiting.statusCounts, combined.statusCounts);
    assert.equal(awaiting.total, combined.statusCounts.SUBMITTED_ON_TIME);
    assert.equal(awaiting.items.length, 1);
    assert.equal(awaiting.items[0].status, 'SUBMITTED_ON_TIME');
    const scopedDiaryPath = combinedDiaryPath + '&managementUnitId=' + cgl.id;
    const scoped = await api('GET', scopedDiaryPath, planToken);
    assert.ok(scoped.total < combined.total);
    assert.equal(scoped.total, Object.values(scoped.statusCounts).reduce((sum, value) => sum + value, 0));
    await api('GET', combinedDiaryPath + '&managementUnitId=' + cow.id, planToken, undefined, 403);
    passed('API diary counts use the scoped period before pagination and stay stable when filtering by status');
    const workStart = new Date(chain.date + 'T00:00:00+07:00');
    const workQuery = new URLSearchParams({ startAt: workStart.toISOString(), endAt: new Date(+workStart + 86400000).toISOString(),
      limit: '1', includeStatusCounts: '1' });
    const workListPath = '/fleet-work?' + workQuery;
    const allWork = await api('GET', workListPath, adminToken);
    assert.ok(allWork.total >= 2);
    assert.equal(allWork.total, allWork.statusCounts.ASSIGNED + allWork.statusCounts.COMPLETED);
    for (const status of ['ASSIGNED', 'COMPLETED']) {
      const filtered = await api('GET', workListPath + '&status=' + status, adminToken);
      assert.deepEqual(filtered.statusCounts, allWork.statusCounts);
      assert.equal(filtered.total, allWork.statusCounts[status]);
      assert.equal(filtered.items.length, Math.min(1, filtered.total));
      assert.ok(filtered.items.every(row => row.displayStatus === status));
    }
    await api('GET', workListPath + '&status=DRAFT', adminToken, undefined, 400);
    await api('GET', workListPath + '&managementUnitId=' + cow.id, planToken, undefined, 403);
    passed('API work status totals before pagination, filters and scope');
    passed('Independent codes, reversed diary entry, both outside-plan flows, approval and exact report filter');

    const active = await tx.unitPersonnelAssignment.findMany({ where: { managementUnitId: cow.id, kind: 'PLANNER', endedAt: null } });
    const candidates = await tx.employeeRecord.findMany({ where: { complex: cow.complexCode, status: 'Đang làm việc', id: { not: cow.responsibleEmployeeId } }, take: 2 });
    assert.equal(candidates.length, 2);
    await api('PATCH', '/driver-management/units/' + cow.id, adminToken, { plannerEmployeeIds: candidates.map(row => row.id), expectedPlannerEmployeeIds: active.map(row => row.employeeId) });
    await api('PATCH', '/driver-management/units/' + cow.id, adminToken, { plannerEmployeeIds: [], expectedPlannerEmployeeIds: [] }, 409);
    const assignments = await api('GET', '/driver-management/units/' + cow.id + '/personnel-history', adminToken);
    assert.equal(assignments.filter(row => row.kind === 'PLANNER' && !row.endedAt).length, 2);
    assert.equal((await tx.driverManagementUnit.findUniqueOrThrow({ where: { id: cow.id } })).responsibleEmployeeId, cow.responsibleEmployeeId);
    passed('API multiple planners, history, stale update rejection and existing mechanical head');

    if (process.env.CHECK_BROWSER !== '0') {
      const { chromium } = require(process.env.FLEET_PLAYWRIGHT_MODULE || 'D:/ChatGPT/AgentData/Tools/playwright-mcp/node_modules/playwright');
      browser = await chromium.launch({ channel: 'chrome' });
      const review = process.env.FLEET_WORK_REVIEW_DIR;
      const screenshots = review ? resolve(review, 'tai-xe-va-nhat-ky') : resolve('../outputs/fleet-kiem-tra/anh-thao-tac');
      await mkdir(screenshots, { recursive: true });
      const shots = [];
      const writeReview = () => require('./check-fleet-ui.cjs').writeFleetUiResult(screenshots, shots, [], {
        title: 'App tài xế và các bước nghiệp vụ Fleet',
        description: 'Đăng nhập, Công việc, Đợt & Lũy kế và Nhật ký theo ba ngôn ngữ. Ảnh lấy từ giao dịch kiểm thử trên fleet_test.',
      });
      const capture = async (page, file, label) => {
        const image = file + '.png';
        await page.screenshot({ path: resolve(screenshots, image), animations: 'disabled' });
        if (!review) return;
        const modal = page.getByRole('dialog').last();
        const isPopup = await modal.isVisible();
        const url = new URL(page.url());
        const title = label || file.replaceAll('-', ' ');
        shots.push({
          label: title, route: url.pathname + url.search, kind: isPopup ? 'Popup' : 'Trang',
          images: [{ file: image, width: page.viewportSize().width }],
          ...(isPopup ? { content: await modal.innerText() } : {}),
        });
        writeReview();
      };
      const captureReview = (page, file, label) => review ? capture(page, file, label) : Promise.resolve();
      const startPage = async auth => {
        const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
        await page.route('**/api/operational-realtime**', route => route.fulfill({ status: 200, contentType: 'text/event-stream', body: '' }));
        await page.addInitScript(({ token, user }) => {
          sessionStorage.setItem('thaco_agri_jwt_token', token);
          sessionStorage.setItem('thaco_auth_user', JSON.stringify(user));
        }, { token: auth.accessToken, user: auth.user });
        return page;
      };
      const page = await startPage(planAuth);
      await page.goto(origin + '/ke-hoach-xi-nghiep');
      const planList = page.locator('main').getByRole('table');
      const sameUnitRow = planList.getByRole('row').filter({ hasText: sameUnitPlan.title });
      await sameUnitRow.getByRole('link', { name: 'Xem kế hoạch', exact: true }).waitFor();
      for (const outside of ordered) assert.equal(await planList.getByText(outside.plan.displayCode, { exact: true }).count(), 0);
      try { await page.getByRole('link', { name: 'Tạo kế hoạch', exact: true }).click({ timeout: 12000 }); }
      catch (error) {
        console.error('Browser state:', new URL(page.url()).pathname, (await page.locator('body').innerText()).slice(-850));
        throw error;
      }
      await page.waitForURL('**/ke-hoach-xi-nghiep/tao-moi');
      assert.equal(await page.getByRole('dialog').count(), 0);
      await page.getByLabel('Tên kế hoạch').fill('Nhập kế hoạch kiểm thử');
      assert.equal(await page.getByLabel('Đơn vị lập và thực hiện').inputValue(), String(cgl.id));
      await page.getByLabel('Cách tạo kế hoạch').selectOption('manual');
      const grid = page.getByRole('table', { name: 'Bảng nhập hạng mục kế hoạch' });
      await grid.getByRole('columnheader', { name: 'Ngày bắt đầu', exact: true }).waitFor();
      assert.deepEqual((await grid.getByRole('columnheader').allTextContents()).slice(0, 4), ['STT', 'Ngày bắt đầu', 'Ngày hoàn thành', 'Hạng mục công việc']);
      const field = grid.getByLabel('Hạng mục công việc dòng 1', { exact: true });
      await field.focus();
      await field.evaluate(element => {
        const data = new DataTransfer();
        data.setData('text/plain', '1\tỦi đường\t17.5\tKm\t13,75\t01/11/2026\t01/12/2026\tKiểm tra\n2\tỦi đường\t17.6\tKm\t14.125\t02/11/2026\t02/12/2026\t');
        element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
      });
      assert.equal(await grid.getByLabel('Vị trí dòng 2', { exact: true }).inputValue(), '17.6');
      const planStart = grid.getByLabel('Ngày bắt đầu dòng 1', { exact: true });
      const planEnd = grid.getByLabel('Ngày hoàn thành dòng 1', { exact: true });
      await planStart.click();
      const calendar = page.locator('#fleet-date-picker');
      await calendar.getByText('Tháng 11 / 2026', { exact: true }).waitFor();
      await calendar.getByRole('button', { name: '02/11/2026', exact: true }).click();
      assert.equal(await planStart.inputValue(), '02/11/2026');
      await planEnd.press('Alt+ArrowDown');
      await calendar.getByRole('button', { name: 'Tháng trước' }).click();
      await calendar.getByText('Tháng 11 / 2026', { exact: true }).waitFor();
      assert.equal(await calendar.getByRole('button', { name: '01/11/2026', exact: true }).isDisabled(), true);
      await page.keyboard.press('Escape');
      assert.equal(await calendar.count(), 0);
      assert.equal(await planEnd.evaluate(element => element === document.activeElement), true);
      await grid.getByLabel('Vị trí dòng 1', { exact: true }).focus();
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'ĐVT dòng 1');
      await page.keyboard.press('Shift+Tab');
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Vị trí dòng 1');
      for (const width of [320, 390, 430, 1440]) {
        await page.setViewportSize({ width, height: 880 });
        await page.waitForTimeout(350);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'Page overflow at ' + width);
        if (width === 390) {
          await page.getByRole('button', { name: 'Nhập theo dòng', exact: true }).waitFor();
          assert.equal(await grid.getByLabel('Vị trí dòng 1', { exact: true }).isVisible(), true);
          assert.equal(await grid.getByLabel('Vị trí dòng 2', { exact: true }).isVisible(), false);
          await page.getByRole('button', { name: 'Dòng sau', exact: true }).click();
          await grid.getByLabel('Vị trí dòng 2', { exact: true }).fill('17.60');
          await captureReview(page, 'ke-hoach-nhap-theo-dong-dien-thoai', 'Kế hoạch · Nhập từng dòng trên điện thoại');
          await page.getByRole('button', { name: 'Bảng Excel', exact: true }).click();
          assert.equal(await grid.getByLabel('Vị trí dòng 1', { exact: true }).isVisible(), true);
          assert.equal(await grid.getByLabel('Vị trí dòng 2', { exact: true }).inputValue(), '17.60');
          await grid.getByLabel('Vị trí dòng 2', { exact: true }).fill('17.6');
          await captureReview(page, 'ke-hoach-bang-excel-dien-thoai', 'Kế hoạch · Bảng Excel trên điện thoại');
          await page.getByRole('button', { name: 'Nhập theo dòng', exact: true }).click();
          await page.getByRole('button', { name: 'Dòng trước', exact: true }).click();
        }
        if (width === 390 || width === 1440) await page.screenshot({ path: resolve(output, 'bang-nhap-' + width + '.png') });
      }
      await grid.getByRole('button', { name: 'Sao chép dòng 1', exact: true }).click();
      assert.equal(await grid.getByLabel('Ngày hoàn thành dòng 2', { exact: true }).inputValue(), '01/12/2026');
      assert.equal(await grid.getByLabel('Vị trí dòng 2', { exact: true }).inputValue(), '17.5');
      await grid.getByLabel('Vị trí dòng 2', { exact: true }).fill('Lô sao chép');
      assert.equal(await grid.getByLabel('Vị trí dòng 1', { exact: true }).inputValue(), '17.5');
      await grid.getByRole('button', { name: 'Xóa dòng 2', exact: true }).click();
      assert.equal(await grid.getByLabel('Vị trí dòng 2', { exact: true }).inputValue(), '17.6');
      await grid.evaluate(table => { table.parentElement.scrollLeft = 0; });
      await capture(page, '01-nhap-va-luu-ke-hoach', 'Kế hoạch · Ngày và tác vụ trong bảng nhập');
      await page.getByRole('button', { name: 'Lưu kế hoạch', exact: true }).click();
      await page.waitForURL(/\/ke-hoach-xi-nghiep\/\d+$/);
      await page.getByRole('table', { name: 'Thông tin kế hoạch' }).getByRole('columnheader', { name: 'ID kế hoạch', exact: true }).waitFor();
      await page.getByRole('link', { name: 'Về danh sách kế hoạch', exact: true }).waitFor();
      assert.equal(await page.getByLabel('Ghi chú – Diễn giải dòng 1', { exact: true }).inputValue(), 'Kiểm tra');
      for (const row of [1, 2]) await page.getByLabel('Công việc danh mục dòng ' + row, { exact: true }).selectOption(job.id);
      const newPlanPath = new URL(page.url()).pathname;
      const newPlanId = newPlanPath.split('/').at(-1);
      await page.getByRole('button', { name: 'Xác nhận tạo đợt', exact: true }).click();
      await page.getByText('Đã tạo đợt công việc.', { exact: true }).waitFor();
      assert.equal(new URL(page.url()).pathname, newPlanPath);
      await page.goto(origin + '/giao-cong-viec?fromDate=2026-11-02&toDate=2026-11-02&search=17.5');
      assert.equal(await page.getByRole('button', { name: 'Giao theo đợt', exact: true }).count(), 0);
      await page.getByRole('tab', { name: /Chờ phân công/ }).click();
      await page.getByRole('button', { name: 'Giao theo đợt', exact: true }).waitFor();
      await page.locator(`main a[href^="/giao-cong-viec/tu-ke-hoach/${newPlanId}?mode=assign&batchId="]`).click();
      await page.getByRole('heading', { name: 'Giao công việc theo kế hoạch' }).waitFor();
      assert.equal(await page.getByRole('table').count(), 1);
      assert.equal(await page.getByRole('columnheader', { name: 'ID công việc', exact: true }).count(), 0);
      assert.equal(await page.locator('dl[aria-label="ID hồ sơ"]').count(), 0);
      const assign = page.getByRole('table', { name: 'Bảng nhập giao việc' });
      const assignmentHeadings = await assign.getByRole('columnheader').allTextContents();
      assert.deepEqual(assignmentHeadings.slice(0, 5), ['Ngày làm việc', 'Giờ bắt đầu', 'Giờ kết thúc', 'Nội dung giao', 'Xe/MMTB']);
      assert.ok(!assignmentHeadings.includes('Hạng mục') && !assignmentHeadings.includes('Khác xe'));
      const pick = async (label, name) => {
        await assign.getByLabel(label, { exact: true }).fill(name);
        await page.getByRole('option', { name }).first().click();
      };
      await pick('Đợt việc 1', 'Ủi đường');
      await assign.getByRole('button', { name: 'Sửa nội dung giao dòng 1', exact: true }).click();
      await assign.getByLabel('Nội dung việc 1', { exact: true }).fill('Ủi đường');
      await assign.getByLabel('Nội dung việc 1', { exact: true }).press('Enter');
      assert.equal(await assign.getByLabel('Đợt việc 1', { exact: true }).inputValue(), 'Ủi đường');
      await assign.getByLabel('Bắt đầu việc 1', { exact: true }).fill('11:00');
      await assign.getByLabel('Kết thúc việc 1', { exact: true }).fill('12:00');
      await pick('Xe giao công việc', chain.assetCode);
      assert.equal(await assign.getByRole('combobox', { name: 'Thiết bị gắn/kéo theo xe' }).isEnabled(), true);
      await pick('Tài xế giao nhiều việc', chain.driverName);
      await pick('Đội trưởng quản lý', chain.leaderName);
      await assign.getByLabel('Khối lượng việc 1', { exact: true }).fill('10');
      assert.equal(await assign.getByRole('button', { name: 'Mở danh sách' }).count(), 0);
      assert.equal(await assign.getByRole('button', { name: 'Xóa lựa chọn / xóa text' }).count(), 0);
      assert.equal(await assign.locator('input[type=number]').evaluate(element => getComputedStyle(element).appearance), 'textfield');
      assert.equal(await assign.getByLabel('Bắt đầu việc 1', { exact: true }).inputValue(), '11:00');
      await assign.getByRole('button', { name: 'Sao chép dòng 1', exact: true }).click();
      assert.equal(await assign.getByLabel('Bắt đầu việc 2', { exact: true }).inputValue(), '12:00');
      assert.equal(await assign.getByLabel('Kết thúc việc 2', { exact: true }).inputValue(), '');
      assert.equal(await assign.getByLabel('Khối lượng việc 2', { exact: true }).inputValue(), '10');
      const workDate1 = assign.getByLabel('Ngày làm việc dòng 1', { exact: true });
      const workDate2 = assign.getByLabel('Ngày làm việc dòng 2', { exact: true });
      assert.equal(await workDate1.inputValue(), chain.date);
      assert.equal(await workDate2.inputValue(), chain.date);
      const [year, month] = chain.date.split('-').map(Number);
      const nextMonth = new Date(Date.UTC(year, month, 3)).toISOString().slice(0, 10);
      await workDate2.click();
      await calendar.getByRole('button', { name: 'Hôm nay', exact: true }).waitFor();
      await calendar.getByRole('button', { name: 'Tháng sau', exact: true }).click();
      const calendarNextMonthDay = nextMonth.split('-').reverse().join('/');
      const calendarBox = await calendar.boundingBox();
      assert.ok(calendarBox.x >= 0 && calendarBox.x + calendarBox.width <= page.viewportSize().width);
      await captureReview(page, 'lich-chon-ngay-giao-viec', 'Giao việc · Lịch chọn ngày');
      await calendar.getByRole('button', { name: calendarNextMonthDay, exact: true }).click();
      assert.equal(await workDate1.inputValue(), chain.date);
      assert.equal(await workDate2.inputValue(), nextMonth);
      await assign.getByLabel('Bắt đầu việc 2', { exact: true }).fill('11:00');
      await assign.getByLabel('Kết thúc việc 2', { exact: true }).fill('12:00');
      await page.getByRole('button', { name: 'Thêm dòng', exact: true }).click();
      await assign.getByRole('button', { name: 'Xóa dòng 3', exact: true }).click();
      await captureReview(page, 'giao-viec-sao-chep-dong', 'Giao việc theo kế hoạch · Ngày riêng theo dòng');
      await page.setViewportSize({ width: 390, height: 844 });
      await page.getByRole('button', { name: 'Dòng sau', exact: true }).click();
      await workDate2.waitFor({ state: 'visible' });
      assert.equal(await workDate1.isVisible(), false);
      assert.equal(await assign.getByLabel('Xe giao công việc', { exact: true }).isVisible(), true);
      await captureReview(page, 'giao-viec-theo-dong-dien-thoai', 'Giao theo kế hoạch · Dòng và nguồn lực chung trên điện thoại');
      await page.setViewportSize({ width: 1440, height: 880 });
      await assign.evaluate(table => { table.parentElement.scrollLeft = 0; });
      const saveAssignment = page.getByRole('button', { name: 'Lưu phân công', exact: true });
      await saveAssignment.waitFor();
      await page.waitForFunction(() => !document.querySelector('button[aria-label="Lưu phân công"]')?.disabled);
      await capture(page, '03-giao-viec-theo-ke-hoach', 'Giao việc theo kế hoạch · Bảng nhập nhiều ngày');
      const saving = page.waitForResponse(response => response.url().endsWith('/api/fleet-work/day') && response.request().method() === 'POST');
      await saveAssignment.click();
      const response = await saving;
      assert.equal(response.status(), 201, response.ok() ? undefined : await response.text());
      const savedAssignments = (await response.json()).data;
      assert.deepEqual(savedAssignments.map(row => row.startAt.slice(0, 10)), [chain.date, nextMonth]);
      const multiDayBody = response.request().postDataJSON();
      const outsidePlan = { ...multiDayBody.items[1], batchId: undefined, clientRequestId: randomUUID() };
      await api('POST', '/fleet-work/day', planToken, { items: [multiDayBody.items[0], outsidePlan] }, 400);
      await page.waitForURL(url => !url.searchParams.has('mode') && url.searchParams.get('toDate') === nextMonth);
      await page.getByRole('columnheader', { name: 'ID kế hoạch', exact: true }).waitFor();
      await page.getByRole('columnheader', { name: 'ID công việc', exact: true }).waitFor();
      assert.equal(await page.getByRole('table').count(), 1);
      assert.equal(await page.getByText('Đã giao 1 công việc.', { exact: true }).count(), 0);
      assert.equal(await page.getByRole('link', { name: 'Đợt & Lũy kế', exact: true }).and(page.locator('main header a')).count(), 0);
      assert.equal(await page.locator('main').getByRole('link', { name: 'Sổ nhật ký', exact: true }).count(), 0);
      await capture(page, '03b-sau-khi-luu-phan-cong', 'Giao việc theo kế hoạch · Danh sách đã phân công');
      await page.getByRole('button', { name: 'Giao công việc', exact: true }).click();
      await page.getByRole('table', { name: 'Bảng nhập giao việc' }).waitFor();
      assert.equal(await page.getByRole('table').count(), 1);
      await page.getByRole('button', { name: 'Về bảng giao việc', exact: true }).click();
      await page.getByRole('columnheader', { name: 'ID công việc', exact: true }).waitFor();
      assert.equal(await page.getByRole('table').count(), 1);
      for (const width of [320, 390, 1366, 1440]) {
        await page.setViewportSize({ width, height: 880 });
        await page.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth + 1, null, { timeout: 5000 })
          .catch(async error => {
            const overflowing = await page.evaluate(() => Array.from(document.querySelectorAll('main *'))
              .filter(element => element.getBoundingClientRect().right > innerWidth + 1)
              .slice(0, 8).map(element => [element.tagName, element.className, Math.round(element.getBoundingClientRect().right)]));
            throw new Error('Assignment page overflow at ' + width + ': ' + JSON.stringify(overflowing), { cause: error });
          });
      }
      const pendingFilters = new URLSearchParams({ fromDate: item.startDate, toDate: item.startDate, search: item.title });
      await page.goto(origin + '/giao-cong-viec?' + pendingFilters);
      await page.getByRole('tab', { name: /Chờ phân công/ }).click();
      const toAssign = page.getByRole('link', { name: 'Giao việc', exact: true }).and(page.locator('a[href*="batchId=' + batch.id + '"]'));
      await toAssign.waitFor();
      await captureReview(page, 'giao-viec-cho-phan-cong', 'Giao công việc · Chờ phân công');
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth + 1 && !!document.querySelector('[data-layout="stacked"]'));
      await captureReview(page, 'giao-viec-cho-phan-cong-dien-thoai', 'Giao công việc · Chờ phân công trên điện thoại');
      await toAssign.click();
      await page.getByRole('heading', { name: 'Giao công việc theo kế hoạch' }).waitFor();
      await page.getByRole('button', { name: 'Về bảng giao việc', exact: true }).click();
      await page.getByRole('tab', { name: /Chờ phân công/, selected: true }).waitFor();
      await page.setViewportSize({ width: 1440, height: 880 });
      const downloaded = page.waitForEvent('download');
      await page.goto(origin + '/ke-hoach-xi-nghiep');
      try { await page.getByRole('link', { name: 'Tạo kế hoạch', exact: true }).click({ timeout: 12000 }); }
      catch (error) {
        console.error('Browser state:', new URL(page.url()).pathname, (await page.locator('body').innerText()).slice(-850));
        throw error;
      }
      await page.getByRole('button', { name: 'Tải file mẫu' }).click();
      assert.equal((await downloaded).suggestedFilename(), 'Mau_ke_hoach_don_vi.xlsx');
      assert.ok(xlsx.length > 5000);
      await page.getByLabel('Tên kế hoạch').fill('Xem trước file gốc');
      const previewResponse = page.waitForResponse(response => response.url().endsWith('/api/fleet-work-plans/preview'), { timeout: 12000 });
      await page.locator('input[type=file]').setInputFiles(resolve('../docs/ỦI ĐƯỜNG THÁNG 10.xlsx'));
      const uploaded = await previewResponse;
      assert.equal(uploaded.status(), 201, uploaded.ok() ? undefined : await uploaded.text());
      const invalidDate = page.getByLabel('Ngày hoàn thành dòng 26', { exact: true });
      await invalidDate.waitFor();
      assert.equal(await invalidDate.inputValue(), '31/11/2026');
      assert.equal(await invalidDate.getAttribute('aria-invalid'), 'true');
      assert.equal(await page.getByRole('table', { name: 'Bảng nhập hạng mục kế hoạch' }).locator('tbody tr').count(), 43);
      await captureReview(page, 'ke-hoach-tao-moi', 'Kế hoạch đơn vị · Excel hiện ngay trong trang tạo');
      passed('Chrome entry, paste, Tab, independent assignment dates, template download, Excel preview and four widths');

      await page.goto(origin + '/ke-hoach-xi-nghiep/' + direct.id);
      const planDetail = page.getByRole('region', { name: 'Chi tiết kế hoạch đơn vị' });
      const planInfo = planDetail.getByRole('table', { name: 'Thông tin kế hoạch' });
      await planInfo.getByRole('cell', { name: chain.expected, exact: true }).waitFor();
      assert.equal(await planInfo.getByRole('link', { name: chain.expected, exact: true }).count(), 0);
      assert.equal(await planDetail.locator('dl[aria-label="ID hồ sơ"]').count(), 0);
      assert.equal(await planDetail.getByRole('link', { name: /^(Bảng giao việc|Đợt & Lũy kế|Sổ nhật ký)$/ }).count(), 0);
      assert.equal(await planDetail.locator('header').first().getByRole('link', { name: 'Về danh sách kế hoạch' }).count(), 1);
      const itemTable = planDetail.getByRole('region', { name: 'Hạng mục kế hoạch' }).getByRole('table');
      await itemTable.getByRole('columnheader', { name: 'Hạng mục công việc', exact: true }).waitFor();
      assert.equal(await itemTable.getByRole('link', { name: 'Giao việc', exact: true }).count(), 0);
      assert.equal(await itemTable.getByRole('link', { name: 'Xem lũy kế đợt', exact: true }).count(), 0);
      await captureReview(page, 'ke-hoach-chi-tiet-bang', 'Kế hoạch đơn vị · ID và hạng mục trong bảng');
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth + 1 && !!document.querySelector('[data-layout="stacked"]'));
      await captureReview(page, 'ke-hoach-chi-tiet-dien-thoai', 'Kế hoạch đơn vị · Chi tiết trên điện thoại');
      await page.setViewportSize({ width: 1440, height: 880 });
      const directBatch = await tx.fleetWorkBatch.findFirstOrThrow({ where: { planId: direct.id } });
      await page.goto(origin + '/giao-cong-viec/dot-cong-viec?planId=' + direct.id + '&id=' + directBatch.id);
      const progress = page.locator('main');
      assert.equal(await page.getByRole('dialog').count(), 0);
      const batchInfo = progress.getByRole('table', { name: 'Khối lượng của đợt' });
      await batchInfo.getByRole('columnheader', { name: 'ID kế hoạch', exact: true }).waitFor();
      assert.deepEqual((await batchInfo.getByRole('columnheader').allTextContents()).slice(0, 2), ['ID kế hoạch', 'ID đợt']);
      assert.equal(await batchInfo.locator('tbody td').first().innerText(), chain.expected);
      assert.equal(await batchInfo.getByRole('link', { name: chain.expected, exact: true }).count(), 0);
      assert.equal(await progress.locator('dl[aria-label="ID hồ sơ"]').count(), 0);
      await batchInfo.getByRole('columnheader', { name: 'Lũy kế đã duyệt', exact: true }).waitFor();
      await batchInfo.getByRole('columnheader', { name: '% hoàn thành', exact: true }).waitFor();
      await batchInfo.getByText('14,55%', { exact: true }).waitFor();
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth + 1 && !!document.querySelector('[data-layout="stacked"] table[aria-label="Khối lượng của đợt"]'));
      await batchInfo.getByText('14,55%', { exact: true }).waitFor();
      await captureReview(page, 'ke-hoach-luy-ke-dien-thoai', 'Đợt & Lũy kế · % hoàn thành trên điện thoại');
      await page.setViewportSize({ width: 1440, height: 880 });
      await progress.getByText(/Công việc và nhật ký/).click();
      const progressRow = progress.getByRole('row').filter({ has: page.getByRole('cell', { name: chain.diaryCode, exact: true }) });
      await progressRow.getByRole('link', { name: 'Xem nhật ký', exact: true }).waitFor();
      assert.equal(await progressRow.getByRole('link', { name: chain.diaryCode, exact: true }).count(), 0);
      await captureReview(page, 'ke-hoach-chi-tiet-luy-ke', 'Kế hoạch đơn vị · Trang đợt và lũy kế');
      await progress.getByRole('button', { name: 'Về danh sách đợt', exact: true }).click();
      assert.equal(new URL(page.url()).searchParams.get('planId'), String(direct.id));
      const filteredBatches = await api('GET', '/fleet-work/batches?planId=' + direct.id, headToken);
      assert.ok(filteredBatches.length && filteredBatches.every(row => row.planId === direct.id && row.plan.displayCode === chain.expected));
      await api('GET', '/fleet-work/batches?planId=0', adminToken, undefined, 400);
      passed('Chrome plan and batch detail tables, plain IDs, row actions, and mobile plan detail');

      await page.goto(origin + '/giao-cong-viec/them-trong-ngay?unit=' + cgl.id);
      await page.getByRole('table', { name: 'Bảng nhập giao việc' }).waitFor();
      assert.equal(await page.getByRole('dialog').count(), 0);
      await captureReview(page, 'giao-viec-trong-ngay', 'Giao công việc · Thêm công việc trong ngày');

      await page.evaluate(() => {
        const form = document.createElement('form');
        form.id = 'calendar-browser-check';
        form.style.cssText = 'position:fixed;bottom:6px;left:12px;z-index:80;background:white';
        for (const [type, value, min, max] of [
          ['datetime-local', '2026-12-06T10:15:30', '2026-12-06T09:00', '2026-12-08T11:00'],
          ['month', '2026-12', '2026-11', '2027-02'],
        ]) {
          const input = document.createElement('input');
          Object.assign(input, { type, value, min, max, step: '1' });
          input.setAttribute('aria-label', type);
          input.addEventListener('change', () => { input.dataset.saved = input.value; });
          form.append(input);
        }
        document.body.append(form);
      });
      const dateTime = page.getByLabel('datetime-local', { exact: true });
      await dateTime.click();
      await calendar.getByRole('button', { name: '08/12/2026', exact: true }).click();
      const popupTime = calendar.getByLabel('Giờ', { exact: true });
      assert.equal(await popupTime.inputValue(), '10:15:30');
      await popupTime.fill('11:00:01');
      assert.equal(await calendar.getByRole('button', { name: 'Áp dụng' }).isDisabled(), true);
      await popupTime.fill('10:35:20');
      await calendar.getByRole('button', { name: 'Áp dụng' }).click();
      assert.equal(await dateTime.getAttribute('data-saved'), '2026-12-08T10:35:20');
      const monthFilter = page.getByLabel('month', { exact: true });
      await monthFilter.click();
      assert.equal(await calendar.locator('button[data-day="2026-10-01"]').isDisabled(), true);
      await calendar.getByRole('button', { name: 'Năm sau' }).click();
      await calendar.locator('button[data-day="2027-01-01"]').click();
      assert.equal(await monthFilter.getAttribute('data-saved'), '2027-01');
      await page.locator('#calendar-browser-check').evaluate(element => element.remove());
      passed('Chrome shared calendar on React sheets, date ranges, month and date-time limits');

      const chiefPage = await startPage(headAuth);
      await chiefPage.goto(origin + '/nhap-bao-cao-ngay/so-ke-hoach/' + direct.id);
      await chiefPage.waitForURL(origin + '/nhap-bao-cao-ngay');
      const monthTable = chiefPage.getByRole('table', { name: 'Danh sách báo cáo ngày' });
      await monthTable.waitFor();
      await chiefPage.goto(origin + '/nhap-bao-cao-ngay/nhat-ky/' + chain.linkedId);
      await chiefPage.getByRole('heading', { name: 'Nhật ký công việc', exact: true }).waitFor();
      const detail = chiefPage.getByRole('table', { name: 'Nhật ký công việc dạng bảng' });
      for (const label of ['Tên đội trưởng quản lý', 'Năng suất tài xế nhập', 'Năng suất thực tế', 'Người chỉnh sửa']) {
        await detail.getByRole('columnheader', { name: label, exact: true }).waitFor();
      }
      assert.equal(await detail.getByRole('columnheader').last().innerText(), 'Mã nhật ký');
      assert.equal(await chiefPage.getByRole('button', { name: /^(Duyệt|Trả lại|Lưu)/ }).count(), 0);
      assert.equal(await chiefPage.getByRole('link', { name: 'Chỉnh sửa nhật ký' }).count(), 0);
      for (const width of [320, 390, 1366, 1440]) {
        await chiefPage.setViewportSize({ width, height: 880 });
        assert.ok(await chiefPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'Diary page overflow at ' + width);
      }
      await chiefPage.getByRole('link', { name: 'Về báo cáo ngày', exact: true }).click();
      await chiefPage.waitForURL(origin + '/nhap-bao-cao-ngay?month=' + chain.date.slice(0, 7));
      const listedDiary = monthTable.getByRole('row').filter({
        has: chiefPage.getByRole('button', { name: 'Xem nhật ký ' + chain.diaryCode, exact: true }),
      });
      await listedDiary.waitFor();
      assert.equal(await listedDiary.getByRole('link', { name: 'Nhật ký hoạt động', exact: true }).count(), 0);
      const diaryUrl = origin + '/nhap-bao-cao-ngay/nhat-ky/' + chain.linkedId;
      await chiefPage.goto(diaryUrl + '?mode=history');
      await chiefPage.waitForURL(diaryUrl);
      await detail.waitFor();
      assert.equal(await chiefPage.getByRole('link', { name: 'Nhật ký hoạt động', exact: true }).count(), 0);
      passed('Chrome redirects the former plan diary and returns direct diary details to the monthly list');
      passed('Chrome removes the diary activity action and opens old history bookmarks as diary details');
      await chiefPage.goto(origin + '/nhap-bao-cao-ngay?view=reports&month=' + chain.date.slice(0, 7));
      await monthTable.waitFor();
      assert.deepEqual(await monthTable.locator('thead tr:first-child th').allTextContents().then(labels => labels.slice(0, 4)), ['STT', 'ID công việc', 'ID nhật ký', 'Ngày làm việc']);
      await chiefPage.getByRole('tab', { name: 'Hiện tất cả', exact: true }).click();
      assert.equal(await monthTable.getByRole('columnheader', { name: 'ID kế hoạch', exact: true }).count(), 0);
      await chiefPage.getByRole('tab', { name: 'Cột chính', exact: true }).click();
      assert.equal(await chiefPage.getByRole('tablist', { name: 'Nhật ký ngày', exact: true }).count(), 0);
      const diaryStatuses = chiefPage.getByRole('group', { name: 'Thống kê theo trạng thái' });
      for (const width of [320, 390, 430, 1366, 1440]) {
        await chiefPage.setViewportSize({ width, height: 880 });
        await chiefPage.waitForFunction(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
        assert.ok(await diaryStatuses.getByRole('button', { name: /^Chờ xác nhận/ }).isVisible());
      }
      const pendingResponse = chiefPage.waitForResponse(response => {
        const url = new URL(response.url());
        return url.pathname.endsWith('/api/daily-reports') && url.searchParams.get('status') === 'SUBMITTED_ON_TIME';
      });
      await diaryStatuses.getByRole('button', { name: /^Chờ xác nhận/ }).click();
      assert.equal((await pendingResponse).ok(), true);
      await chiefPage.getByRole('button', { name: 'Duyệt theo ngày', exact: true }).click();
      await chiefPage.getByRole('region', { name: 'Duyệt theo ngày' }).getByRole('table').waitFor();
      await monthTable.waitFor();
      await diaryStatuses.getByRole('button', { name: /^Tổng báo cáo/ }).click();
      await chiefPage.getByRole('region', { name: 'Duyệt theo ngày' }).waitFor({ state: 'hidden' });
      passed('Chrome daily report status cards filter one report list and keep its work and diary IDs');
      await monthTable.getByRole('button', { name: 'Xem nhật ký ' + chain.diaryCode, exact: true }).first().waitFor();
      assert.equal(await monthTable.getByRole('link', { name: chain.diaryCode, exact: true }).count(), 0);
      assert.equal(await chiefPage.getByLabel('Từ ngày', { exact: true }).inputValue(), chain.date.slice(0, 7) + '-01');
      const filtered = chiefPage.waitForResponse(response => {
        const url = new URL(response.url());
        return url.pathname.endsWith('/api/daily-reports') && url.searchParams.get('fromDate') === chain.date && url.searchParams.get('toDate') === chain.date;
      });
      await chiefPage.getByLabel('Từ ngày', { exact: true }).fill(chain.date);
      await chiefPage.getByLabel('Đến ngày', { exact: true }).fill(chain.date);
      assert.equal((await filtered).ok(), true);
      await monthTable.getByRole('button', { name: 'Xem nhật ký ' + chain.diaryCode, exact: true }).first().waitFor();
      await captureReview(chiefPage, 'nhat-ky-bo-loc-khoang-ngay', 'Nhập báo cáo ngày · Khoảng ngày và tác vụ');
      await chiefPage.setViewportSize({ width: 390, height: 844 });
      try {
        await chiefPage.waitForFunction(() => document.documentElement.scrollWidth <= window.innerWidth + 1 &&
          !!document.querySelector('[data-layout="stacked"]'), null, { timeout: 5000 });
      } catch (error) {
        console.error(await chiefPage.evaluate(() => ({
          width: document.documentElement.scrollWidth,
          overflowing: Array.from(document.querySelectorAll('main *')).filter(node => {
            const box = node.getBoundingClientRect();
            return box.width > 0 && box.right > window.innerWidth + 1 && getComputedStyle(node).position !== 'absolute';
          }).slice(0, 8).map(node => ({ tag: node.tagName, name: node.getAttribute('class'), width: node.getBoundingClientRect().width })),
        })));
        throw error;
      }
      await captureReview(chiefPage, 'nhat-ky-khoang-ngay-dien-thoai', 'Nhập báo cáo ngày · Bảng trên điện thoại');
      await chiefPage.setViewportSize({ width: 1440, height: 900 });
      await page.goto(origin + '/nhap-bao-cao-ngay/phat-sinh');
      await page.getByRole('heading', { name: 'Công việc phát sinh' }).waitFor();
      const directGrid = page.getByRole('table', { name: 'Bảng nhập công việc phát sinh' });
      for (const label of ['Chỉ số đồng hồ giờ/km', 'Năng suất hoạt động', 'Quản trị nhiên liệu']) {
        await directGrid.getByRole('columnheader', { name: label, exact: true }).waitFor();
      }
      const cell = (grid, label, row = 1) => grid.getByLabel(label + ' · dòng ' + row, { exact: true });
      const fillWorkRow = async (grid, title, start, end) => {
        await cell(grid, 'Giờ bắt đầu').fill(start);
        await cell(grid, 'Giờ kết thúc').fill(end);
        await cell(grid, 'Đơn vị thực hiện').fill(cgl.name);
        await page.getByRole('option', { name: cgl.name, exact: true }).click();
        await cell(grid, 'Hạng mục').fill(title);
        await cell(grid, 'Công việc danh mục').fill(job.code);
        await page.getByRole('option', { name: job.code }).first().click();
        await cell(grid, 'Vị trí').fill('Đường công vụ');
        await cell(grid, 'ĐVT').fill(item.outputUnit);
        for (const [field, name] of [['Xe/MMTB', chain.assetCode], ['Tài xế', chain.driverName], ['Đội trưởng quản lý', chain.leaderName]]) {
          await cell(grid, field).fill(name);
          await page.getByRole('option', { name }).click();
        }
      };
      await fillWorkRow(directGrid, 'Dọn rãnh thoát nước', '09:00', '10:00');
      await page.getByRole('button', { name: 'Thêm dòng', exact: true }).click();
      await cell(directGrid, 'Khối lượng thực tế', 2).fill('1');
      assert.equal(await cell(directGrid, 'Hạng mục').inputValue(), 'Dọn rãnh thoát nước');
      await directGrid.getByRole('button', { name: 'Xóa dòng 2', exact: true }).click();
      for (const [field, value] of [['Khối lượng thực tế', '3'], ['Nhiên liệu nhận (lít)', '4'],
        ['Đồng hồ đầu', '104'], ['Đồng hồ cuối', '105'], ['Giờ ngừng', '0']]) await cell(directGrid, field).fill(value);
      await cell(directGrid, 'Ghi chú công việc').fill('Dọn rãnh trước khi mưa');
      await cell(directGrid, 'Ghi chú nhật ký').fill('Đã thông đường thoát nước');
      await cell(directGrid, 'Nguyên nhân nhập bù').fill('Đối chiếu sổ hiện trường');
      await directGrid.getByRole('button', { name: 'Sao chép dòng 1', exact: true }).click();
      assert.equal(await cell(directGrid, 'Hạng mục', 2).inputValue(), 'Dọn rãnh thoát nước');
      assert.equal(await cell(directGrid, 'Giờ bắt đầu', 2).inputValue(), '10:00');
      assert.equal(await cell(directGrid, 'Khối lượng thực tế', 2).inputValue(), '');
      assert.equal(await cell(directGrid, 'Nhiên liệu nhận (lít)', 2).inputValue(), '');
      await directGrid.getByRole('button', { name: 'Xóa dòng 2', exact: true }).click();
      await directGrid.evaluate(table => { table.parentElement.scrollLeft = 0; });
      await captureReview(page, 'phat-sinh-bang-nhap', 'Công việc phát sinh · Bảng nhập kiểu Excel');
      await page.getByRole('button', { name: 'Lưu công việc và gửi nhật ký', exact: true }).click();
      const saved = page.getByRole('table', { name: 'Kết quả đã lưu' });
      await saved.getByRole('cell', { name: 'Dọn rãnh thoát nước' }).waitFor();
      assert.equal(await saved.getByRole('link').count(), 2);
      await saved.getByRole('cell', { name: /Đã thông đường thoát nước/ }).waitFor();
      await saved.getByRole('cell', { name: 'Dọn rãnh trước khi mưa' }).waitFor();
      await saved.getByRole('cell', { name: 'Đối chiếu sổ hiện trường' }).waitFor();
      assert.equal(await page.getByRole('button', { name: 'Lưu công việc và gửi nhật ký', exact: true }).count(), 0);
      const directDiaryPath = await saved.getByRole('link', { name: 'Xem nhật ký', exact: true }).getAttribute('href');
      const directDiaryCode = await saved.locator('tbody tr').first().locator('td').nth(-2).innerText();
      assert.equal(await saved.locator('tbody tr').first().locator('td').count(), 32);
      await page.setViewportSize({ width: 1920, height: 900 });
      await capture(page, '09-nhap-phat-sinh-cap-ca-hai-ma', 'Công việc phát sinh · Kết quả đã lưu');
      for (const width of [320, 390, 1366, 1440]) {
        await page.setViewportSize({ width, height: 880 });
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'Report sheet overflow at ' + width);
      }
      await saved.evaluate(table => { table.parentElement.scrollLeft = table.parentElement.scrollWidth; });
      await captureReview(page, 'phat-sinh-hai-ma', 'Công việc phát sinh · Hai mã liên kết ở cuối bảng');
      await page.goto(origin + '/giao-cong-viec');
      const assignments = page.getByRole('tabpanel', { name: /Phân công trong kỳ/ }).getByRole('table');
      await assignments.getByRole('columnheader', { name: 'ID công việc', exact: true }).waitFor();
      await assignments.getByRole('button', { name: 'Xem chi tiết', exact: true }).first().waitFor();
      assert.equal(await assignments.getByRole('link', { name: /^\d{9,}$/ }).count(), 0);
      await captureReview(page, 'giao-viec-bo-loc-khoang-ngay', 'Giao công việc · Khoảng ngày và nút tác vụ');
      await page.getByRole('button', { name: 'Giao việc ngoài kế hoạch', exact: true }).click();
      const assignGrid = page.getByRole('table', { name: 'Bảng giao việc ngoài kế hoạch' });
      await assignGrid.getByRole('columnheader', { name: 'Đội trưởng quản lý', exact: true }).waitFor();
      assert.equal(await assignGrid.getByRole('columnheader', { name: /Nhiên liệu/ }).count(), 0);
      await fillWorkRow(assignGrid, 'San đường công vụ', '10:00', '11:00');
      await cell(assignGrid, 'Khối lượng giao').fill('12');
      await cell(assignGrid, 'Ghi chú công việc').fill('San từ đầu lô đến cuối lô');
      await page.getByRole('button', { name: 'Lưu phân công', exact: true }).click();
      await saved.getByRole('cell', { name: 'San đường công vụ' }).waitFor();
      assert.equal(await saved.getByRole('link').count(), 1);
      const browserWorkCode = await saved.locator('tbody tr').first().locator('td').first().innerText();
      await capture(page, '10-giao-ngoai-ke-hoach-cap-ma-cong-viec');
      await saved.getByRole('link', { name: 'Xem công việc', exact: true }).click();
      await page.getByRole('heading', { name: 'San đường công vụ' }).waitFor();
      assert.equal(await page.getByRole('button', { name: /^Lưu/ }).count(), 0);
      await page.getByRole('link', { name: 'Điều chỉnh phân công', exact: true }).click();
      await page.waitForURL('**/chinh-sua?*');
      const workEditor = page.locator('main');
      await workEditor.getByRole('table', { name: 'Chỉnh sửa thông tin giao việc' }).waitFor();
      assert.equal(await page.getByRole('dialog').count(), 0);
      await workEditor.getByRole('button', { name: 'Lưu điều chỉnh', exact: true }).waitFor();
      await workEditor.getByText('Đang tải xe và tài xế theo lịch…', { exact: true }).waitFor({ state: 'hidden' });
      await captureReview(page, 'giao-viec-dieu-chinh-phan-cong', 'Giao công việc · Trang điều chỉnh phân công');
      await workEditor.getByLabel('Ghi chú giao công việc').fill('San thêm mép đường');
      await workEditor.getByRole('button', { name: 'Lưu điều chỉnh', exact: true }).click();
      await workEditor.getByRole('table', { name: 'Chỉnh sửa thông tin giao việc' }).waitFor({ state: 'hidden' });
      const savedWorkPath = new URL(page.url()).pathname;
      await page.getByRole('link', { name: 'Nhật ký hoạt động', exact: true }).click();
      await page.getByRole('cell', { name: 'San thêm mép đường', exact: true }).waitFor();
      await captureReview(page, 'giao-viec-nhat-ky-hoat-dong', 'Giao công việc · Nhật ký hoạt động');
      await page.goto(origin + savedWorkPath + '/dieu-chinh-lich?date=' + chain.date);
      await page.getByRole('table', { name: 'Bảng điều chỉnh lịch' }).waitFor();
      assert.equal(await page.getByRole('dialog').count(), 0);
      await captureReview(page, 'giao-viec-dieu-chinh-lich', 'Giao công việc · Điều chỉnh lịch');
      await page.goto(origin + directDiaryPath);
      await page.getByRole('heading', { name: 'Nhật ký công việc', exact: true }).waitFor();
      assert.equal(await page.getByRole('button', { name: 'Lưu chỉnh sửa', exact: true }).count(), 0);
      const diarySearch = '/nhap-bao-cao-ngay?view=reports&day=' + chain.date + '&month=' + chain.date.slice(0, 7);
      await chiefPage.goto(origin + diarySearch);
      const directRow = chiefPage.getByRole('row').filter({ has: chiefPage.getByRole('button', { name: 'Xem nhật ký ' + directDiaryCode, exact: true }) });
      await directRow.getByRole('link', { name: 'Chỉnh sửa nhật ký', exact: true }).waitFor();
      assert.equal(await directRow.getByRole('button', { name: /^(Trả lại|Từ chối)$/ }).count(), 0);
      await directRow.getByRole('link', { name: 'Chỉnh sửa nhật ký', exact: true }).click();
      await chiefPage.getByRole('table', { name: 'Chỉnh sửa số liệu' }).getByLabel('Khối lượng thực tế', { exact: true }).fill('4');
      await captureReview(chiefPage, 'truong-co-gioi-sua-nhat-ky', 'Trưởng Cơ giới · Trang chỉnh sửa số liệu nhật ký');
      await chiefPage.getByRole('button', { name: 'Lưu chỉnh sửa', exact: true }).click();
      await chiefPage.getByText('Đã lưu chỉnh sửa.', { exact: true }).waitFor();
      const savedRecord = await api('GET', '/daily-reports/' + directDiaryPath.split('/').pop(), adminToken);
      await chiefPage.getByRole('table', { name: 'Nhật ký công việc dạng bảng' }).getByRole('cell', { name: savedRecord.valuesJson.lastEditorName, exact: true }).waitFor();
      assert.equal(savedRecord.valuesJson.reportedOutput, 3);
      assert.equal(savedRecord.valuesJson.actualOutput, 4);
      assert.equal(await chiefPage.getByRole('button', { name: 'Lưu chỉnh sửa', exact: true }).count(), 0);
      assert.equal(await chiefPage.getByRole('link', { name: 'Về báo cáo ngày', exact: true }).getAttribute('href'), diarySearch);
      await chiefPage.getByRole('link', { name: 'Về báo cáo ngày', exact: true }).click();
      await directRow.getByRole('button', { name: 'Duyệt', exact: true }).click();
      await chiefPage.getByText('Đã duyệt báo cáo.', { exact: true }).waitFor();
      const directReportQuery = new URLSearchParams({ source: 'production', fromDate: chain.date, toDate: chain.date, diaryCode: directDiaryCode });
      const adminPage = await startPage(adminAuth);
      await adminPage.goto(origin + '/bao-cao/danh-sach-lenh-dieu-xe?' + directReportQuery);
      await adminPage.getByRole('button', { name: 'Xem mã nhật ký ' + directDiaryCode, exact: true }).click();
      const approvedTable = adminPage.getByRole('dialog').getByRole('table', { name: 'Nhật ký công việc dạng bảng' });
      const approvedColumns = await approvedTable.getByRole('columnheader').allTextContents();
      const approvedCells = approvedTable.getByRole('cell');
      assert.equal(await approvedCells.nth(approvedColumns.indexOf('Năng suất tài xế nhập')).innerText(), '3');
      assert.equal(await approvedCells.nth(approvedColumns.indexOf('Năng suất thực tế')).innerText(), '4');
      assert.equal(await approvedCells.nth(approvedColumns.indexOf('Người chỉnh sửa')).innerText(), savedRecord.valuesJson.lastEditorName);
      passed('Chrome correction and approval from the list, with original and final outputs in the consolidated report');

      await adminPage.goto(origin + '/phan-quyen/nhom-quyen');
      await adminPage.getByPlaceholder('Tìm mã hoặc tên nhóm quyền…').fill(group.name);
      const groupRow = adminPage.getByRole('row').filter({ hasText: group.name });
      const edit = () => groupRow.getByRole('button', { name: 'Chỉnh sửa', exact: true }).click({ timeout: 12000 });
      await edit();
      await captureReview(adminPage, 'phan-quyen-sua-nhom-quyen', 'Phân quyền · Popup chỉnh sửa nhóm quyền');
      const diaryPermission = adminPage.getByRole('checkbox', { name: /^Nhật ký ngày — .*: Chỉnh sửa số liệu nhật ký đã gửi$/ });
      await diaryPermission.waitFor();
      await adminPage.getByRole('checkbox', { name: /Nhật ký tài xế .*: Sửa nhật ký trước khi duyệt/ }).waitFor();
      assert.equal(await adminPage.getByRole('checkbox', { name: /^Nhật ký ngày — .*: .*trả lại/i }).count(), 0);
      const action = adminPage.getByRole('checkbox', { name: 'Kế hoạch đơn vị (UC16): Tạo kế hoạch / kiểm tra tệp', exact: true });
      assert.equal(await action.isChecked(), true);
      await adminPage.setViewportSize({ width: 390, height: 844 });
      await adminPage.getByRole('dialog').locator('summary').filter({ hasText: /^Công việc hằng ngày$/ }).click();
      await action.uncheck();
      await captureReview(adminPage, 'phan-quyen-sua-nhom-quyen-dien-thoai', 'Phân quyền · Thao tác theo phân hệ trên điện thoại');
      await adminPage.getByRole('button', { name: 'Lưu nhóm quyền', exact: true }).click();
      await adminPage.getByRole('heading', { name: 'Sửa nhóm quyền' }).waitFor({ state: 'hidden' });
      await adminPage.setViewportSize({ width: 1440, height: 900 });
      await edit();
      assert.equal(await action.isChecked(), false);
      await api('POST', route + '/preview', planToken, form, 403);
      passed('Chrome permission matrix edit, save, reopen and API enforcement');
      await adminPage.goto(origin + '/danh-muc/cong-viec');
      if (review) {
        await adminPage.getByRole('button', { name: 'Thêm danh mục', exact: true }).click();
        const createCatalog = adminPage.getByRole('dialog', { name: 'Thêm danh mục', exact: true });
        await createCatalog.waitFor();
        await capture(adminPage, 'danh-muc-them-cong-viec', 'Danh mục công việc · Popup thêm công việc');
        await createCatalog.getByRole('button', { name: 'Đóng', exact: true }).last().click();
      }
      await adminPage.getByPlaceholder('Tìm kiếm nhanh theo thông tin danh mục…').fill(job.code);
      const vocabularyRow = adminPage.getByRole('row').filter({ has: adminPage.getByRole('cell', { name: job.code, exact: true }) });
      await vocabularyRow.getByRole('button', { name: 'Chỉnh sửa', exact: true }).click();
      const catalogEditor = adminPage.getByRole('dialog', { name: 'Chỉnh sửa danh mục' });
      assert.equal(await catalogEditor.getByLabel('Tên tiếng Anh', { exact: true }).inputValue(), translatedWork.en);
      assert.equal(await catalogEditor.getByText('Google Dịch · Nháp', { exact: true }).count(), 2);
      await captureReview(adminPage, 'danh-muc-sua-ban-dich', 'Danh mục công việc · Popup sửa bản dịch nháp Google Dịch');
      await catalogEditor.getByLabel('Tên tiếng Khmer', { exact: true }).fill(translatedWork.km);
      const catalogSaved = adminPage.waitForResponse(response => response.url().endsWith(workCatalogUrl) && response.request().method() === 'PUT');
      await catalogEditor.getByRole('button', { name: 'Lưu danh mục', exact: true }).click();
      assert.equal((await catalogSaved).status(), 200);
      await catalogEditor.waitFor({ state: 'hidden' });
      await vocabularyRow.getByRole('button', { name: 'Xem chi tiết', exact: true }).click();
      const catalogReader = adminPage.getByRole('dialog', { name: 'Chi tiết danh mục' });
      assert.equal(await catalogReader.getByLabel('Tên tiếng Khmer', { exact: true }).inputValue(), translatedWork.km);
      assert.equal(await catalogReader.getByText('Google Dịch · Nháp', { exact: true }).count(), 1);
      await capture(adminPage, 'danh-muc-cong-viec-ban-dich', 'Danh mục công việc · Bản dịch Anh và Khmer');
      await catalogReader.getByRole('button', { name: 'Đóng', exact: true }).last().click();
      passed('Chrome edits and reads translator-managed work names in the shared catalog');

      const driverPage = await startPage(chain.driverAuth);
      await driverPage.setViewportSize({ width: 390, height: 844 });
      await driverPage.goto(origin + '/nhat-ky-tai-xe.html?reportId=' + chain.linkedId);
      assert.equal(await driverPage.locator('#login-button').isDisabled(), true);
      assert.equal(await driverPage.locator('#country').evaluate(element => getComputedStyle(element).appearance), 'none');
      assert.equal(await driverPage.locator('#actualOutput').evaluate(element => getComputedStyle(element).appearance), 'textfield');
      await driverPage.locator('#country').selectOption('VN');
      await driverPage.getByRole('button', { name: 'Tiếp tục', exact: true }).click();
      const diary = driverPage.getByRole('dialog', { name: 'Nhật ký công việc', exact: true });
      await diary.waitFor();
      assert.equal(await diary.locator('dl[aria-label="ID hồ sơ"]').count(), 0);
      await diary.getByRole('row', { name: /Khối lượng thực tế/ }).waitFor();
      assert.equal(await diary.locator('#actualOutput').isDisabled(), true);
      if (review) {
        await capture(driverPage, 'tai-xe-chi-tiet-da-duyet', 'Tài xế · Nhật ký đã duyệt');
        await diary.locator('#assignment-info summary').click();
        await diary.locator('#assignment-info').scrollIntoViewIfNeeded();
        await capture(driverPage, 'tai-xe-thong-tin-phan-cong', 'Tài xế · Thông tin phân công trong nhật ký');
        await diary.locator('#report-history summary').click();
        await diary.locator('#history .card').first().waitFor();
        await diary.locator('#history .card').first().scrollIntoViewIfNeeded();
        await capture(driverPage, 'tai-xe-lich-su-nhat-ky', 'Tài xế · Lịch sử nhập, sửa và duyệt');
      }
      await diary.locator('#close-dialog').click();
      assert.deepEqual(await driverPage.locator('#diary-table-head th').allTextContents().then(labels => labels.slice(0, 2)), ['ID công việc', 'ID nhật ký']);
      const driverCode = driverPage.locator('#diary-table').getByRole('link', { name: chain.diaryCode, exact: true }).filter({ visible: true });
      await driverCode.waitFor();
      if (review) {
        await capture(driverPage, 'tai-xe-so-nhat-ky', 'Tài xế · Danh sách nhật ký · Cột chính');
        await driverPage.locator('#columns-all').click();
        await capture(driverPage, 'tai-xe-nhat-ky-tat-ca-cot', 'Tài xế · Nhật ký · Hiện tất cả');
        await driverPage.locator('#diary-table').locator('..').evaluate(el => { el.scrollLeft = el.scrollWidth; });
        await capture(driverPage, 'tai-xe-nhat-ky-cot-cuoi', 'Tài xế · Nhật ký · Các cột bên phải');
        await driverPage.locator('#columns-main').click();
        await driverPage.locator('#activity-panel summary').click();
        await driverPage.locator('#activity-form').scrollIntoViewIfNeeded();
        await capture(driverPage, 'tai-xe-tinh-trang-xe', 'Tài xế · Báo xe không hoạt động');
        await driverPage.evaluate(() => window.scrollTo(0, 0));
      }
      assert.equal(await driverCode.evaluate(element => getComputedStyle(element.closest('tr')).display), 'table-row');
      assert.ok(await driverPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
      await api('GET', '/unit-dispatch/sheet-import/report?source=production&scope=page&fromDate=' + chain.date + '&toDate=' + chain.date, chain.driverAuth.accessToken, undefined, 403);
      passed('Chrome mobile driver opens own diary, shows the metric table and cannot view the consolidated report');

      await driverPage.locator('#date').click();
      const driverCalendar = driverPage.locator('#fleet-date-picker');
      await driverCalendar.getByRole('button', { name: 'Hôm nay', exact: true }).waitFor();
      const mobileCalendarBounds = await driverCalendar.boundingBox();
      assert.ok(mobileCalendarBounds.x >= 0 && mobileCalendarBounds.x + mobileCalendarBounds.width <= driverPage.viewportSize().width);
      await captureReview(driverPage, 'lich-chon-ngay-tai-xe', 'Tài xế · Lịch chọn ngày trên điện thoại');
      await driverPage.keyboard.press('Escape');
      await driverPage.getByRole('tab', { name: 'Đợt & lũy kế', exact: true }).click();
      await driverPage.getByText('Lũy kế đã duyệt', { exact: true }).first().waitFor();
      await driverPage.locator('progress[aria-label="% hoàn thành"][aria-valuetext="14,55%"]').first().waitFor();
      for (const width of [320, 390, 1366, 1440]) {
        await driverPage.setViewportSize({ width, height: 844 });
        assert.ok(await driverPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      }
      await driverPage.setViewportSize({ width: 390, height: 844 });
      await capture(driverPage, 'tai-xe-dot-va-luy-ke', 'Tài xế · Đợt & Lũy kế');
      await driverPage.getByRole('tab', { name: 'Công việc', exact: true }).click();
      const workRow = driverPage.locator('#work-table tbody tr').filter({ hasText: browserWorkCode });
      await workRow.getByRole('button', { name: 'Nhập nhật ký', exact: true }).waitFor();
      await captureReview(driverPage, 'tai-xe-cong-viec', 'Tài xế · Danh sách công việc');
      await workRow.getByRole('button', { name: 'Nhập nhật ký', exact: true }).click();
      const driverEntry = driverPage.getByRole('dialog', { name: 'Nhập nhật ký', exact: true });
      await driverEntry.waitFor();
      if (review) {
        await capture(driverPage, 'tai-xe-nhap-nhat-ky-moi', 'Tài xế · Popup nhập nhật ký mới');
        await driverEntry.locator('#extras summary').click();
        await driverEntry.locator('#extras').scrollIntoViewIfNeeded();
        await capture(driverPage, 'tai-xe-nhap-thong-tin-bo-sung', 'Tài xế · Nhật ký · Thông tin bổ sung');
        await driverEntry.locator('#extras summary').click();
      }
      for (const [field, value] of Object.entries({ actualOutput: '4', receivedFuel: '3', meterStart: '105', meterEnd: '106', idleHours: '0' })) {
        await driverEntry.locator('#' + field).fill(value);
      }
      await driverEntry.locator('#save-draft').click();
      await driverPage.getByText(/Đã lưu nháp nhật ký/).waitFor();
      await workRow.getByRole('button', { name: 'Sửa nhật ký', exact: true }).click();
      const driverEditor = driverPage.getByRole('dialog', { name: 'Nhật ký công việc', exact: true });
      await driverEditor.waitFor();
      assert.equal(await driverEditor.locator('#actualOutput').inputValue(), '4');
      await driverEditor.locator('#actualOutput').scrollIntoViewIfNeeded();
      await capture(driverPage, '05-tai-xe-nhap-va-gui', 'Tài xế · Sửa bản nháp và gửi duyệt');
      const submittedResponse = driverPage.waitForResponse(response => /\/api\/daily-reports\/\d+$/.test(response.url()) && response.request().method() === 'PUT');
      await driverEditor.locator('#send-report').click();
      const driverSave = await submittedResponse;
      assert.equal(driverSave.status(), 200, await driverSave.text());
      const { data: entered } = await driverSave.json();
      assert.equal(entered.workCode, browserWorkCode);
      assert.equal(entered.status, 'SUBMITTED_ON_TIME');
      await driverPage.getByText(/Đã gửi duyệt nhật ký/).waitFor();
      await workRow.getByRole('button', { name: 'Sửa nhật ký', exact: true }).click();
      await driverEditor.locator('#actualOutput').fill('5');
      await captureReview(driverPage, 'tai-xe-sua-cho-duyet', 'Tài xế · Sửa nhật ký đang chờ duyệt');
      const revision = driverPage.waitForResponse(response => response.url().endsWith('/api/daily-reports/' + entered.id) && response.request().method() === 'PUT');
      await driverEditor.getByRole('button', { name: 'Lưu thay đổi', exact: true }).click();
      const changedResponse = await revision;
      const revisionPayload = changedResponse.request().postDataJSON();
      assert.equal(changedResponse.status(), 200, await changedResponse.text());
      const changed = (await changedResponse.json()).data;
      assert.equal(changed.status, 'SUBMITTED_ON_TIME');
      assert.equal(changed.displayCode, entered.displayCode);
      assert.equal(changed.valuesJson.actualOutput, 5);
      await driverPage.getByText(/Đã lưu thay đổi/).waitFor();
      const accepted = await api('POST', '/daily-reports/' + changed.id + '/confirm', headToken, { expectedVersion: changed.version }, 201);
      await api('PUT', '/daily-reports/' + changed.id, chain.driverAuth.accessToken, { ...revisionPayload, expectedVersion: accepted.version }, 409);
      await driverPage.locator('#refresh').click();
      await workRow.getByRole('button', { name: 'Xem nhật ký', exact: true }).click();
      await driverEditor.waitFor();
      assert.equal(await driverEditor.locator('#actualOutput').isDisabled(), true);
      assert.equal(await driverEditor.locator('#send-report').isVisible(), false);
      await driverEditor.locator('#close-dialog').click();
      if (review) {
        const publicDriver = await browser.newPage({ viewport: { width: 390, height: 844 } });
        await publicDriver.goto(origin + '/nhat-ky-tai-xe.html');
        await publicDriver.locator('#country').waitFor();
        await capture(publicDriver, 'tai-xe-chon-quoc-gia', 'Tài xế · Đăng nhập và chọn quốc gia');
        for (const [country,name] of [['VN','tiếng Việt'],['US','tiếng Anh'],['KH','tiếng Khmer']]) {
          await publicDriver.locator('#country').selectOption(country);
          await publicDriver.locator('html').getAttribute('lang');
          await capture(publicDriver, 'tai-xe-dang-nhap-' + country.toLowerCase(), 'Tài xế · Đăng nhập ' + name);
        }
        await publicDriver.close();
      }
      for (const [country,language,heading,tab] of [['US','en','My work','Batch progress'],['KH','km','ការងាររបស់ខ្ញុំ','វគ្គ និងវឌ្ឍនភាព']]) {
        const localized = country === 'US' ? await browser.newPage() : await startPage(chain.driverAuth);
        await localized.setViewportSize({ width: 320, height: 780 });
        await localized.goto(origin + '/nhat-ky-tai-xe.html');
        assert.equal(await localized.locator('#login-button').isDisabled(), true);
        await localized.locator('#country').selectOption(country);
        assert.equal(await localized.locator('html').getAttribute('lang'), language);
        if (country === 'US') {
          await localized.getByLabel('Username', { exact: true }).fill(chain.driverAuth.user.username);
          await localized.getByLabel('Password', { exact: true }).fill(password);
        }
        await localized.locator('#login-button').click();
        await localized.getByRole('heading', { name: heading, exact: true }).waitFor();
        await localized.locator('#work-table').getByText(translatedWork[language], { exact: true }).first().waitFor();
        await captureReview(localized, 'tai-xe-cong-viec-' + language, 'Tài xế · Công việc · ' + (language === 'km' ? 'Tiếng Khmer' : 'Tiếng Anh'));
        await localized.getByRole('tab', { name: tab, exact: true }).click();
        await localized.getByRole('heading', { name: translatedWork[language], exact: true }).first().waitFor();
        if (language === 'km') {
          assert.ok(await localized.evaluate(async () => (await document.fonts.load('700 16px "Driver Khmer"', 'កម្ពុជា')).length > 0));
        }
        await localized.locator('.batch-card').first().waitFor();
        assert.ok(await localized.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
        if (language === 'km') await capture(localized, 'tai-xe-tieng-khmer', 'Tài xế · Đợt & Lũy kế · Tiếng Khmer');
        else await captureReview(localized, 'tai-xe-luy-ke-tieng-anh', 'Tài xế · Đợt & Lũy kế · Tiếng Anh');
        await localized.reload();
        await localized.getByRole('heading', { name: heading, exact: true }).waitFor();
        await localized.goto(origin + '/nhat-ky-tai-xe.html?reportId=' + chain.linkedId);
        await localized.getByRole('dialog').getByRole('heading', { name: translatedWork[language], exact: true }).waitFor();
        await captureReview(localized, 'tai-xe-chi-tiet-nhat-ky-' + language, 'Tài xế · Xem nhật ký · ' + (language === 'km' ? 'Tiếng Khmer' : 'Tiếng Anh'));
        if (review) {
          await localized.locator('#close-dialog').click();
          await capture(localized, 'tai-xe-danh-sach-nhat-ky-' + language, 'Tài xế · Danh sách nhật ký · ' + (language === 'km' ? 'Tiếng Khmer' : 'Tiếng Anh'));
        }
        await localized.close();
      }
      passed('Chrome driver saves draft, edits while pending, locks after approval, and switches Vietnamese, English and Khmer');

      await adminPage.goto(origin + '/bao-cao/danh-sach-lenh-dieu-xe');
      await adminPage.getByText('Chọn đủ Từ ngày và Đến ngày hợp lệ để xem bảng.', { exact: true }).waitFor();
      await adminPage.getByLabel('Từ ngày', { exact: true }).fill(chain.date);
      await adminPage.getByLabel('Đến ngày', { exact: true }).fill(chain.date);
      await adminPage.getByRole('button', { name: 'Bộ lọc nâng cao', exact: true }).click();
      await adminPage.getByLabel('Mã nhật ký', { exact: true }).fill(chain.diaryCode);
      const code = adminPage.getByRole('button', { name: 'Xem mã nhật ký ' + chain.diaryCode, exact: true });
      await code.waitFor();
      assert.equal(await code.count(), 1);
      assert.equal(await code.evaluate(button => button.closest('td') === button.closest('tr').lastElementChild), true);
      for (const width of [390, 1440]) {
        await adminPage.setViewportSize({ width, height: 880 });
        assert.ok(await adminPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
      }
      await code.click();
      await adminPage.getByRole('heading', { name: 'Nhật ký công việc', exact: true }).waitFor();
      passed('Chrome read-only report filters, last diary column, two widths, and API access');

      const reorder = async page => {
        const toggle = page.getByRole('switch', { name: 'Sắp xếp giảm dần' }).first();
        await toggle.waitFor();
        if (await toggle.getAttribute('aria-checked') === 'false') await toggle.click();
      };
      await adminPage.setViewportSize({ width: 1600, height: 960 });
      await adminPage.goto(origin + '/ke-hoach-xi-nghiep');
      await adminPage.getByRole('searchbox', { name: 'Tìm kiếm dữ liệu...' }).fill('Kiểm tra cấp mã');
      for (const row of ordered) await adminPage.getByText(row.plan.displayCode, { exact: true }).first().waitFor();
      const verifyListLayout = async (summary, table, name) => {
        const cards = adminPage.getByRole(summary, { name });
        await cards.waitFor();
        for (const width of [320, 390, 430, 1366, 1440]) {
          await adminPage.setViewportSize({ width, height: 880 });
          await adminPage.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth + 1);
          const [filters, strip, list] = await Promise.all([
            adminPage.getByLabel('Từ ngày', { exact: true }).boundingBox(), cards.boundingBox(), table.boundingBox(),
          ]);
          assert.ok(filters && strip && list && filters.y < strip.y && strip.y < list.y, name + ' order at ' + width);
          assert.ok(strip.x >= 0 && strip.x + strip.width <= width + 1, name + ' cards at ' + width);
        }
      };
      const planTable = adminPage.getByRole('table', { name: 'Danh sách kế hoạch' });
      await verifyListLayout('group', planTable, 'Thống kê theo trạng thái');
      const planCards = adminPage.getByRole('group', { name: 'Thống kê theo trạng thái' });
      await planCards.getByRole('button', { name: 'Bản nháp · 0' }).click();
      assert.equal(await planTable.getByText(ordered[0].plan.displayCode, { exact: true }).count(), 0);
      await planCards.getByRole('button', { name: /^Tổng kế hoạch/ }).click();
      await planTable.getByText(ordered[0].plan.displayCode, { exact: true }).waitFor();
      await capture(adminPage, '02-ma-ke-hoach-hai-xi-nghiep');

      await adminPage.goto(origin + '/giao-cong-viec?date=' + chain.date);
      for (const row of ordered) {
        const workCell = adminPage.getByRole('cell', { name: new RegExp(row.work.displayCode + '$') });
        const workRow = adminPage.getByRole('row').filter({ has: workCell });
        await workRow.getByRole('cell', { name: new RegExp(row.plan.displayCode + '$') }).waitFor();
        assert.equal(await workRow.getByRole('link', { name: 'Xem kế hoạch', exact: true }).count(), 0);
        await workRow.getByRole('button', { name: 'Xem chi tiết', exact: true }).waitFor();
        assert.equal(await workRow.getByRole('link', { name: /^\d{9,}$/ }).count(), 0);
        await workCell.scrollIntoViewIfNeeded();
      }
      const assignmentsTable = adminPage.getByRole('tabpanel', { name: /Phân công trong kỳ/ }).getByRole('table');
      await verifyListLayout('tablist', assignmentsTable, 'Tình hình giao việc');
      const workStatuses = adminPage.getByRole('tablist', { name: 'Tình hình giao việc' });
      assert.equal(await workStatuses.getByRole('tab').count(), 4);
      assert.equal(await adminPage.getByRole('group', { name: 'Nguồn lực hôm nay' }).count(), 0);
      await workStatuses.getByRole('tab', { name: /^Đã phân công/ }).click();
      await adminPage.getByRole('tabpanel', { name: /^Đã phân công/ }).getByRole('table').waitFor();
      await workStatuses.getByRole('tab', { name: /^Phân công trong kỳ/ }).click();
      await assignmentsTable.waitFor();
      passed('Chrome shows four assignment tabs and omits the resource cards');
      await capture(adminPage, '04-ma-cong-viec-hai-xi-nghiep');

      await adminPage.goto(origin + '/nhap-bao-cao-ngay?view=reports&day=' + chain.date + '&month=' + chain.date.slice(0, 7));
      const diaryTable = adminPage.getByRole('table', { name: 'Danh sách báo cáo ngày' });
      await diaryTable.waitFor();
      await reorder(adminPage);
      for (const row of ordered) {
        const diaryRow = diaryTable.getByRole('row').filter({ has: adminPage.getByRole('button', { name: 'Xem nhật ký ' + row.diary.displayCode, exact: true }) });
        await diaryRow.getByRole('cell', { name: new RegExp(row.work.displayCode + '$') }).waitFor();
        assert.equal(await diaryRow.getByRole('link', { name: /^(Xem công việc|Xem kế hoạch)$/ }).count(), 0);
      }
      await verifyListLayout('group', diaryTable, 'Thống kê theo trạng thái');
      const diaryCards = adminPage.getByRole('group', { name: 'Thống kê theo trạng thái' });
      await diaryCards.getByRole('button', { name: /^Chờ xác nhận · [1-9]/ }).click();
      await adminPage.waitForURL(url => url.searchParams.get('status') === 'SUBMITTED_ON_TIME');
      await diaryCards.getByRole('button', { name: /^Tổng báo cáo/ }).click();
      await adminPage.waitForURL(url => !url.searchParams.has('status'));
      await capture(adminPage, '06-ma-nhat-ky-nguoc-thu-tu-giao');
      passed('Chrome aligned filters, cards and tables on the three lists at five viewport widths');

      const [first, second] = ordered;
      await diaryTable.getByRole('button', { name: 'Xem nhật ký ' + first.diary.displayCode, exact: true }).click();
      await adminPage.getByRole('heading', { name: 'Nhật ký công việc', exact: true }).waitFor();
      await capture(adminPage, '07-xem-va-duyet-nhat-ky');
      await adminPage.getByRole('link', { name: 'Về báo cáo ngày', exact: true }).click();
      const firstDiaryRow = diaryTable.getByRole('row').filter({ has: adminPage.getByRole('button', { name: 'Xem nhật ký ' + first.diary.displayCode, exact: true }) });
      await firstDiaryRow.getByRole('button', { name: 'Duyệt', exact: true }).click();
      await adminPage.getByText('Đã duyệt báo cáo.', { exact: true }).waitFor();
      await api('POST', '/daily-reports/' + second.diary.id + '/confirm', adminToken, { expectedVersion: second.diary.version }, 201);

      const query = new URLSearchParams({ source: 'production', fromDate: chain.date, toDate: chain.date, diaryCode: first.diary.displayCode });
      await adminPage.goto(origin + '/bao-cao/danh-sach-lenh-dieu-xe?' + query);
      await adminPage.getByRole('button', { name: 'Xem mã nhật ký ' + first.diary.displayCode, exact: true }).waitFor();
      await adminPage.getByRole('button', { name: 'Bộ lọc nâng cao', exact: true }).click();
      assert.equal(await adminPage.getByLabel('Mã nhật ký', { exact: true }).inputValue(), first.diary.displayCode);
      await capture(adminPage, '08-bao-cao-tong-hop-loc-theo-ma-nhat-ky');
      console.log(JSON.stringify(ordered.map(({ unit, plan, work, diary }) => ({
        unit: unit.name, plan: plan.displayCode, work: work.displayCode, diary: diary.displayCode,
      }))));
      passed('Chrome captured Fleet workflow and localized driver screenshots and verified two-unit code order');
    }
  } finally {
    await browser?.close();
    await app.close();
  }
}

(async () => {
  try {
    await client.$transaction(async tx => { await check(tx); throw rollback; }, { timeout: process.env.FLEET_WORK_REVIEW_DIR ? 210000 : 120000 });
  } catch (error) {
    if (error !== rollback) throw error;
  } finally {
    await client.$disconnect();
    const { privateDocumentPath } = require('../dist/fleet-operations/plan-extraction');
    for (const key of sourceKeys) await unlink(privateDocumentPath(key));
  }
  console.log(JSON.stringify({ schema: 'fleet_test', rolledBack: true, outcomes }, null, 2));
})().then(() => process.exit(0), error => { console.error(error); process.exit(1); });
