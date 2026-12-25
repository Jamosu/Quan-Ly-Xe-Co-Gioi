import * as webpush from 'web-push'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

export type PhoneNotice = {
  title: string
  body: string
  tag: string
  ttl: number
  shop?: string
  ticket?: string
  day?: string
}
export const digest = (text: string) => createHash('sha256').update(text).digest('hex')
export function parseDevice(raw: any) {
  const { endpoint, keys } = raw || {}
  let url: URL
  try {
    url = new URL(endpoint)
  } catch {
    return
  }
  if (
    typeof endpoint !== 'string' ||
    endpoint.length > 2048 ||
    url.protocol !== 'https:' ||
    url.port ||
    url.username ||
    url.password ||
    !/^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|(?:[a-z0-9-]+\.)*push\.apple\.com|(?:[a-z0-9-]+\.)+notify\.windows\.com)$/.test(
      url.hostname,
    )
  )
    return
  const valid = (key: unknown, size: number) =>
    typeof key === 'string' &&
    /^[a-zA-Z0-9_-]{20,100}$/.test(key) &&
    Buffer.from(key, 'base64url').length === size
  if (!valid(keys?.p256dh, 65) || !valid(keys?.auth, 16)) return
  return { endpoint, keys: { auth: keys.auth, p256dh: keys.p256dh } } as webpush.PushSubscription
}
function configuration() {
  const { VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey, VAPID_SUBJECT: subject } = process.env
  if (publicKey && privateKey && subject) return { publicKey, privateKey, subject }
  const configured = process.env.VAPID_KEY_DIR
  if (
    publicKey ||
    privateKey ||
    (!configured && (process.env.NODE_ENV === 'production' || subject)) ||
    (configured && !subject)
  )
    return
  const dir = configured || join(homedir(), '.thaco-agri')
  const file = join(dir, 'fleet-vapid.json')
  try {
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    try {
      writeFileSync(file, JSON.stringify(webpush.generateVAPIDKeys()), { flag: 'wx', mode: 0o600 })
    } catch (err: any) {
      if (err.code !== 'EEXIST') throw err
    }
    return {
      ...JSON.parse(readFileSync(file, 'utf8')),
      subject: subject || 'https://cogioi.thacoagri.com.vn',
    }
  } catch {
    return
  }
}
let config: { publicKey: string; privateKey: string; subject: string } | undefined
export function publicKey() {
  config ??= configuration()
  return config?.publicKey
}
export function pushEnabled() {
  return !!(
    config ||
    (process.env.VAPID_KEY_DIR && publicKey()) ||
    process.env.VAPID_PUBLIC_KEY ||
    (process.env.NODE_ENV !== 'production' && existsSync(join(homedir(), '.thaco-agri', 'fleet-vapid.json')))
  )
}
export async function sendPhone(raw: unknown, notice: PhoneNotice) {
  const device = parseDevice(raw)
  if (!device) return 'expired'
  if (!publicKey()) return 'retry'
  try {
    await webpush.sendNotification(device, JSON.stringify(notice), {
      TTL: notice.ttl,
      urgency: 'high',
      timeout: 10000,
      vapidDetails: config,
    })
    return 'sent'
  } catch (e: any) {
    return [404, 410].includes(e.statusCode) ? 'expired' : 'retry'
  }
}

const testing = new Set<string>()
export function queueDeviceTest(subscription: unknown, stillEnabled: () => Promise<boolean>) {
  const device = parseDevice(subscription)
  if (!device || !publicKey()) return false
  const id = digest(device.endpoint)
  if (testing.has(id)) return false
  testing.add(id)
  setTimeout(() => testing.delete(id), 60000).unref()
  setTimeout(async () => {
    try {
      if (!(await stillEnabled())) return
      const result = await sendPhone(device, {
        title: 'Kiểm tra nhắc việc · Cơ giới',
        body: 'Thiết bị đã nhận được thông báo thử.',
        tag: 'device-test',
        ttl: 60,
      })
      if (result !== 'sent') console.warn('Chưa gửi được thông báo thử', result)
    } catch {
      console.warn('Chưa xác minh được thiết bị gửi thử')
    }
  }, 15000).unref()
  return true
}
