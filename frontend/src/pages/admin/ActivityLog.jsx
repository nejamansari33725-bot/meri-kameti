import { useEffect, useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import api from '../../api/axios'

const ACTION_META = {
  payment_approved: { icon: '✅', label: 'पेमेंट अप्रूव', cat: 'payments', badge: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  payment_rejected: { icon: '❌', label: 'पेमेंट रिजेक्ट', cat: 'payments', badge: 'bg-rose-100 text-rose-800 border-rose-200' },
  late_fine_edited: { icon: '⚡', label: 'लेट फाइन बदलाव', cat: 'payments', badge: 'bg-amber-100 text-amber-800 border-amber-200' },
  khata_entry: { icon: '💵', label: 'खाता एंट्री', cat: 'khata', badge: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  khata_override: { icon: '⚖️', label: 'कुल हिसाब बदलाव', cat: 'khata', badge: 'bg-indigo-100 text-indigo-800 border-indigo-200' },
  late_fine_added: { icon: '⚠️', label: 'लेट फाइन लगाया', cat: 'khata', badge: 'bg-amber-100 text-amber-800 border-amber-200' },
  late_fine_waived: { icon: '🤝', label: 'लेट फाइन माफ़', cat: 'khata', badge: 'bg-teal-100 text-teal-800 border-teal-200' },
  expense_added: { icon: '💸', label: 'कमिटी खर्च जुड़ा', cat: 'expenses', badge: 'bg-rose-100 text-rose-800 border-rose-200' },
  expense_edited: { icon: '✏️', label: 'कमिटी खर्च बदलाव', cat: 'expenses', badge: 'bg-amber-100 text-amber-800 border-amber-200' },
  expense_deleted: { icon: '🗑️', label: 'कमिटी खर्च हटाया', cat: 'expenses', badge: 'bg-rose-100 text-rose-800 border-rose-200' },
  member_approved: { icon: '👤', label: 'सदस्य अप्रूव', cat: 'members', badge: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  member_rejected: { icon: '🚫', label: 'सदस्य रिजेक्ट', cat: 'members', badge: 'bg-rose-100 text-rose-800 border-rose-200' },
  member_edited: { icon: '✏️', label: 'सदस्य विवरण', cat: 'members', badge: 'bg-blue-100 text-blue-800 border-blue-200' },
  member_deleted: { icon: '🗑️', label: 'सदस्य हटाया', cat: 'members', badge: 'bg-rose-100 text-rose-800 border-rose-200' },
  password_reset: { icon: '🔑', label: 'पासवर्ड रीसेट', cat: 'members', badge: 'bg-purple-100 text-purple-800 border-purple-200' },
  helper_permissions: { icon: '🛡️', label: 'Co-Admin पावर', cat: 'members', badge: 'bg-indigo-100 text-indigo-800 border-indigo-200' },
  winner_set: { icon: '🏆', label: 'विनर चयन', cat: 'committee', badge: 'bg-yellow-100 text-yellow-900 border-yellow-300' },
  unpaid_reminded: { icon: '⏰', label: 'किश्त रिमाइंडर', cat: 'committee', badge: 'bg-amber-100 text-amber-800 border-amber-200' },
  settings_updated: { icon: '⚙️', label: 'सेटिंग्स अपडेट', cat: 'committee', badge: 'bg-slate-100 text-slate-800 border-slate-300' }
}

const CATEGORIES = [
  { id: 'all', label: 'सभी' },
  { id: 'payments', label: '✅ पेमेंट्स' },
  { id: 'khata', label: '💵 खाता / फाइन' },
  { id: 'expenses', label: '💸 कमिटी खर्च' },
  { id: 'members', label: '👥 मेम्बर / पावर' },
  { id: 'committee', label: '🏆 विनर / सेटिंग्स' }
]

function formatLogTime(dateStr) {
  if (!dateStr) return ''
  try {
    const d = new Date(dateStr.includes('T') ? dateStr : `${dateStr.replace(' ', 'T')}Z`)
    if (isNaN(d.getTime())) return dateStr
    return d.toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    })
  } catch {
    return dateStr
  }
}

export default function ActivityLog() {
  const [logs, setLogs] = useState([])
  const [loading, setLoading] = useState(true)
  const [category, setCategory] = useState('all')
  const [search, setSearch] = useState('')

  const fetchLogs = async () => {
    setLoading(true)
    try {
      const res = await api.get('/reports/activity-logs?limit=300')
      setLogs(res.data?.data || [])
    } catch (err) {
      toast.error(err.response?.data?.error || 'एक्टिविटी लॉग लोड नहीं हो सका।')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchLogs()
  }, [])

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase()
    return logs.filter(item => {
      const meta = ACTION_META[item.action_type] || { cat: 'committee' }
      const catOk = category === 'all' || meta.cat === category
      const searchOk =
        !q ||
        (item.actor_name || '').toLowerCase().includes(q) ||
        (item.target_name || '').toLowerCase().includes(q) ||
        (item.details || '').toLowerCase().includes(q)
      return catOk && searchOk
    })
  }, [logs, category, search])

  if (loading) {
    return (
      <div className="flex justify-center items-center h-64">
        <div className="animate-spin rounded-full h-12 w-12 border-4 border-primary-600 border-t-transparent"></div>
      </div>
    )
  }

  return (
    <div className="max-w-6xl mx-auto p-4 space-y-6">
      {/* Header */}
      <div className="bg-gradient-to-r from-slate-900 via-slate-800 to-indigo-950 rounded-3xl p-6 text-white shadow-xl flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black flex items-center gap-2">
            <span>📜</span> हिसाब एक्टिविटी लॉग (Audit Log)
          </h1>
          <p className="text-xs sm:text-sm text-slate-300 mt-1">
            कब, किसने (Main Admin या Co-Admin) और क्या बदला — हर ज़रूरी एक्शन का पक्का रिकॉर्ड (अधिकतम 500 हालिया रिकॉर्ड)
          </p>
        </div>
        <button
          type="button"
          onClick={fetchLogs}
          className="bg-white/15 hover:bg-white/25 text-white px-4 py-2 rounded-xl text-xs sm:text-sm font-bold border border-white/20"
        >
          🔄 रिफ्रेश करें
        </button>
      </div>

      {/* Category Tabs & Search */}
      <div className="card space-y-4">
        <div className="flex flex-wrap gap-2">
          {CATEGORIES.map(c => (
            <button
              key={c.id}
              type="button"
              onClick={() => setCategory(c.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all ${
                category === c.id
                  ? 'bg-slate-900 text-white shadow'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>

        <input
          type="text"
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="खोजें: किसने किया, किस सदस्य पर किया या रकम/विवरण..."
          className="input"
        />
      </div>

      {/* Timeline List */}
      <div className="card">
        {filteredLogs.length === 0 ? (
          <div className="text-center py-12 space-y-2">
            <div className="text-4xl">📜</div>
            <p className="text-slate-600 font-semibold text-sm">
              अभी कोई एक्टिविटी लॉग रिकॉर्ड नहीं मिला।
            </p>
            <p className="text-xs text-slate-400">
              जैसे-जैसे पेमेंट अप्रूवल, खाता एडिट, खर्च या पावर अपडेट होंगे, वे यहाँ अपने-आप दर्ज होते जाएंगे।
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredLogs.map((lg) => {
              const meta = ACTION_META[lg.action_type] || {
                icon: '📝',
                label: lg.action_type,
                badge: 'bg-slate-100 text-slate-700 border-slate-200'
              }
              const isHelper = lg.actor_role !== 'admin'

              return (
                <div key={lg.id} className="py-3.5 px-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-slate-50/80 rounded-xl">
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-2xl bg-slate-100 flex items-center justify-center text-lg shrink-0">
                      {meta.icon}
                    </div>
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${meta.badge}`}>
                          {meta.label}
                        </span>
                        {lg.target_name && (
                          <span className="font-extrabold text-sm text-slate-900">
                            → {lg.target_name}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-700 font-medium">{lg.details}</p>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                        <span className={`font-bold px-2 py-0.5 rounded-full ${
                          isHelper
                            ? 'bg-indigo-100 text-indigo-800'
                            : 'bg-amber-100 text-amber-900'
                        }`}>
                          {isHelper ? `🛡️ Co-Admin: ${lg.actor_name}` : `👑 Admin: ${lg.actor_name}`}
                        </span>
                        <span>• 🕒 {formatLogTime(lg.created_at)}</span>
                      </div>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
