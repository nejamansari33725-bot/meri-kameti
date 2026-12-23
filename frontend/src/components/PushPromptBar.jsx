import { useState, useEffect } from 'react'
import toast from 'react-hot-toast'
import { useAuth } from '../context/AuthContext'
import { isPushSupported, getCurrentPushStatus, subscribeToPush } from '../utils/pushNotifications'

const DISMISS_KEY = 'apnaclub_push_prompt_dismissed_at'
const COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000

export default function PushPromptBar() {
  const { user } = useAuth()
  const [visible, setVisible] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!user || !isPushSupported()) {
      setVisible(false)
      return
    }
    try {
      const saved = Number(localStorage.getItem(DISMISS_KEY) || 0)
      if (saved > 0 && Date.now() - saved < COOLDOWN_MS) {
        setVisible(false)
        return
      }
    } catch {}

    let active = true
    getCurrentPushStatus()
      .then((st) => {
        if (!active) return
        const shouldShow = Boolean(st.supported && st.serverEnabled && !st.subscribed && st.permission === 'default')
        setVisible(shouldShow)
      })
      .catch(() => {})

    return () => { active = false }
  }, [user])

  if (!user || !visible) return null

  const handleDismiss = () => {
    setVisible(false)
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()))
    } catch {}
  }

  const handleEnable = async () => {
    setBusy(true)
    try {
      const res = await subscribeToPush()
      toast.success(res?.message || 'फ़ोन नोटिफिकेशन चालू हो गया! 🔔')
      setVisible(false)
    } catch (err) {
      toast.error(err?.message || 'नोटिफिकेशन चालू नहीं हो पाया।')
      const st = await getCurrentPushStatus().catch(() => null)
      if (st && st.permission !== 'default') setVisible(false)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="max-w-7xl mx-auto px-3 sm:px-6 pt-2">
      <div className="bg-emerald-900 text-white rounded-2xl px-3.5 py-2.5 shadow-md border border-emerald-700/70 flex items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-lg shrink-0">🔔</span>
          <p className="text-xs font-semibold leading-snug text-emerald-50">
            पेमेंट, लेट फाइन और विनर अलर्ट सीधे फ़ोन की होम स्क्रीन पर पाएँ
          </p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={busy}
            onClick={handleEnable}
            className="bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-black px-3 py-1.5 rounded-xl shadow-sm transition-colors disabled:opacity-50"
          >
            {busy ? '...' : 'चालू करें'}
          </button>
          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Dismiss notification prompt"
            className="text-emerald-200 hover:text-white text-sm px-1.5 py-1 rounded-lg"
          >
            ✕
          </button>
        </div>
      </div>
    </div>
  )
}
