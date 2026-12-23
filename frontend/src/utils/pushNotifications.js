import api from '../api/axios'

export function isPushSupported() {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  )
}

export function getNotificationPermission() {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported'
  return window.Notification.permission
}

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const rawData = window.atob(base64)
  const outputArray = new Uint8Array(rawData.length)
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i)
  }
  return outputArray
}

async function getSwRegistration() {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return null
  }
  let reg = await navigator.serviceWorker.getRegistration().catch(() => null)
  if (!reg) {
    try {
      reg = await navigator.serviceWorker.register('/sw.js')
    } catch {
      return null
    }
  }
  const readyOrTimeout = await Promise.race([
    navigator.serviceWorker.ready.catch(() => reg),
    new Promise((resolve) => setTimeout(() => resolve(reg), 4000))
  ])
  return readyOrTimeout || reg
}

export async function syncAppBadge(unreadCount) {
  try {
    if (typeof navigator === 'undefined') return
    if (unreadCount > 0 && typeof navigator.setAppBadge === 'function') {
      await navigator.setAppBadge(unreadCount)
    } else if (unreadCount <= 0 && typeof navigator.clearAppBadge === 'function') {
      await navigator.clearAppBadge()
    }
  } catch {
    // Ignore on unsupported devices/browsers
  }
}

export async function getCurrentPushStatus() {
  if (!isPushSupported()) {
    return { supported: false, permission: 'unsupported', subscribed: false, serverEnabled: false }
  }
  const permission = getNotificationPermission()
  let subscribed = false
  let serverEnabled = false
  try {
    const [cfgRes, reg] = await Promise.all([
      api.get('/notifications/push-config'),
      getSwRegistration()
    ])
    serverEnabled = Boolean(cfgRes.data?.enabled)
    const deviceCount = Number(cfgRes.data?.deviceCount || 0)
    const sub = reg?.pushManager ? await reg.pushManager.getSubscription().catch(() => null) : null
    subscribed = Boolean(sub && deviceCount > 0)
  } catch {
    // ignore transient lookup failure
  }
  return { supported: true, permission, subscribed, serverEnabled }
}

export async function subscribeToPush() {
  if (!isPushSupported()) {
    throw new Error('यह ब्राउज़र फ़ोन नोटिफिकेशन सपोर्ट नहीं करता। Chrome या Safari (Home Screen App) उपयोग करें।')
  }

  const cfgRes = await api.get('/notifications/push-config')
  const publicKey = cfgRes.data?.publicKey
  if (!cfgRes.data?.enabled || !publicKey) {
    throw new Error('सर्वर पर Push Notification कुंजी अभी सेट नहीं है।')
  }

  let permission = window.Notification.permission
  if (permission === 'default') {
    permission = await window.Notification.requestPermission()
  }
  if (permission !== 'granted') {
    throw new Error('नोटिफिकेशन चालू करने के लिए कृपया "Allow" दबाएँ (या ब्राउज़र सेटिंग से Allow करें)।')
  }

  const reg = await getSwRegistration()
  if (!reg || !reg.pushManager) {
    throw new Error('Service Worker अभी तैयार नहीं हुआ। कृपया पेज रीफ़्रेश करके दोबारा कोशिश करें।')
  }

  let subscription = await reg.pushManager.getSubscription()
  if (!subscription) {
    subscription = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey)
    })
  }

  const res = await api.post('/notifications/push-subscribe', {
    subscription: subscription.toJSON()
  })
  return res.data
}

export async function unsubscribeFromPush() {
  if (!isPushSupported()) return
  const reg = await getSwRegistration()
  const sub = reg?.pushManager ? await reg.pushManager.getSubscription().catch(() => null) : null
  const endpoint = sub ? sub.endpoint : ''
  if (sub) {
    await sub.unsubscribe().catch(() => {})
  }
  const res = await api.post('/notifications/push-unsubscribe', { endpoint })
  return res.data
}

export async function sendTestPush() {
  const res = await api.post('/notifications/push-test')
  return res.data
}
