// Permission is requested only from a user gesture. Never cache a subscription in localStorage.
export async function phoneDevice() {
  if (!('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window)) return null
  const reg = await navigator.serviceWorker.getRegistration()
  return reg?.pushManager.getSubscription()
}
export async function stopPhone(post) {
  const sub = await phoneDevice()
  if (!sub) return
  try {
    await post({ mode: 'off', subscription: sub.toJSON() })
  } finally {
    await sub.unsubscribe()
    const reg = await navigator.serviceWorker.getRegistration()
    for (const n of (await reg?.getNotifications?.()) || []) n.close()
  }
}
export async function enablePhone(key, post, worker, minute) {
  if (
    !window.isSecureContext ||
    !('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window)
  )
    throw Error(
      'Cần HTTPS và trình duyệt hỗ trợ thông báo. Trên iPhone hãy thêm ứng dụng vào Màn hình chính rồi mở từ biểu tượng.',
    )
  if ((await Notification.requestPermission()) !== 'granted')
    throw Error('Hãy cho phép thông báo trong cài đặt của điện thoại.')
  const { publicKey } = await key()
  if (!publicKey) throw Error('Máy chủ chưa cấu hình gửi thông báo.')
  await navigator.serviceWorker.register(worker)
  const reg = await navigator.serviceWorker.ready
  const bytes = Uint8Array.from(atob(publicKey.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
  let sub = await reg.pushManager.getSubscription()
  if (sub && String(new Uint8Array(sub.options.applicationServerKey || [])) !== String(bytes)) {
    await sub.unsubscribe()
    sub = null
  }
  const wasRegistered = !!sub
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes })
  try {
    return await post({ mode: 'on', minute, subscription: sub.toJSON() })
  } catch (error) {
    if (!wasRegistered) await sub.unsubscribe()
    throw error
  }
}
export async function checkPhone(post) {
  const sub = await phoneDevice()
  if (!sub) return { enabled: false, minute: 360 }
  const settings = await post({ mode: 'status', subscription: sub.toJSON() })
  if (!settings.enabled) await sub.unsubscribe()
  return settings
}
