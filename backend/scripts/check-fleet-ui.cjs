const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const frontend = path.resolve(__dirname, '../../frontend/src');
const urls = () => {
  const app = fs.readFileSync(path.join(frontend, 'App.tsx'), 'utf8');
  const workshop = fs.readFileSync(path.join(frontend, 'config/workshopRoutes.ts'), 'utf8');
  const routePaths = [...app.matchAll(/<Route path="([^":*]+)" element={<(?!Navigate|LegacyWorkDiaryRedirect)/g)]
    .map(match => '/' + match[1].replace(/^\//, ''));
  const date = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
  const workshopPaths = [...workshop.matchAll(/:\s*'(\/xuong-btsc\/[^']+)'/g)].map(match => match[1]);
  return [...new Set(['/danh-muc/co-cau-don-vi', '/danh-muc/co-cau-cong-ty', '/bao-cao/danh-sach-lenh-dieu-xe',
    '/bao-cao/danh-sach-lenh-dieu-xe?fromDate=' + date.slice(0, 7) + '-01&toDate=' + date,
    ...routePaths, ...workshopPaths,
    ...['complexes', 'regions', 'units', 'areas', 'worksites', 'managers'].map(tab => '/danh-muc/co-cau-don-vi?tab=' + tab),
    ...['ENTERPRISE', 'FARM', 'PLOT', 'LAND_PARCEL'].map(tab => '/danh-muc/co-cau-cong-ty?tab=' + tab),
    '/danh-muc/cau-hinh-gps?tab=map', '/danh-muc/cau-hinh-gps?tab=icons',
    '/ngoai-le-van-hanh?tab=xe', '/ngoai-le-van-hanh?tab=tai-xe', '/ngoai-le-van-hanh?tab=purpose',
    '/nhap-bao-cao-ngay?view=assignments',
  ])];
};

const popups = [
  ['/doi-xe', 'Thêm Xe/MMTB'], ['/doi-xe', 'Xem chi tiết'], ['/doi-xe/tiep-nhan', 'Lập phiếu mượn Xe/MMTB'],
  ['/nhap-bao-cao-ngay', 'Nhập Excel'], ['/ngoai-le-van-hanh', 'Cấu hình ngưỡng'],
  ['/kiem-tra-hien-truong', 'Lập biên bản kiểm tra'],
  ['/danh-muc/co-cau-don-vi?tab=complexes', 'Thêm Khu liên hợp'],
  ['/danh-muc/co-cau-don-vi?tab=regions', 'Thêm Khu vực'],
  ['/danh-muc/co-cau-don-vi?tab=units', 'Thêm phạm vi phụ trách'],
  ['/danh-muc/co-cau-don-vi?tab=areas', 'Thêm Nơi tập kết'],
  ['/danh-muc/co-cau-don-vi?tab=worksites', 'Thêm khu vực làm việc'],
  ['/danh-muc/co-cau-don-vi?tab=managers', 'Phân công Người phụ trách'],
  ['/danh-muc/co-cau-cong-ty', 'Nhập Excel'],
  ['/danh-muc/trang-thai', 'Thêm danh mục'], ['/danh-muc/loai-dang-kiem', 'Thêm danh mục'],
  ['/phan-quyen/nguoi-dung', 'Tạo tài khoản'], ['/phan-quyen/nhom-quyen', 'Tạo nhóm quyền'],
  ['/phan-quyen/nhom-quyen', 'Xem chi tiết'], ['/phan-quyen/nhom-quyen', 'Chỉnh sửa'],
  ['/danh-muc/cong-viec', 'Thêm danh mục'], ['/danh-muc/cong-viec', 'Xem chi tiết'], ['/danh-muc/cong-viec', 'Chỉnh sửa'],
  ['/doi-xe', 'Chỉnh sửa'], ['/doi-xe/xe-thue', 'Xem chi tiết'], ['/doi-xe/mmtb', 'Xem chi tiết'],
  ['/doi-xe/tai-san-khac', 'Xem chi tiết'], ['/doi-xe/nhu-cau-bo-sung', 'Xem chi tiết'],
  ['/danh-muc/nhan-vien', 'Thêm nhân viên'], ['/danh-muc/nhan-vien', 'Xem chi tiết'], ['/danh-muc/nhan-vien', 'Chỉnh sửa'],
  ['/danh-muc/co-cau-don-vi?tab=units', 'Xem chi tiết'], ['/danh-muc/co-cau-don-vi?tab=units', 'Chỉnh sửa'],
  ['/danh-muc/trang-thai', 'Chỉnh sửa'], ['/danh-muc/loai-dang-kiem', 'Chỉnh sửa'],
  ['/xuong-btsc/dang-kiem', 'Xem chi tiết'], ['/xuong-btsc/yeu-cau', 'Xem chi tiết'],
  ['/phan-quyen/nguoi-dung', 'Xem chi tiết'], ['/phan-quyen/nguoi-dung', 'Chỉnh sửa'],
];

const supplementalPopups = [
  ['/doi-xe/tiep-nhan', 'Lập phiếu mượn Xe/MMTB'],
  ['/nhap-bao-cao-ngay', 'Nhập Excel'],
  ['/ngoai-le-van-hanh?tab=fuel', 'Cấu hình ngưỡng'],
  ['/danh-muc/co-cau-don-vi?tab=complexes', 'Thêm Khu liên hợp'],
  ['/danh-muc/co-cau-don-vi?tab=units', 'Thêm phạm vi phụ trách'],
  ['/danh-muc/co-cau-cong-ty', 'Nhập Excel'],
  ['/phan-quyen/nhom-quyen', 'Xem chi tiết'],
  ['/danh-muc/nhan-vien', 'Thêm nhân viên'], ['/danh-muc/nhan-vien', 'Xem hồ sơ'], ['/danh-muc/nhan-vien', 'Sửa thông tin'],
  ['/danh-muc/loai-dang-kiem', 'Chỉnh sửa'],
  ['/xuong-btsc/dang-kiem', 'Xem hồ sơ'], ['/xuong-btsc/yeu-cau', 'Tạo yêu cầu'],
  ['/xuong-btsc/sua-chua', 'Tạo yêu cầu'], ['/xuong-btsc/bao-duong', 'Tạo yêu cầu'],
  ['/phan-quyen/nguoi-dung', 'Xem tài khoản'],
  ['/phan-quyen/nguoi-dung', 'Cập nhật nhóm quyền và phạm vi đơn vị'],
];

const remainingPopups = [
  ['/doi-xe/tiep-nhan', 'Lập phiếu mượn Xe/MMTB'],
  ['/danh-muc/nhan-vien', 'Thêm mới nhân viên'],
  ['/doi-xe/nhu-cau-bo-sung', 'Yêu cầu bổ sung xe'],
  ['/doi-xe/nhu-cau-bo-sung', 'Xem / Xử lý'],
  ['/danh-muc/loai-dang-kiem', 'Xem chi tiết'],
  ['/xuong-btsc/dang-kiem?view=table', 'Xem hồ sơ', 'main tbody tr td:first-child button'],
  ['/xuong-btsc/dang-kiem?view=table', 'Cập nhật đăng kiểm'],
  ['/xuong-btsc/yeu-cau?view=table', 'Chi tiết phiếu', 'main tbody tr button'],
];

const redirected = {
  '/mobile/driver': '/nhap-bao-cao-ngay',
  '/doi-xe/lich-su-phan-xe': '/doi-xe/lich-su',
  '/bao-cao/tuan-thu-nhap-lieu': '/bao-cao/hieu-qua-van-hanh',
};

async function checkFleetUi(admin, publicPage, specialist, front, evidenceDir) {
  const directory = path.join(evidenceDir, 'fleet-ui');
  const gallery = process.env.FLEET_UI_REVIEW === '1';
  const supplemental = process.env.FLEET_UI_REVIEW_POPUPS;
  const mobileActions = process.env.FLEET_UI_MOBILE_ACTIONS === '1';
  fs.mkdirSync(directory, { recursive: true });
  const cases = [], findings = [];
  const selectedPaths = (process.env.FLEET_UI_PATHS || '').split('|').filter(Boolean);
  const selected = url => !selectedPaths.length || selectedPaths.includes(new URL(url, front).pathname);
  let currentCase = '';
  const finding = (detail) => findings.push({ page: currentCase, detail });
  const watch = page => {
    page.on('pageerror', error => finding('JavaScript · ' + error.message));
    page.on('response', response => {
      const url = new URL(response.url());
      if (url.origin === front && url.pathname.startsWith('/api/') && response.status() >= 500)
        finding(response.status() + ' · ' + url.pathname);
    });
  };
  watch(admin);
  watch(publicPage);
  watch(specialist);

  const open = async (page, url) => {
    await page.bringToFront();
    await page.setViewportSize({ width: 1440, height: 960 });
    await page.goto(front + url, { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle', { timeout: gallery ? 2500 : 6000 }).catch(() => {});
    await page.getByText('Đang tải màn hình...', { exact: true }).waitFor({ state: 'hidden' });
    const initial = new URL(url, front).pathname;
    const final = new URL(page.url()).pathname;
    if (!gallery) assert.equal(final, redirected[initial] || initial, 'Đường dẫn mở thực tế: ' + final);
    else if (initial !== '/login' && final === '/login') throw new Error('Trang yêu cầu đăng nhập lại.');
  };
  const capture = async (page, title, dialog) => {
    const record = { label: title, route: currentCase, shownPath: new URL(page.url()).pathname + new URL(page.url()).search, kind: dialog ? 'Popup' : 'Trang', images: [] };
    if (dialog && gallery) record.content = (await page.getByRole('dialog').last().innerText()).trim();
    cases.push(record);
    for (const width of [1440, 1366, 430, 390, 320]) {
      await page.setViewportSize({ width, height: width >= 1000 ? 960 : 850 });
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const overflow = await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - innerWidth, (document.querySelector('main')?.scrollWidth || 0) - innerWidth));
      const box = dialog && await page.getByRole('dialog').last().boundingBox();
      if (!dialog && mobileActions && width < 768) {
        for (const row of await page.locator('.mobile-search-row').filter({ visible: true }).all()) {
          const inputBox = await row.locator('input').first().boundingBox();
          const filterBox = await row.getByRole('button', { name: /Bộ lọc nâng cao|Ẩn bộ lọc/i }).first().boundingBox();
          if (!inputBox || !filterBox || filterBox.x < inputBox.x + inputBox.width - 1 ||
              Math.abs(inputBox.y + inputBox.height - filterBox.y - filterBox.height) >= 2) {
            finding('Ô tìm kiếm và bộ lọc lệch hàng ở ' + width + ' px');
          }
        }
      }
      if (overflow > 2 || box && (box.x < -2 || box.x + box.width > width + 2)) {
        const elements = await page.evaluate(() => [...document.querySelectorAll('main *')]
          .filter(element => {
            const rect = element.getBoundingClientRect();
            return rect.width && rect.height && rect.right > innerWidth + 2;
          }).slice(0, 8).map(element => element.tagName + '.' + (element.getAttribute('class') || '').replaceAll(' ', '.')));
        finding('Tràn ngang ở ' + width + ' px' + (overflow ? ' · ' + overflow + ' px' : '') + (elements.length ? ' · ' + elements.join(', ') : ''));
      }
      if (width === 1440 || width === 390) {
        const file = String(cases.length).padStart(2, '0') + '-' + width + '.png';
        await page.screenshot({ path: path.join(directory, file), animations: 'disabled' });
        record.images.push({ file, width });
        if (dialog && gallery) {
          const modal = page.getByRole('dialog').last();
          const positions = await modal.evaluate(root => {
            const nodes = [root, ...root.querySelectorAll('*')];
            const scroll = nodes.filter(el => el.clientHeight > 120 && el.scrollHeight - el.clientHeight > 12 &&
              /auto|scroll/.test(getComputedStyle(el).overflowY)).sort((a, b) => b.clientHeight - a.clientHeight)[0];
            if (!scroll) return 0;
            scroll.dataset.fleetReviewScroll = '1';
            scroll.scrollTop = 0;
            return Math.min(8, Math.ceil((scroll.scrollHeight - scroll.clientHeight) / (scroll.clientHeight * 0.85)));
          });
          for (let index = 1; index <= positions; index++) {
            const pane = modal.locator('[data-fleet-review-scroll="1"]').or(page.locator('[role="dialog"][data-fleet-review-scroll="1"]')).last();
            await pane.evaluate((el, part) => {
              el.scrollTop = Math.round((el.scrollHeight - el.clientHeight) * part);
            }, index / positions);
            const next = file.replace('.png', '-' + (index + 1) + '.png');
            await page.screenshot({ path: path.join(directory, next), animations: 'disabled' });
            record.images.push({ file: next, width, part: index + 1 });
          }
          await modal.evaluate(root => {
            const pane = root.matches('[data-fleet-review-scroll]') ? root : root.querySelector('[data-fleet-review-scroll]');
            if (pane) { pane.scrollTop = 0; delete pane.dataset.fleetReviewScroll; }
          });
        }
      }
    }
  };
  const check = async (route, action) => {
    currentCase = route;
    try { await action(); }
    catch (error) { finding(String(error.message).split('\n').filter(Boolean).slice(0, 6).join(' ')); }
  };

  for (const url of (supplemental && supplemental !== 'all' ? [] : urls().filter(selected))) await check(url, async () => {
    const page = url === '/login' ? publicPage : admin;
    await open(page, url);
    if (!gallery && (url.startsWith('/danh-muc/co-cau-don-vi') || url === '/danh-muc/quan-ly-co-gioi')) {
      const region = page.getByRole('region', { name: 'Các mục cơ cấu cơ giới' });
      assert.equal(await region.getByRole('button').count(), 6);
      assert.equal(await region.getByRole('button', { pressed: true }).count(), 1);
      assert.doesNotMatch(await page.locator('main').innerText(), /Đang hoạt động:|Cấp quản lý tổng thể|nhân sự thực tế/);
      assert.ok(await page.getByRole('button', { name: 'Xuất file', exact: true }).isVisible());
    }
    if (!gallery && url === '/bao-cao/danh-sach-lenh-dieu-xe') {
      assert.doesNotMatch(await page.locator('main').innerText(), /STT theo lần nhập đầu|Đã kết nối Điều phối và nhật ký/);
    }
    const heading = await page.locator('main h1, main h2').first().textContent({ timeout: 800 }).catch(() => '');
    const crumb = await page.locator('[aria-label="Breadcrumb"] li, [aria-label="Đường dẫn"] li').last().textContent({ timeout: 400 }).catch(() => '');
    if (mobileActions && url === '/kiem-tra-hien-truong') {
      await page.waitForFunction(() => [...document.querySelectorAll('td[data-column="actions"] .table-action-cell')]
        .some(cell => cell.querySelectorAll('.table-action-icon').length === 4));
    }
    if (mobileActions && ['/kiem-tra-hien-truong', '/giao-cong-viec', '/nhap-bao-cao-ngay/phat-sinh'].includes(url)) {
      const table = page.locator('main table').first();
      const index = await table.getByRole('columnheader', { name: 'STT', exact: true }).boundingBox();
      assert.ok(index && index.width <= 33, 'Cột STT gọn trên laptop, đo được ' + index?.width + ' px');
      if (url !== '/nhap-bao-cao-ngay/phat-sinh') {
        const user = await table.getByRole('columnheader', { name: /^User$/i }).boundingBox();
        assert.ok(user && user.width <= 60, 'Cột User gọn trên laptop, đo được ' + user?.width + ' px');
      }
      if (url === '/kiem-tra-hien-truong') {
        await table.locator('td[data-compact-column="user"] button').first().click();
        await page.getByText('Người tạo', { exact: true }).waitFor();
        await page.locator('main').click({ position: { x: 8, y: 8 } });
      }
    }
    await capture(page, gallery ? (heading?.trim() || crumb?.trim() || url) : url, false);
    if (!mobileActions) return;
    await page.setViewportSize({ width: 390, height: 850 });
    if (url === '/kiem-tra-hien-truong') {
      const actionRows = async () => page.locator('td[data-column="actions"] .table-action-cell').evaluateAll(groups => {
        const buttons = groups.map(group => [...group.querySelectorAll('.table-action-icon')]).find(items => items.length === 4);
        const centers = buttons?.map(button => {
          const { top, height } = button.getBoundingClientRect();
          return top + height / 2;
        }).sort((a, b) => a - b) || [];
        return centers.filter((center, index) => index === 0 || center - centers[index - 1] > 3).length;
      });
      const search = page.getByLabel('Tìm biên bản', { exact: true });
      const filter = page.getByRole('button', { name: 'Bộ lọc nâng cao', exact: true });
      for (const width of [320, 390, 430]) {
        await page.setViewportSize({ width, height: 850 });
        assert.equal(await actionRows(), 1, 'Bốn tác vụ trên một hàng ở ' + width + ' px');
        const inputBox = await search.boundingBox();
        const filterBox = await filter.boundingBox();
        assert.ok(inputBox && filterBox && filterBox.x >= inputBox.x + inputBox.width &&
          Math.abs(inputBox.y + inputBox.height - filterBox.y - filterBox.height) < 2,
        'Ô tìm biên bản và bộ lọc cùng hàng ở ' + width + ' px');
      }
      await filter.click();
      const collapse = page.getByRole('button', { name: 'Ẩn bộ lọc', exact: true });
      assert.equal(await collapse.getAttribute('aria-expanded'), 'true');
      await collapse.click();
      assert.equal(await filter.getAttribute('aria-expanded'), 'false');
      await page.setViewportSize({ width: 1440, height: 960 });
      assert.equal(await actionRows(), 2, 'Tác vụ trên laptop vẫn xếp 2 + 2');
    }
    if (url === '/gps/realtime' || url === '/gps/playback') {
      await page.getByRole('button', { name: 'Danh sách', exact: true }).click();
      await page.locator('.gps-phone-list').waitFor({ state: 'visible' });
      assert.equal(await page.locator('.gps-phone-map').isVisible(), false);
      await page.getByRole('button', { name: 'Bản đồ', exact: true }).click();
      await page.locator('.gps-phone-map').waitFor({ state: 'visible' });
      assert.equal(await page.locator('.gps-phone-list').isVisible(), false);
    }
    if (url === '/bao-cao/danh-sach-lenh-dieu-xe') {
      const from = await page.getByLabel('Từ ngày', { exact: true }).boundingBox();
      const to = await page.getByLabel('Đến ngày', { exact: true }).boundingBox();
      assert.ok(from && to && Math.abs(from.y - to.y) < 2, 'Hai mốc ngày nằm trên một hàng');
      await page.getByText('Tải Excel', { exact: true }).click();
      await page.getByRole('button', { name: 'Tải toàn bộ', exact: true }).waitFor({ state: 'visible' });
    }
    if (url === '/nhap-bao-cao-ngay/tao-moi') {
      const table = page.getByRole('table', { name: 'Bảng nhập báo cáo ngày' });
      await page.getByRole('button', { name: 'Bảng Excel', exact: true }).click();
      assert.equal(await table.locator('thead').evaluate(node => getComputedStyle(node).display), 'table-header-group');
      const index = await table.getByRole('columnheader', { name: 'STT', exact: true }).boundingBox();
      assert.ok(index && index.width <= 33, 'Cột STT gọn trong bảng Excel trên điện thoại, đo được ' + index?.width + ' px');
      await page.getByRole('button', { name: 'Nhập theo dòng', exact: true }).click();
      await table.locator('tbody > tr[data-mobile-active="true"]').waitFor({ state: 'visible' });
    }

  });

  const actions = supplemental === 'all' ? [...popups, ...supplementalPopups, ...remainingPopups]
    : supplemental === 'remaining' ? remainingPopups : supplemental ? supplementalPopups : popups;
  for (const [url, name, selector] of actions.filter(([url]) => selected(url))) await check(url + ' · ' + name, async () => {
    const page = url.startsWith('/ngoai-le-van-hanh') ? specialist : admin;
    await open(page, url);
    const action = (selector ? page.locator(selector) : page.getByRole('button', { name, exact: true })).filter({ visible: true }).first();
    await action.click({ timeout: gallery && supplemental !== 'remaining' ? 2800 : 10000 });
    const popup = page.getByRole('dialog').last();
    await popup.waitFor({ timeout: gallery ? 3000 : 5000 });
    await capture(page, await popup.getByRole('heading').first().innerText(), true);
  });

  return writeFleetUiResult(directory, cases, findings);
}

function writeFleetUiResult(directory, cases, findings, { title = 'Các màn hình và popup Fleet', description = 'Ảnh mở trong Chrome trên dữ liệu kiểm thử Fleet.', sections = [] } = {}) {
  fs.mkdirSync(directory, { recursive: true });
  const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
  const shots = cases.map((record, index) => ({
    ...record, ref: String(index + 1).padStart(3, '0'), kind: record.kind || (record.route === record.label ? 'Trang' : 'Popup'),
  }));
  const content = shots.map(record => {
    const search = [record.ref, record.label, record.route, record.shownPath, record.kind].join(' ').toLocaleLowerCase('vi');
    const images = record.images.map(image => {
      const label = (image.width < 600 ? 'Điện thoại' : 'Laptop') + ' · ' + image.width + ' px' + (image.part ? ' · Phần ' + image.part : '');
      return '<a href="' + escape(image.file) + '"><img loading="lazy" src="' + escape(image.file) + '" alt="' + escape(record.label) +
        '"><span>' + label + '</span></a>';
    }).join('');
    return '<section id="man-' + record.ref + '" data-search="' + escape(search) + '" data-kind="' + escape(record.kind) + '"><h2><a href="#man-' +
      record.ref + '">#' + record.ref + '</a> ' + escape(record.label) + '</h2><p>' + escape(record.kind) + ' · ' +
      escape(record.route) + (record.shownPath && record.kind === 'Trang' && record.shownPath !== record.route ? ' · Mở tại ' + escape(record.shownPath) : '') +
      '</p><div class="pictures">' + images + '</div>' +
      (record.content ? '<details><summary>Nội dung popup</summary><pre>' + escape(record.content) + '</pre></details>' : '') + '</section>';
  }).join('');
  const issues = findings.length ? '<details><summary>Đường dẫn và popup cần xem lại (' + findings.length + ')</summary><ul>' +
    findings.map(row => {
      const detail = row.detail.includes('locator.click: Timeout') ? 'Nút không hiện hoặc không mở được trong phiên chụp.' :
        row.detail.replace(/\x1b\[[0-9;]*m/g, '');
      return '<li>' + escape(row.page + ' · ' + detail) + '</li>';
    }).join('') + '</ul></details>' : '';
  const sectionLinks = sections.length ? '<p>' + sections.map(section => '<a href="' + escape(section.href) + '">' + escape(section.label) + '</a>').join(' · ') + '</p>' : '';
  const summary = { directory, pages: shots.filter(row => row.kind !== 'Popup').length, popups: shots.filter(row => row.kind === 'Popup').length,
    images: shots.reduce((sum, row) => sum + row.images.length, 0), findings };
  fs.writeFileSync(path.join(directory, 'result.json'), JSON.stringify({ ...summary, cases: shots }, null, 2));
  fs.writeFileSync(path.join(directory, 'index.html'), `<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escape(title)}</title><style>
body{margin:0;background:#eff4f0;color:#173129;font:16px/1.55 system-ui,sans-serif}main{max-width:1100px;margin:auto;padding:16px}
header,section,details{border:1px solid #d5e3da;border-radius:12px;background:white;padding:14px;margin-bottom:14px}
.controls{display:flex;flex-wrap:wrap;gap:8px}input,select{font:inherit;border:1px solid #88a99a;border-radius:8px;padding:8px;background:white}input{flex:1;min-width:12rem}
h1,h2,p{margin:0 0 8px}h2{font-size:18px;overflow-wrap:anywhere}a{color:#07583e}section p{color:#53665e;font-size:.88rem;overflow-wrap:anywhere}
.pictures{display:flex;flex-wrap:wrap;gap:14px;align-items:flex-start}.pictures a{display:block;max-width:400px;min-width:140px;flex:1;text-decoration:none}
img{display:block;width:100%;height:220px;object-fit:contain;background:#f5f7f6;border:1px solid #d6e3dc;border-radius:8px}
pre{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit}details{margin-top:12px}summary{cursor:pointer;font-weight:600}
@media(max-width:600px){.pictures a{min-width:120px}img{height:170px}}
</style><main><header><h1>${escape(title)}</h1><p>${escape(description)}</p><p>${summary.pages} trang và chế độ · ${summary.popups} popup · ${summary.images} ảnh</p>
${sectionLinks}<div class="controls"><input id="search" type="search" aria-label="Tìm màn hình" placeholder="Tìm theo số ảnh, tên màn hình hoặc đường dẫn"><select id="kind" aria-label="Loại màn hình"><option value="">Tất cả</option><option>Trang</option><option>Popup</option></select></div></header>${issues}${content}</main>
<script>const query=document.querySelector('#search'),kind=document.querySelector('#kind');function filter(){for(const item of document.querySelectorAll('[data-search]'))item.hidden=!item.dataset.search.includes(query.value.trim().toLocaleLowerCase('vi'))||(kind.value&&kind.value!==item.dataset.kind)}query.addEventListener('input',filter);kind.addEventListener('change',filter)</script></html>`);
  return summary;
}
if (require.main === module) {
  const webOnly = process.argv.includes('--web-only');
  const root = path.resolve(process.argv[2] || path.join(__dirname, '../../outputs/fleet-xem-giao-dien'));
  const folders = [
    { name: 'tai-xe-va-nhat-ky', label: 'App tài xế và luồng kế hoạch, giao việc, nhật ký' },
    { name: 'fleet-ui', label: 'Các phân hệ quản lý Fleet' },
    { name: 'popup-quan-tri/fleet-ui', label: 'Popup bổ sung theo quyền quản trị' },
    { name: 'popup-bo-sung/fleet-ui', label: 'Popup nhân viên, nhu cầu xe và đăng kiểm' },
    ...(webOnly ? [
      { name: 'kiem-tra-lai/fleet-ui', label: 'Màn hình kiểm tra lại sau khi sửa' },
      { name: 'thanh-loc/fleet-ui', label: 'Thanh tìm kiếm và tác vụ trên điện thoại' },
    ] : []),
  ];
  const batches = folders.flatMap(folder => {
    const manifest = path.join(root, folder.name, 'result.json');
    return fs.existsSync(manifest) ? [{ folder, result: JSON.parse(fs.readFileSync(manifest, 'utf8')) }] : [];
  });
  assert.ok(batches.length, 'Chưa có ảnh xem giao diện.');
  const casesByRoute = new Map();
  const webCases = [];
  for (const { folder, result } of batches) for (const record of result.cases) {
    if (webOnly && /^\/(?:nhat-ky-tai-xe\.html|mobile\/driver)(?:[/?]|$)/.test(record.route)) continue;
    const entry = { ...record, images: record.images.map(image => ({ ...image, file: folder.name + '/' + image.file })) };
    if (webOnly && folder.name === 'tai-xe-va-nhat-ky') webCases.push(entry);
    else if (webOnly) casesByRoute.set(record.kind + '|' + record.route, entry);
    else webCases.push(entry);
  }
  const cases = [...casesByRoute.values(), ...webCases];
  for (const record of cases) for (const image of record.images) {
    assert.ok(fs.existsSync(path.join(root, image.file)), 'Thiếu ảnh ' + image.file);
  }
  const capturedRoutes = new Set(cases.map(record => record.route));
  const capturedFiles = new Set(cases.flatMap(record => record.images.map(image => path.basename(image.file))));
  const recovered = {
    '/ke-hoach-xi-nghiep · Tạo kế hoạch / Tải file': 'ke-hoach-tao-moi.png',
    '/giao-cong-viec · Thêm công việc trong ngày': 'giao-viec-trong-ngay.png',
    '/giao-cong-viec/dot-cong-viec · Chi tiết lũy kế': 'ke-hoach-chi-tiet-luy-ke.png',
    '/phan-quyen/nhom-quyen · Chỉnh sửa': 'phan-quyen-sua-nhom-quyen.png',
    '/danh-muc/cong-viec · Thêm danh mục': 'danh-muc-them-cong-viec.png',
    '/danh-muc/cong-viec · Xem chi tiết': 'danh-muc-cong-viec-ban-dich.png',
  };
  const renamed = {
    '/ngoai-le-van-hanh · Cấu hình ngưỡng': '/ngoai-le-van-hanh?tab=fuel · Cấu hình ngưỡng',
    '/danh-muc/nhan-vien · Thêm nhân viên': '/danh-muc/nhan-vien · Thêm mới nhân viên',
    '/doi-xe/nhu-cau-bo-sung · Xem chi tiết': '/doi-xe/nhu-cau-bo-sung · Xem / Xử lý',
    '/xuong-btsc/yeu-cau · Xem chi tiết': '/xuong-btsc/yeu-cau?view=table · Chi tiết phiếu',
    '/danh-muc/nhan-vien · Xem chi tiết': '/danh-muc/nhan-vien · Xem hồ sơ',
    '/danh-muc/nhan-vien · Chỉnh sửa': '/danh-muc/nhan-vien · Sửa thông tin',
    '/xuong-btsc/dang-kiem · Xem chi tiết': '/xuong-btsc/dang-kiem?view=table · Xem hồ sơ',
    '/xuong-btsc/dang-kiem · Xem hồ sơ': '/xuong-btsc/dang-kiem?view=table · Xem hồ sơ',
    '/phan-quyen/nguoi-dung · Xem chi tiết': '/phan-quyen/nguoi-dung · Xem tài khoản',
    '/phan-quyen/nguoi-dung · Chỉnh sửa': '/phan-quyen/nguoi-dung · Cập nhật nhóm quyền và phạm vi đơn vị',
  };
  const rechecked = batches.find(({ folder }) => folder.name === 'kiem-tra-lai/fleet-ui');
  const recheckedRoutes = new Set(rechecked?.result.cases.map(record => record.route));
  const issues = batches.flatMap(batch => batch.result.findings.filter(row =>
    batch === rechecked || !recheckedRoutes.has(row.page)
  )).filter(row =>
    !row.detail.includes('Timeout') || (!capturedRoutes.has(row.page) &&
      !capturedRoutes.has(renamed[row.page]) && !capturedFiles.has(recovered[row.page]))
  );
  const findings = [...new Map(issues.map(row => [
    row.page + '|' + (row.detail.includes('Timeout') ? 'timeout' : row.detail), row,
  ])).values()];
  const sections = webOnly ? [{ label: 'Xem ảnh trước khi thiết kế lại', href: '../fleet-xem-giao-dien/index.html' }]
    : batches.map(({ folder }) => ({ label: folder.label, href: folder.name + '/index.html' }));
  const summary = writeFleetUiResult(root, cases, findings, {
    title: webOnly ? 'Giao diện web Fleet trên điện thoại và laptop' : 'Toàn cảnh giao diện Fleet',
    description: 'Bấm ảnh để mở kích thước gốc. Dùng số # của màn hình khi gửi góp ý.', sections,
  });
  console.log(JSON.stringify({ pages: summary.pages, popups: summary.popups, images: summary.images, findings: summary.findings.length }));
}
module.exports = { checkFleetUi, writeFleetUiResult };
