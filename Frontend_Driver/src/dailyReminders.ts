import * as Notifications from 'expo-notifications'
import * as SecureStore from 'expo-secure-store'
import { Platform } from 'react-native'
import { dailyPlan, type Orders } from './dailyReminderPlan'
import { loadSession } from './session'

const KEY = 'driver_daily_reminder',
  CHANNEL = 'daily-work'
type Setting = { driver: number; minute: number; last?: string; scheduled?: number[] }
let running = Promise.resolve()
function serialize(job: () => Promise<void>) {
  const result = running.then(job)
  running = result.catch(() => {})
  return result
}
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
})
async function read(): Promise<Setting | null> {
  const saved = await SecureStore.getItemAsync(KEY)
  return saved ? JSON.parse(saved) : null
}
export async function reminderMinute(driver: number) {
  const pref = await read()
  return pref?.driver === driver && (await Notifications.getPermissionsAsync()).granted ? pref.minute : null
}
async function clear() {
  for (const req of await Notifications.getAllScheduledNotificationsAsync())
    if (req.content.data?.kind === CHANNEL)
      await Notifications.cancelScheduledNotificationAsync(req.identifier)
}
export function disableReminders() {
  return serialize(async () => {
    await SecureStore.deleteItemAsync(KEY)
    await clear()
    for (const n of await Notifications.getPresentedNotificationsAsync())
      if (n.request.content.data?.kind === CHANNEL)
        await Notifications.dismissNotificationAsync(n.request.identifier)
  })
}
export async function allowReminders() {
  if (Platform.OS === 'android')
    await Notifications.setNotificationChannelAsync(CHANNEL, {
      name: 'Công việc hôm nay',
      importance: Notifications.AndroidImportance.HIGH,
    })
  if (!(await Notifications.requestPermissionsAsync()).granted)
    throw Error('Hãy cho phép thông báo trong cài đặt điện thoại.')
}
export function refreshReminders(payload: Orders, setting?: Setting) {
  return serialize(async () => {
    const old = await read()
    const pref = setting || old
    if (!pref) return
    const session = await loadSession()
    if (!session || session.user.id !== pref.driver || !Array.isArray(payload.activeOrderKeys)) return
    if (!(await Notifications.getPermissionsAsync()).granted) return
    if (setting) pref.last = old?.driver === pref.driver ? old.last : undefined
    const now = Date.now()
    if (
      old?.driver === pref.driver &&
      old.scheduled?.some(
        (at) =>
          at <= now && Math.floor((at + 25200000) / 86400000) === Math.floor((now + 25200000) / 86400000),
      )
    )
      pref.last = new Date(now + 25200000).toISOString().slice(0, 10)
    pref.scheduled = []
    const plan = dailyPlan(payload, pref.driver, pref.minute, now)
    await clear()
    for (const item of plan) {
      if (item.day === pref.last || item.at >= Date.parse(session.refreshExpiresAt)) continue
      const immediate = item.at <= now
      await Notifications.scheduleNotificationAsync({
        identifier: CHANNEL + '-' + item.day,
        content: {
          title: 'Công việc hôm nay',
          body: item.body,
          data: { kind: CHANNEL, driver: pref.driver },
        },
        trigger: immediate
          ? { channelId: CHANNEL }
          : {
              type: Notifications.SchedulableTriggerInputTypes.DATE,
              date: new Date(item.at),
              channelId: CHANNEL,
            },
      })
      if (immediate) pref.last = item.day
      else pref.scheduled.push(item.at)
    }
    await SecureStore.setItemAsync(KEY, JSON.stringify(pref))
  })
}
