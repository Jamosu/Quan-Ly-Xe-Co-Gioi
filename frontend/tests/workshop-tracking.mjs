// UI-only check against local Vite. All API requests are intercepted in a clean browser context.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const { chromium } = createRequire(import.meta.url)('playwright-core');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1536, height: 900 } });
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const snap = async (name) => page.screenshot({ path: join(tmpdir(), 'qlsc-' + name + '.png') });
  const user = {
    id: 1,
    role: 'SUPER_ADMIN',
    code: 'TEST',
    application: 'FLEET',
    username: 'demo',
    fullName: 'Quản trị mẫu',
  };
  const now = Date.now();
  const records = [
    ['RECEIVED', 'Chờ tiếp nhận', 'Xe tải', 'Kiểm tra đèn báo nhiệt'],
    ['IN_PROGRESS', 'Đang thực hiện', 'Máy đào', 'Thay gioăng xi lanh'],
    ['WAITING_PARTS', 'Chờ vật tư', 'Máy kéo', 'Thay lọc thủy lực'],
    ['READY_FOR_ACCEPTANCE', 'Chờ nghiệm thu', 'Xe ben', 'Kiểm tra phanh'],
    ['COMPLETED', 'Hoàn thành', 'Xe tải', 'Phục hồi hệ thống lái'],
    ['ASSESSED', 'Đang kiểm tra', 'Máy xúc', 'Kiểm tra đường dầu'],
  ].map(([status, step, name, issue], i) => {
    const kind = i === 3 ? 'BD' : 'SC',
      shop = i % 2 ? 'Xưởng Cơ giới 02' : 'Xưởng Cơ giới 01';
    const crew = i
      ? ' · Thợ chính ' +
        (i % 2 ? 'Lê Minh' : 'Võ An') +
        (i === 2 ? ' · Thợ hỗ trợ Trần Bình' : '') +
        ' · Ca làm Ca sáng'
      : '';
    return {
      id: i + 1,
      vehicle: { name, code: 'XE-00' + (i + 1) },
      status,
      incidentLocation: shop,
      type: kind === 'BD' ? 'MAINTENANCE' : 'REPAIR',
      issueDescription:
        kind +
        '-0000' +
        (i + 1) +
        ' · ' +
        (kind === 'BD' ? 'Bảo dưỡng' : 'Sửa chữa') +
        ' · ' +
        shop +
        ' · ' +
        step +
        crew +
        '\n' +
        issue,
      createdAt: new Date(now - (i + 12) * 3600000),
      startedAt: i ? new Date(now - 10 * 3600000) : null,
      plannedEndAt: i ? new Date(now + (i === 2 ? -1 : 5) * 3600000) : null,
      completedAt: i === 4 ? new Date(now) : null,
    };
  });
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith('/api/')) {
      let data = [];
      if (url.pathname.endsWith('/permission-groups/access'))
        data = { groupId: null, isActive: true, permissions: null, screens: [], actions: {} };
      if (url.pathname.endsWith('/vehicles/workshop-progress') && url.searchParams.get('ownership') === 'KLH')
        data = records;
      return route.fulfill({ json: { data } });
    }
    return url.origin === 'http://localhost:5173' ? route.continue() : route.abort();
  });
  await page.addInitScript((user) => {
    sessionStorage.setItem('thaco_auth_user', JSON.stringify(user));
    sessionStorage.setItem('thaco_agri_jwt_token', 'ui-fixture');
  }, user);
  await page.goto('http://localhost:5173/xuong-btsc/theo-doi', { waitUntil: 'domcontentloaded', timeout: 45000 });
  try {
    await page.getByText('SC-00003', { exact: true }).first().waitFor({ timeout: 30000 });
    await page.evaluate(() => document.fonts.ready);
    await snap('fleet-progress');
    await page.getByRole('button', { name: 'Kanban', exact: true }).click();
    const card = page.getByRole('region', { name: 'Chờ vật tư / đối tác' }).getByText('SC-00003');
    await card.waitFor();
    await snap('fleet-kanban');
    await card.click();
    await page.getByRole('dialog').getByText('Trần Bình', { exact: true }).waitFor();
    await snap('fleet-crew');
    await page.keyboard.press('Escape');
    await page.getByLabel('Tìm phiếu', { exact: true }).fill('binh');
    await page.getByText('1 / 6 phiếu').waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await card.waitFor();
    await page.getByLabel('Tìm phiếu', { exact: true }).fill('binh');
    await page.getByText('1 / 6 phiếu').waitFor();
    await card.evaluate((el) =>
      el.closest('section').scrollIntoView({ behavior: 'instant', block: 'nearest', inline: 'start' }),
    );
    await snap('fleet-mobile');
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.getByRole('button', { name: 'Danh sách', exact: true }).click();
    await page.getByText('SC-00003', { exact: true }).first().waitFor();
    assert.equal(await page.getByText('SC-00001', { exact: true }).count(), 0);
    assert.deepEqual(errors, []);
    console.log('OK: list, Kanban, team details, filters and mobile');
  } catch (error) {
    console.log(errors, (await page.locator('body').innerText()).slice(-750));
    throw error;
  }
} finally {
  await browser.close();
}
