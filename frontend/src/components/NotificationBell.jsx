import { useState, useEffect, useRef } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import api from '../api/axios'

const TYPE_ICONS = {
  payment_approved: '✅',
  payment_approved_broadcast: '✅',
  payment_rejected: '❌',
  payment_pending: '💰',
  member_registration: '👤',
  payout_request: '🙋‍♂️',
  winner_announced: '🏆',
  late_fine: '⚡',
  late_fine_notice: '⚠️',
  account_approved: '🎉',
  ledger_update: 'ℹ️',
  expense: '💸',
  payment_reminder: '⏰',
  admin_broadcast: '📢',
  info: '🔔'
}

function getTargetRoute(type, isAdmin) {
  if (type === 'expense') return '/expenses'
  if (type === 'payment_reminder') return '/pay'
  if (isAdmin) {
    if (type === 'payment_pending') return '/admin/approvals'
    if (type === 'payout_request' || type === 'winner_announced') return '/admin/committee'
    if (type === 'member_registration') return '/admin'
    return '/admin'
  }
  if (type === 'late_fine') return '/pay'
  if (type === 'payment_approved_broadcast' || type === 'late_fine_notice') return '/ledger'
  if (type === 'payment_approved' || type === 'payment_rejected') return '/history'
  return '/dashboard'
}

function formatNotifTime(dateStr) {
  if (!dateStr) return ''
  try {
    const d = new Date(dateStr.includes('T') ? dateStr : `${dateStr.replace(' ', 'T')}Z`)
    if (isNaN(d.getTime())) return ''
    return d.toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit'
    })
  } catch {
    return ''
  }
}

export default function NotificationBell({ isAdmin }) {
  const [open, setOpen] = useState(false)
  const [notifications, setNotifications] = useState([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [loading, setLoading] = useState(false)
  const containerRef = useRef(null)
  const navigate = useNavigate()
  const location = useLocation()

  const fetchNotifications = async () => {
    try {
      const res = await api.get('/notifications')
      setNotifications(res.data?.data || [])
      setUnreadCount(res.data?.unreadCount || 0)
    } catch {
      // ignore transient errors
    }
  }

  useEffect(() => {
    fetchNotifications()
  }, [location.pathname])

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    document.addEventListener('touchstart', handleClickOutside)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('touchstart', handleClickOutside)
    }
  }, [])

  const handleToggle = () => {
    const next = !open
    setOpen(next)
    if (next) fetchNotifications()
  }

  const handleItemClick = async (n) => {
    if (!n.is_read) {
      setNotifications(prev => prev.map(item => (item.id === n.id ? { ...item, is_read: 1 } : item)))
      setUnreadCount(prev => Math.max(0, prev - 1))
      api.put(`/notifications/${n.id}/read`).catch(() => {})
    }
    setOpen(false)
    navigate(getTargetRoute(n.type, isAdmin))
  }

  const handleMarkAllRead = async () => {
    if (unreadCount === 0) return
    setLoading(true)
    try {
      await api.put('/notifications/read-all')
      setNotifications(prev => prev.map(item => ({ ...item, is_read: 1 })))
      setUnreadCount(0)
    } catch {
      // ignore
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        onClick={handleToggle}
        className="relative bg-slate-800/90 hover:bg-slate-700 text-slate-100 p-2 rounded-xl border border-slate-700/70 hover:border-emerald-500/60 transition-all flex items-center justify-center shadow-sm"
        title="सूचनाएं / Notifications"
        aria-label="Notifications"
      >
        <span className="text-base leading-none">🔔</span>
        {unreadCount > 0 && (
          <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 bg-rose-500 text-white text-[10px] font-black rounded-full flex items-center justify-center shadow animate-pulse">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="fixed sm:absolute left-3 right-3 sm:left-auto sm:right-0 top-16 sm:top-auto sm:mt-2 sm:w-96 rounded-2xl bg-white text-slate-900 shadow-2xl border border-slate-200 z-50 overflow-hidden">
          <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 font-black text-xs text-slate-800 uppercase tracking-wide">
              <span>🔔</span>
              <span>सूचनाएं (Notifications)</span>
              {unreadCount > 0 && (
                <span className="bg-rose-100 text-rose-700 px-2 py-0.5 rounded-full text-[10px] font-black">
                  {unreadCount} नई
                </span>
              )}
            </div>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAllRead}
                disabled={loading}
                className="text-[11px] font-bold text-emerald-700 hover:text-emerald-900 hover:underline disabled:opacity-50"
              >
                ✓ सब पढ़ा मानें
              </button>
            )}
          </div>

          <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
            {notifications.length === 0 ? (
              <div className="py-10 px-4 text-center text-slate-400">
                <div className="text-3xl mb-1.5">🔕</div>
                <p className="text-xs font-semibold text-slate-500">अभी कोई नई सूचना नहीं है</p>
              </div>
            ) : (
              notifications.map(n => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => handleItemClick(n)}
                  className={`w-full text-left px-4 py-3 flex items-start justify-between gap-2.5 transition-colors hover:bg-emerald-50/50 ${
                    !n.is_read ? 'bg-emerald-50/30' : 'bg-white'
                  }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <span className="text-base shrink-0 mt-0.5">{TYPE_ICONS[n.type] || '🔔'}</span>
                    <div className="min-w-0">
                      <p className={`text-xs leading-snug ${!n.is_read ? 'font-black text-slate-900' : 'font-semibold text-slate-700'}`}>
                        {n.title}
                      </p>
                      <p className="text-[11px] text-slate-600 mt-0.5 leading-snug break-words">
                        {n.message}
                      </p>
                      <span className="text-[10px] text-slate-400 mt-1 block">
                        {formatNotifTime(n.created_at)}
                      </span>
                    </div>
                  </div>
                  {!n.is_read ? (
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-600 shrink-0 mt-1.5" />
                  ) : (
                    <span className="text-[11px] text-slate-300 shrink-0 mt-1">✓</span>
                  )}
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  )
}
