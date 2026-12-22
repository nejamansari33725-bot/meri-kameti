import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import toast from 'react-hot-toast'
import api, { getImageUrl } from '../api/axios'
import { useAuth } from '../context/AuthContext'
import { getYearOptions } from '../utils/dateOptions'
import { buildMonthStatusMessage, copyTextToClipboard } from '../utils/whatsappStatus'

const MONTH_NAMES = ['', 'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December']

const PERMISSION_LABELS = {
  can_approve_payments: '✅ पेमेंट अप्रूवल',
  can_add_cash: '💵 नकद किश्त जोड़ना',
  can_send_reminders: '⏰ रिमाइंडर भेजना',
  can_add_expenses: '💸 कमिटी खर्च जोड़ना',
  can_approve_members: '👤 नए सदस्य अप्रूव'
}

export default function HelperPanel() {
  const { user, hasPermission } = useAuth()
  const now = new Date()
  const curMonth = now.getMonth() + 1
  const curYear = now.getFullYear()

  const canApprovePayments = hasPermission('can_approve_payments')
  const canAddCash = hasPermission('can_add_cash')
  const canSendReminders = hasPermission('can_send_reminders')
  const canAddExpenses = hasPermission('can_add_expenses')
  const canApproveMembers = hasPermission('can_approve_members')

  const [pendingPaymentsCount, setPendingPaymentsCount] = useState(0)
  const [pendingMembers, setPendingMembers] = useState([])
  const [membersStatus, setMembersStatus] = useState([])
  const [allMembers, setAllMembers] = useState([])
  const [loading, setLoading] = useState(true)
  const [actionLoading, setActionLoading] = useState(false)

  // Add Cash / Monthly Entry Form State
  const [cashMemberId, setCashMemberId] = useState('')
  const [cashEntryType, setCashEntryType] = useState('installment')
  const [cashMonth, setCashMonth] = useState(curMonth)
  const [cashYear, setCashYear] = useState(curYear)
  const [cashAmount, setCashAmount] = useState('')
  const [cashNote, setCashNote] = useState('')
  const [savingCash, setSavingCash] = useState(false)

  const loadHelperData = async () => {
    setLoading(true)
    try {
      const tasks = []
      if (canApprovePayments) {
        tasks.push(
          api.get('/payments/pending').then(res => setPendingPaymentsCount(res.data?.data?.length || 0)).catch(() => {})
        )
      }
      if (canApproveMembers) {
        tasks.push(
          api.get('/members/pending-registrations').then(res => setPendingMembers(res.data?.data || [])).catch(() => {})
        )
      }
      if (canSendReminders) {
        tasks.push(
          api.get(`/committee/members-status?month=${curMonth}&year=${curYear}`)
            .then(res => setMembersStatus(res.data?.data || []))
            .catch(() => {})
        )
      }
      if (canAddCash) {
        tasks.push(
          api.get('/members').then(res => {
            const list = (res.data?.data || []).filter(m => m.status === 'active')
            setAllMembers(list)
          }).catch(() => {})
        )
      }
      await Promise.all(tasks)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadHelperData()
  }, [canApprovePayments, canApproveMembers, canSendReminders, canAddCash])

  const handleApproveMember = async (id, name) => {
    setActionLoading(true)
    try {
      const res = await api.put(`/members/${id}/approve-registration`)
      toast.success(res.data?.message || `${name} अप्रूव हो गए! ✅`)
      await loadHelperData()
    } catch (err) {
      toast.error(err.response?.data?.error || 'अप्रूव नहीं हो पाया।')
    } finally {
      setActionLoading(false)
    }
  }

  const handleRejectMember = async (id, name) => {
    if (!window.confirm(`क्या आप वाकई "${name}" का रजिस्ट्रेशन रिजेक्ट करना चाहते हैं?`)) return
    setActionLoading(true)
    try {
      const res = await api.put(`/members/${id}/reject-registration`)
      toast.success(res.data?.message || 'रजिस्ट्रेशन रिजेक्ट किया गया।')
      await loadHelperData()
    } catch (err) {
      toast.error(err.response?.data?.error || 'त्रुटि आई।')
    } finally {
      setActionLoading(false)
    }
  }

  const handleRemindAllUnpaid = async () => {
    setActionLoading(true)
    try {
      const res = await api.post('/committee/remind-unpaid', { month: curMonth, year: curYear })
      toast.success(res.data?.message || 'रिमाइंडर भेज दिए गए! ⏰')
    } catch (err) {
      toast.error(err.response?.data?.error || 'रिमाइंडर भेजने में समस्या आई।')
    } finally {
      setActionLoading(false)
    }
  }

  const handleAddCashSubmit = async (e) => {
    e.preventDefault()
    if (!cashMemberId) return toast.error('कृपया सदस्य चुनें।')
    const amt = parseFloat(cashAmount)
    if (!Number.isFinite(amt) || amt <= 0) return toast.error('कृपया 0 से ज़्यादा सही रकम (₹) डालें।')

    setSavingCash(true)
    try {
      const res = await api.post(`/members/${cashMemberId}/add-khata-entry`, {
        entry_type: cashEntryType,
        amount: amt,
        month: cashMonth,
        year: cashYear,
        note: cashNote
      })
      toast.success(res.data?.message || 'एंट्री सफलतापूर्वक जुड़ गई! ✅')
      setCashAmount('')
      setCashNote('')
      await loadHelperData()
    } catch (err) {
      toast.error(err.response?.data?.error || 'एंट्री जोड़ने में समस्या आई।')
    } finally {
      setSavingCash(false)
    }
  }

  const activePermissionBadges = Object.entries(PERMISSION_LABELS)
    .filter(([k]) => hasPermission(k))
    .map(([, label]) => label)

  const unpaidMembers = membersStatus.filter(m => m.role !== 'admin' && parseFloat(m.amount || 0) <= 0)
  const monthLabel = `${MONTH_NAMES[curMonth]} ${curYear}`

  if (loading) {
    return (
      <div className="flex justify-center items-center h-64">
        <div className="animate-spin rounded-full h-12 w-12 border-4 border-indigo-600 border-t-transparent"></div>
      </div>
    )
  }

  return (
    <div className="max-w-6xl mx-auto p-4 space-y-6">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-indigo-900 via-slate-900 to-emerald-950 rounded-3xl p-6 text-white shadow-xl space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="inline-flex items-center gap-1.5 bg-indigo-500/25 border border-indigo-300/30 px-3 py-1 rounded-full text-xs font-bold text-indigo-200">
              <span>🛡️</span> Co-Admin Panel / को-एडमिन पैनल
            </span>
            <h1 className="text-2xl sm:text-3xl font-black mt-2">
              नमस्ते {user?.name || 'Co-Admin'}! 👋
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 mt-1">
              Main Admin ने आपको नीचे दी गई जिम्मेदारियाँ दी हैं — आपका हर एक्शन Main Admin को दिखेगा।
            </p>
          </div>
          <Link
            to="/dashboard"
            className="bg-white/10 hover:bg-white/20 text-white px-4 py-2 rounded-xl text-xs font-bold border border-white/20"
          >
            ← मेरा डैशबोर्ड
          </Link>
        </div>

        <div className="flex flex-wrap gap-2 pt-1">
          {activePermissionBadges.map(lbl => (
            <span key={lbl} className="bg-emerald-500/20 border border-emerald-400/30 text-emerald-100 text-xs font-bold px-3 py-1 rounded-full">
              {lbl}
            </span>
          ))}
        </div>
      </div>

      {/* Quick Action Links Row (Payments & Expenses) */}
      {(canApprovePayments || canAddExpenses) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {canApprovePayments && (
            <div className="card border-2 border-amber-200 bg-gradient-to-br from-amber-50/70 to-white flex items-center justify-between gap-4">
              <div>
                <div className="text-xs font-extrabold text-amber-800 uppercase">✅ पेमेंट अप्रूवल्स</div>
                <div className="text-2xl font-black text-slate-900 mt-1">
                  {pendingPaymentsCount} पेंडिंग पेमेंट्स
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  सदस्यों के स्क्रीनशॉट चेक करके अप्रूव/रिजेक्ट करें
                </p>
              </div>
              <Link
                to="/admin/approvals"
                className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs sm:text-sm px-4 py-2.5 rounded-xl shadow shrink-0"
              >
                अप्रूवल्स खोलें →
              </Link>
            </div>
          )}

          {canAddExpenses && (
            <div className="card border-2 border-rose-200 bg-gradient-to-br from-rose-50/70 to-white flex items-center justify-between gap-4">
              <div>
                <div className="text-xs font-extrabold text-rose-800 uppercase">💸 कमिटी खर्च जोड़ें</div>
                <div className="text-lg font-black text-slate-900 mt-1">
                  कमिटी काम का नया खर्च लिखें
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  नया खर्च जोड़ते ही नेट बैलेंस से कटेगा और सबको सूचना जाएगी
                </p>
              </div>
              <Link
                to="/expenses"
                className="bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs sm:text-sm px-4 py-2.5 rounded-xl shadow shrink-0"
              >
                खर्च जोड़ें →
              </Link>
            </div>
          )}
        </div>
      )}

      {/* Cash / Monthly Installment Entry Card */}
      {canAddCash && (
        <div className="card border-2 border-emerald-200 bg-gradient-to-br from-emerald-50/40 to-white space-y-4">
          <div>
            <h2 className="text-lg font-black text-emerald-950 flex items-center gap-2">
              <span>💵</span> नकद / महीना अनुसार किश्त जोड़ें (Add Cash Entry)
            </h2>
            <p className="text-xs text-slate-600">
              अगर किसी सदस्य ने हाथो-हाथ कैश दिया है तो यहाँ से उसकी किश्त, लेट फाइन या वापसी दर्ज करें (Main Admin को तुरंत सूचना जाएगी)
            </p>
          </div>

          <form onSubmit={handleAddCashSubmit} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
            <div className="sm:col-span-2 lg:col-span-1">
              <label className="block text-xs font-bold text-slate-700 mb-1">सदस्य चुनें *</label>
              <select
                className="input text-sm"
                value={cashMemberId}
                onChange={(e) => setCashMemberId(e.target.value)}
                required
              >
                <option value="">-- सदस्य चुनें --</option>
                {allMembers.map(m => (
                  <option key={m.id} value={m.id}>{m.name} ({m.phone})</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">किस चीज़ का पैसा? *</label>
              <select
                className="input text-sm"
                value={cashEntryType}
                onChange={(e) => setCashEntryType(e.target.value)}
              >
                <option value="installment">💰 मासिक किश्त</option>
                <option value="late_fine">⚡ लेट फाइन जमा</option>
                <option value="repayment">🔄 उठाया वापसी</option>
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">महीना</label>
                <select className="input text-xs" value={cashMonth} onChange={e => setCashMonth(parseInt(e.target.value, 10))}>
                  {MONTH_NAMES.slice(1).map((mn, i) => <option key={i} value={i + 1}>{mn}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">वर्ष</label>
                <select className="input text-xs" value={cashYear} onChange={e => setCashYear(parseInt(e.target.value, 10))}>
                  {getYearOptions().map(y => <option key={y} value={y}>{y}</option>)}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">राशि (₹) *</label>
              <input
                type="number"
                min="1"
                step="any"
                required
                placeholder="1000"
                className="input text-sm font-bold text-emerald-700"
                value={cashAmount}
                onChange={(e) => setCashAmount(e.target.value)}
              />
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                placeholder="नोट (वैकल्पिक)"
                className="input text-xs flex-1"
                value={cashNote}
                onChange={(e) => setCashNote(e.target.value)}
              />
              <button
                type="submit"
                disabled={savingCash}
                className="bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold text-xs px-4 py-2.5 rounded-xl shrink-0 shadow"
              >
                {savingCash ? '...' : 'जोड़ें ✅'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Pending Member Registrations */}
      {canApproveMembers && (
        <div className="card border border-amber-200 space-y-3">
          <h2 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
            <span>👤</span> नए सदस्य अप्रूवल अनुरोध ({pendingMembers.length})
          </h2>
          {pendingMembers.length === 0 ? (
            <p className="text-xs text-slate-500">कोई नया सदस्य रजिस्ट्रेशन पेंडिंग नहीं है।</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {pendingMembers.map(m => (
                <div key={m.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-full overflow-hidden bg-amber-100 border border-amber-300 flex items-center justify-center shrink-0">
                      {m.profile_photo ? (
                        <img src={getImageUrl(m.profile_photo)} alt={m.name} className="w-full h-full object-cover" />
                      ) : (
                        <span>👤</span>
                      )}
                    </div>
                    <div>
                      <div className="font-bold text-sm text-slate-900">{m.name}</div>
                      <div className="text-xs font-mono text-slate-500">📱 {m.phone}</div>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={actionLoading}
                      onClick={() => handleApproveMember(m.id, m.name)}
                      className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold px-3.5 py-1.5 rounded-xl"
                    >
                      ✅ अप्रूव
                    </button>
                    <button
                      type="button"
                      disabled={actionLoading}
                      onClick={() => handleRejectMember(m.id, m.name)}
                      className="bg-rose-500 hover:bg-rose-600 text-white text-xs font-bold px-3 py-1.5 rounded-xl"
                    >
                      ✕ रिजेक्ट
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Unpaid Members & Reminders */}
      {canSendReminders && (
        <div className="card border border-amber-200 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-extrabold text-slate-900">
                ⏰ {monthLabel} — किश्त बाकी सूची ({unpaidMembers.length})
              </h2>
              <p className="text-xs text-slate-500">बाकी सदस्यों को WhatsApp या ऐप रिमाइंडर भेजें</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={async () => {
                  const totalCol = membersStatus.reduce((s, m) => s + (parseFloat(m.amount || 0)), 0)
                  const txt = buildMonthStatusMessage({
                    monthLabel,
                    membersStatus,
                    totalCollected: totalCol
                  })
                  try {
                    await copyTextToClipboard(txt)
                    toast.success('📋 व्हाट्सएप स्टेटस लिस्ट कॉपी हो गई! अब ग्रुप में पेस्ट करें ✅')
                  } catch {
                    toast.error('कॉपी नहीं हो सका।')
                  }
                }}
                className="bg-[#25D366] hover:bg-[#20ba59] text-white text-xs font-bold px-3.5 py-2 rounded-xl shadow flex items-center gap-1"
              >
                <span>📋</span> WhatsApp स्टेटस कॉपी
              </button>
              {unpaidMembers.length > 0 && (
                <button
                  type="button"
                  disabled={actionLoading}
                  onClick={handleRemindAllUnpaid}
                  className="bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-xs font-bold px-4 py-2 rounded-xl shadow"
                >
                  🔔 सभी को ऐप रिमाइंडर भेजें
                </button>
              )}
            </div>
          </div>

          {unpaidMembers.length === 0 ? (
            <p className="text-xs font-bold text-emerald-700 bg-emerald-50 p-3 rounded-xl border border-emerald-200">
              🎉 इस महीने सभी सदस्यों की किश्त जमा हो चुकी है!
            </p>
          ) : (
            <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
              {unpaidMembers.map(m => {
                const cleanPhone = String(m.phone || '').replace(/\D/g, '')
                const waPhone = cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone
                const msg = `⏰ *APNA CLUB — किश्त रिमाइंडर*\nनमस्ते ${m.name} जी,\n${monthLabel} की कमिटी किश्त अभी बाकी है। कृपया समय पर जमा कर दें।\n👉 पेमेंट लिंक: https://apnaclub.vercel.app/pay`
                const waUrl = waPhone
                  ? `https://wa.me/${waPhone}?text=${encodeURIComponent(msg)}`
                  : `https://api.whatsapp.com/send?text=${encodeURIComponent(msg)}`
                return (
                  <div key={m.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-sm text-slate-900">{m.name}</span>
                      <span className="text-xs font-mono text-slate-500">({m.phone})</span>
                      {m.pending_count > 0 && (
                        <span className="bg-amber-100 text-amber-800 text-[10px] font-bold px-2 py-0.5 rounded-full">
                          ⏳ रसीद पेंडिंग
                        </span>
                      )}
                    </div>
                    <a
                      href={waUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="bg-[#25D366] hover:bg-[#20ba59] text-white text-xs font-bold px-3 py-1.5 rounded-lg"
                    >
                      💬 WhatsApp रिमाइंडर
                    </a>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
