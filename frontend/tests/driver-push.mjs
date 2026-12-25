// Isolated driver app, mock API and mock PushManager, no notification sent.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { createServer } from 'vite'
const { chromium } = createRequire(import.meta.url)('playwright-core')
const app = await createServer({
  configFile: false,
  server: { host: '127.0.0.1', port: 0 },
  optimizeDeps: { noDiscovery: true },
})
await app.listen()
const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  })
  page.setDefaultTimeout(10000)
  const errors = [],
    calls = []
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e.message)
  })
  const user = { role: 'DRIVER', fullName: 'Tài xế', username: 'demo' }
  await page.addInitScript((user) => {
    sessionStorage.setItem('thaco_auth_user', JSON.stringify(user))
    sessionStorage.setItem('thaco_agri_jwt_token', 'test')
    Notification.requestPermission = async () => 'granted'
    let sub
    PushManager.prototype.getSubscription = async () => sub
    PushManager.prototype.subscribe = async (options) =>
      (sub = {
        options,
        toJSON: () => ({ endpoint: 'test' }),
        unsubscribe: async () => {
          sub = null
        },
      })
  }, user)
  await page.route('**/api/**', async (r) => {
    const req = r.request(),
      path = new URL(req.url()).pathname
    let data = []
    if (path.endsWith('profile')) data = user
    if (path.endsWith('/push')) {
      if (req.method() === 'GET') data = { publicKey: Buffer.alloc(65, 4).toString('base64url') }
      else {
        const { mode, minute } = req.postDataJSON()
        calls.push([mode, minute])
        data = { enabled: mode === 'on', minute }
      }
    }
    await r.fulfill({ json: { data } })
  })
  await page.goto(app.resolvedUrls.local[0] + 'nhat-ky-tai-xe.html')
  await page.click('#personal')
  await page.fill('#push-hour', '05:40')
  await page.click('#push-on')
  await page.waitForSelector('#push-off')
  assert.deepEqual(calls, [['on', 340]])
  await page.click('#push-test')
  await page.waitForFunction(() => document.querySelector('#push-result').textContent.includes('15'))
  assert.deepEqual(calls.at(-1), ['test', undefined])
  const worker = page
    .context()
    .serviceWorkers()
    .find((w) => w.url().endsWith('driver-sw.js'))
  await worker.evaluate(() =>
    self.dispatchEvent(
      Object.assign(new Event('notificationclick'), { notification: { close() {} }, waitUntil: () => {} }),
    ),
  )
  await page.waitForSelector('#today[aria-current=page]')
  await page.click('#personal')
  await page.click('#logout')
  await page.waitForSelector('#login')
  assert.deepEqual(calls.at(-1), ['off', undefined])
  assert.deepEqual(errors, [])
  console.log('PASS tài xế bật nhắc lúc 05:40, chạm mở Hôm nay và hủy khi đăng xuất')
} finally {
  await browser.close()
  await app.close()
}
