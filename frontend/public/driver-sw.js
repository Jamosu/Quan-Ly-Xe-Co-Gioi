self.addEventListener('push', (event) => {
  if (!event.data) return
  const { title, body, tag, day } = event.data.json()
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      tag,
      icon: '/favicon.png',
      data: { day },
    }),
  )
})
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = new URL('/nhat-ky-tai-xe.html', location.origin)

  event.waitUntil((async()=>{
    const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true})
    const existing=windows.find(w=>new URL(w.url).pathname===url.pathname)
    if(!existing)return self.clients.openWindow(url.href)
    existing.postMessage({type:'show-driver-today'})
    return existing.focus()
  })())
})
