import { useState, useEffect } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import api from '../api/axios'

export default function MobileBottomNav() {
  const { user, hasPermission, hasAnyHelperPermission } = useAuth()
  const location = useLocation()
  const [pendingCount, setPendingCount] = useState(0)

  const isAdmin = user?.role === 'admin'
  const canApprovePayments = hasPermission('can_approve_payments')

  useEffect(() => {
    if (!user || (!isAdmin && !canApprovePayments)) {
      setPendingCount(0)
      return
    }
    let active = true
    api.get('/payments/pending')
      .then((res) => {
        if (active) setPendingCount(res.data?.data?.length || 0)
      })
      .catch(() => {})
    return () => { active = false }
  }, [user, isAdmin, canApprovePayments, location.pathname])

  if (!user) return null

  const tabs = isAdmin
    ? [
        { to: '/admin', icon: '🏠', label: 'होम' },
        { to: '/admin/approvals', icon: '✅', label: 'अप्रूवल्स', badge: pendingCount > 0 ? pendingCount : null },
        { to: '/admin/members', icon: '👥', label: 'मेम्बर्स' },
        { to: '/admin/committee', icon: '🎡', label: 'ड्रॉ' },
        { to: '/admin/ledger', icon: '📖', label: 'खाता' },
      ]
    : hasAnyHelperPermission
      ? [
          { to: '/dashboard', icon: '🏠', label: 'होम' },
          { to: '/co-admin', icon: '🛡️', label: 'को-एडमिन' },
          canApprovePayments
            ? { to: '/admin/approvals', icon: '✅', label: 'अप्रूवल्स', badge: pendingCount > 0 ? pendingCount : null }
            : { to: '/pay', icon: '💳', label: 'पे करें' },
          { to: '/ledger', icon: '📖', label: 'खाता' },
          { to: '/history', icon: '📜', label: 'हिस्ट्री' },
        ]
      : [
          { to: '/dashboard', icon: '🏠', label: 'होम' },
          { to: '/pay', icon: '💳', label: 'पे करें' },
          { to: '/ledger', icon: '📖', label: 'खाता' },
          { to: '/history', icon: '📜', label: 'हिस्ट्री' },
          { to: '/profile', icon: '👤', label: 'प्रोफ़ाइल' },
        ]

  return (
    <nav
      aria-label="Mobile Bottom Navigation"
      className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-lg border-t border-slate-200 shadow-[0_-6px_24px_rgba(15,23,42,0.08)]"
      style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      <div className="grid grid-cols-5 h-16 max-w-lg mx-auto px-1">
        {tabs.map((tab) => {
          const isActive = location.pathname === tab.to
          return (
            <Link
              key={tab.to}
              to={tab.to}
              className={`relative flex flex-col items-center justify-center gap-0.5 rounded-xl my-1 transition-all ${
                isActive
                  ? 'text-emerald-700 bg-emerald-50/90 font-extrabold'
                  : 'text-slate-500 hover:text-slate-800 font-semibold'
              }`}
            >
              <span className={`text-lg leading-none transition-transform ${isActive ? 'scale-110' : ''}`}>
                {tab.icon}
              </span>
              <span className="text-[10px] leading-tight tracking-tight truncate max-w-[64px]">
                {tab.label}
              </span>
              {tab.badge && (
                <span className="absolute top-1 right-2.5 min-w-[16px] h-4 px-1 bg-rose-500 text-white text-[9px] font-black rounded-full flex items-center justify-center shadow-sm animate-pulse">
                  {tab.badge}
                </span>
              )}
              {isActive && (
                <span className="absolute top-0 w-7 h-0.5 bg-emerald-600 rounded-full" />
              )}
            </Link>
          )
        })}
      </div>
    </nav>
  )
}
