import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import toast from 'react-hot-toast'
import api, { getImageUrl } from '../../api/axios'
import { getYearOptions } from '../../utils/dateOptions'

const MONTH_NAMES = ['', 'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December']

const HELPER_PERMISSIONS = [
  { key: 'can_approve_payments', label: '✅ पेमेंट अप्रूव / रिजेक्ट करना', desc: 'सदस्यों की भेजी पेमेंट रसीद चेक करके अप्रूव/रिजेक्ट कर सकें (अपनी खुद की पेमेंट छोड़कर)' },
  { key: 'can_add_cash', label: '💵 नकद (Cash) किश्त जोड़ना', desc: 'महीना अनुसार किश्त, लेट फाइन जमा या वापसी जोड़ सकें (कमिटी उठाया नहीं बदल सकते)' },
  { key: 'can_send_reminders', label: '⏰ बाकी सदस्यों को रिमाइंडर भेजना', desc: 'इस माह की किश्त बाकी सूची देखकर WhatsApp व ऐप रिमाइंडर भेज सकें' },
  { key: 'can_add_expenses', label: '💸 कमिटी खर्च जोड़ना', desc: 'चाय-नाश्ता, रजिस्टर आदि नया खर्च जोड़ सकें (एडिट/डिलीट सिर्फ Main Admin कर पाएंगे)' },
  { key: 'can_approve_members', label: '👤 नए सदस्य अप्रूव करना', desc: 'नए जुड़े सदस्यों का रजिस्ट्रेशन अप्रूव या रिजेक्ट कर सकें' }
]

function parseMemberPerms(raw) {
  const base = {}
  for (const p of HELPER_PERMISSIONS) base[p.key] = false
  if (!raw) return base
  try {
    const obj = typeof raw === 'string' ? JSON.parse(raw) : raw
    if (obj && typeof obj === 'object') {
      for (const p of HELPER_PERMISSIONS) base[p.key] = Boolean(obj[p.key])
    }
  } catch {}
  return base
}

export default function Members() {
  const now = new Date()
  const [members, setMembers] = useState([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [whatsappLink, setWhatsappLink] = useState('https://chat.whatsapp.com/GRIBOkERb9E4nly5vDJKcG?s=cl&p=a&mlu=4&ilr=4&iam=2')

  // Late Fine Modal state
  const [fineModal, setFineModal] = useState(null) // { memberId, memberName, phone, currentDue }
  const [fineModalTab, setFineModalTab] = useState('add') // 'add' | 'waive'
  const [memberFines, setMemberFines] = useState([])
  const [loadingFines, setLoadingFines] = useState(false)
  const [actionFineLoading, setActionFineLoading] = useState(false)
  const [fineAmount, setFineAmount] = useState('')
  const [fineMonth, setFineMonth] = useState(now.getMonth() + 1)
  const [fineYear, setFineYear] = useState(now.getFullYear())
  const [fineReason, setFineReason] = useState('')
  const [submittingFine, setSubmittingFine] = useState(false)

  // Direct Khata / Ledger Edit Modal state (Admin: Add Month-wise Entry OR Direct Total Override)
  const [editKhataModal, setEditKhataModal] = useState(null)
  const [khataModalTab, setKhataModalTab] = useState('add_entry') // 'add_entry' | 'override'
  const [entryType, setEntryType] = useState('installment') // 'installment' | 'late_fine' | 'repayment' | 'debit'
  const [entryAmount, setEntryAmount] = useState('')
  const [entryMonth, setEntryMonth] = useState(now.getMonth() + 1)
  const [entryYear, setEntryYear] = useState(now.getFullYear())
  const [entryNote, setEntryNote] = useState('')
  const [editCredit, setEditCredit] = useState('')
  const [editDebit, setEditDebit] = useState('')
  const [editLateFine, setEditLateFine] = useState('')
  const [editLateFineDue, setEditLateFineDue] = useState('')
  const [editAdjustFor, setEditAdjustFor] = useState('मासिक किश्त सुधार')
  const [editNote, setEditNote] = useState('')
  const [savingKhata, setSavingKhata] = useState(false)

  // Edit Member Name & Phone Modal State (Admin Only)
  const [editMemberModal, setEditMemberModal] = useState(null)
  const [editMemberName, setEditMemberName] = useState('')
  const [editMemberPhone, setEditMemberPhone] = useState('')
  const [savingMemberDetails, setSavingMemberDetails] = useState(false)

  // Co-Manager / Helper Permissions Modal State (Main Admin Only)
  const [permModal, setPermModal] = useState(null)
  const [permValues, setPermValues] = useState(() => parseMemberPerms(null))
  const [savingPerms, setSavingPerms] = useState(false)

  const openPermModal = (m) => {
    setPermModal(m)
    setPermValues(parseMemberPerms(m.permissions))
  }

  const handleSavePermissions = async (e) => {
    e.preventDefault()
    if (!permModal) return
    setSavingPerms(true)
    try {
      const res = await api.put(`/members/${permModal.id}/permissions`, { permissions: permValues })
      toast.success(res.data?.message || 'Helper powers update ho gayi! 🛡️')
      setPermModal(null)
      fetchMembers()
    } catch (err) {
      toast.error(err.response?.data?.error || 'Permissions save karne me dikkat aayi.')
    } finally {
      setSavingPerms(false)
    }
  }

  const openEditMemberModal = (m) => {
    setEditMemberModal(m)
    setEditMemberName(m.name || '')
    setEditMemberPhone(m.phone || '')
  }

  const handleSaveMemberDetails = async (e) => {
    e.preventDefault()
    if (!editMemberName.trim() || !editMemberPhone.trim()) {
      return toast.error('नाम और मोबाइल नंबर दोनों आवश्यक हैं।')
    }
    setSavingMemberDetails(true)
    try {
      const res = await api.put(`/members/${editMemberModal.id}/edit-details`, {
        name: editMemberName.trim(),
        phone: editMemberPhone.trim()
      })
      toast.success(res.data?.message || 'विवरण सफलतापूर्वक अपडेट हो गया! ✅')
      setEditMemberModal(null)
      fetchMembers()
    } catch (err) {
      toast.error(err.response?.data?.error || 'अपडेट करने में त्रुटि आई।')
    } finally {
      setSavingMemberDetails(false)
    }
  }

  const fetchMembers = () => {
    api.get('/settings').then(res => {
      if (res.data?.data?.whatsapp_group_link) {
        setWhatsappLink(res.data.data.whatsapp_group_link)
      }
    }).catch(() => {})

    api.get('/members').then(res => setMembers(res.data.data)).finally(() => setLoading(false))
  }

  useEffect(() => { fetchMembers() }, [])

  const toggleStatus = async (id, currentStatus) => {
    const newStatus = currentStatus === 'active' ? 'inactive' : 'active'
    try {
      await api.put(`/members/${id}/status`, { status: newStatus })
      toast.success(`Member ${newStatus === 'active' ? 'activate' : 'deactivate'} ho gaya.`)
      fetchMembers()
    } catch (err) {
      toast.error(err.response?.data?.error || 'Error.')
    }
  }

  const handleRemoveMember = async (id, name) => {
    if (!window.confirm(`⚠️ क्या आप वाकई "${name}" को कमिटी से हटाना (Remove) चाहते हैं?\n\nसावधानी: इस सदस्य का सारा पेमेंट रिकॉर्ड और प्रोफाइल हमेशा के लिए हटा दिया जाएगा!`)) {
      return
    }
    try {
      const res = await api.delete(`/members/${id}`)
      toast.success(res.data?.message || `${name} को हटा दिया गया।`)
      fetchMembers()
    } catch (err) {
      toast.error(err.response?.data?.error || 'सदस्य को हटाने में त्रुटि आई।')
    }
  }

  const handleResetPassword = async (id, name) => {
    const newPass = window.prompt(`🔑 "${name}" के लिए नया पासवर्ड दर्ज करें (खाली छोड़ने पर '123456' सेट होगा):`, '123456')
    if (newPass === null) return
    try {
      const res = await api.put(`/members/${id}/reset-password`, { new_password: newPass })
      toast.success(res.data?.message || 'पासवर्ड रीसेट हो गया! ✅')
    } catch (err) {
      toast.error(err.response?.data?.error || 'त्रुटि आई।')
    }
  }

  const openFineModal = async (m, initialTab = 'add') => {
    setFineModal({
      memberId: m.id,
      memberName: m.name,
      phone: m.phone,
      currentDue: m.late_fine_due || 0
    })
    setFineModalTab(initialTab)
    setFineAmount('')
    setFineReason('')
    setLoadingFines(true)
    try {
      const res = await api.get(`/members/${m.id}/late-fines`)
      setMemberFines(res.data?.data || [])
    } catch (err) {
      console.error(err)
    } finally {
      setLoadingFines(false)
    }
  }

  const handleWaiveSingleFine = async (fineId, amt) => {
    if (!window.confirm(`क्या आप ₹${amt} का यह लेट फाइन हटाना / माफ़ करना चाहते हैं?`)) return
    setActionFineLoading(true)
    try {
      const res = await api.delete(`/members/${fineModal.memberId}/late-fine/${fineId}`)
      toast.success(res.data?.message || 'लेट फाइन हटा दिया गया! ✅')
      const updated = await api.get(`/members/${fineModal.memberId}/late-fines`)
      setMemberFines(updated.data?.data || [])
      setFineModal(prev => prev ? { ...prev, currentDue: res.data?.remainingDue ?? 0 } : null)
      fetchMembers()
    } catch (err) {
      toast.error(err.response?.data?.error || 'लेट फाइन हटाने में त्रुटि आई।')
    } finally {
      setActionFineLoading(false)
    }
  }

  const handleWaiveAllFines = async () => {
    if (!window.confirm(`⚠️ क्या आप "${fineModal.memberName}" के सभी बकाया लेट फाइन माफ़ करना चाहते हैं?\n\nबकाया राशि ₹0 हो जाएगी!`)) return
    setActionFineLoading(true)
    try {
      const res = await api.post(`/members/${fineModal.memberId}/late-fine/waive-all`)
      toast.success(res.data?.message || 'सभी लेट फाइन माफ़ कर दिए गए! (बकाया: ₹0) ✅')
      setMemberFines([])
      setFineModal(prev => prev ? { ...prev, currentDue: 0 } : null)
      fetchMembers()
    } catch (err) {
      toast.error(err.response?.data?.error || 'लेट फाइन माफ़ करने में त्रुटि आई।')
    } finally {
      setActionFineLoading(false)
    }
  }

  const handleAddFine = async (e) => {
    e.preventDefault()
    if (!fineAmount || parseFloat(fineAmount) <= 0) {
      return toast.error('कृपया सही लेट फाइन राशि दर्ज करें।')
    }
    setSubmittingFine(true)
    try {
      const res = await api.post(`/members/${fineModal.memberId}/late-fine`, {
        amount: parseFloat(fineAmount),
        month: fineMonth,
        year: fineYear,
        reason: fineReason
      })
      toast.success(res.data?.message || 'लेट फाइन दर्ज हो गया! ✅')

      // Automatically open WhatsApp notification for member
      const mName = res.data?.data?.name || fineModal.memberName
      const mPhone = res.data?.data?.phone || fineModal.phone
      const amt = res.data?.data?.amount || fineAmount
      const rsn = fineReason || 'समय पर किश्त जमा न करने पर'
      const msg = `⚠️ *APNA CLUB — लेट फाइन सूचना (Late Fine Notice)* ⚠️\n━━━━━━━━━━━━━━━━━━━━\n👤 सदस्य: *${mName}*\n⚡ लेट fine राशि: *₹${amt}*\n📅 महीना: ${MONTH_NAMES[fineMonth]} ${fineYear}\n📝 कारण: ${rsn}\n━━━━━━━━━━━━━━━━━━━━\nकृपया पोर्टल पर जाकर लेट फाइन का भुगतान करें:\n👉 लाइव पोर्टल: https://apnaclub.vercel.app/pay\n💬 WhatsApp Group: ${whatsappLink}`
      if (mPhone) {
        const cleanPhone = String(mPhone).replace(/[^0-9]/g, '')
        const waPhone = cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone
        window.open(`https://api.whatsapp.com/send?phone=${waPhone}&text=${encodeURIComponent(msg)}`, '_blank')
      }

      setFineModal(null)
      setFineAmount('')
      setFineReason('')
      fetchMembers()
    } catch (err) {
      toast.error(err.response?.data?.error || 'लेट फाइन दर्ज करने में त्रुटि आई।')
    } finally {
      setSubmittingFine(false)
    }
  }

  const handleAddKhataEntry = async (e) => {
    e.preventDefault()
    const amt = parseFloat(entryAmount)
    if (!Number.isFinite(amt) || amt <= 0) {
      return toast.error('कृपया 0 से ज़्यादा सही रकम (₹) डालें।')
    }
    setSavingKhata(true)
    try {
      const res = await api.post(`/members/${editKhataModal.id}/add-khata-entry`, {
        entry_type: entryType,
        amount: amt,
        month: entryMonth,
        year: entryYear,
        note: entryNote
      })
      toast.success(res.data?.message || 'खाते में पैसा सफलतापूर्वक जुड़ गया! ✅')
      setEditKhataModal(null)
      setEntryAmount('')
      setEntryNote('')
      fetchMembers()
    } catch (err) {
      toast.error(err.response?.data?.error || 'पैसा जोड़ने में त्रुटि आई।')
    } finally {
      setSavingKhata(false)
    }
  }

  const handleSaveKhata = async (e) => {
    e.preventDefault()
    setSavingKhata(true)
    try {
      const res = await api.put(`/members/${editKhataModal.id}/ledger-adjustment`, {
        total_credit: editCredit,
        total_debit: editDebit,
        total_late_fine: editLateFine,
        late_fine_due: editLateFineDue,
        adjustment_for: editAdjustFor,
        month: entryMonth,
        year: entryYear,
        note: editNote
      })
      toast.success(res.data?.message || 'खाता हिसाब अपडेट हो गया! ✅')
      setEditKhataModal(null)
      fetchMembers()
    } catch (err) {
      toast.error(err.response?.data?.error || 'खाता अपडेट करने में त्रुटि आई।')
    } finally {
      setSavingKhata(false)
    }
  }

  if (loading) return (
    <div className="flex justify-center items-center h-64">
      <div className="animate-spin rounded-full h-12 w-12 border-4 border-primary-600 border-t-transparent"></div>
    </div>
  )

  const filtered = members.filter(m =>
    m.name?.toLowerCase().includes(search.toLowerCase()) ||
    m.phone?.includes(search)
  )

  const totalCreditAll = members.reduce((s, m) => s + (m.total_credit || 0), 0)
  const totalLateFineAll = members.reduce((s, m) => s + (m.total_late_fine || 0), 0)
  const totalDebitAll = members.reduce((s, m) => s + (m.total_debit || 0), 0)

  return (
    <div className="max-w-6xl mx-auto p-4 space-y-6">
      {/* Header & Quick Stats */}
      <div className="card">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-4">
          <div>
            <h1 className="text-2xl font-bold text-primary-700">👥 Members Management ({members.length})</h1>
            <p className="text-gray-500 text-sm">सभी मेम्बर्स का जमा (Credit), लेट फाइन और उठाया गया (Debit) हिसाब</p>
          </div>
          <Link to="/admin/ledger" className="btn-primary text-sm flex items-center gap-1.5">
            <span>📖</span> पूरा खाता बही देखें →
          </Link>
        </div>

        {/* Quick Summary Chips */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 pt-3 border-t border-gray-100">
          <div className="p-3 bg-green-50 rounded-xl border border-green-200">
            <span className="text-xs text-green-700 uppercase font-semibold block">कुल जमा (Credit)</span>
            <span className="text-xl font-extrabold text-green-700">₹ {totalCreditAll.toLocaleString('en-IN')}</span>
          </div>
          <div className="p-3 bg-amber-50 rounded-xl border border-amber-200">
            <span className="text-xs text-amber-700 uppercase font-semibold block">कुल लेट फाइन</span>
            <span className="text-xl font-extrabold text-amber-700">₹ {totalLateFineAll.toLocaleString('en-IN')}</span>
          </div>
          <div className="p-3 bg-red-50 rounded-xl border border-red-200">
            <span className="text-xs text-red-700 uppercase font-semibold block">कुल उठाया (Debit)</span>
            <span className="text-xl font-extrabold text-red-700">₹ {totalDebitAll.toLocaleString('en-IN')}</span>
          </div>
          <div className="p-3 bg-indigo-50 rounded-xl border border-indigo-200">
            <span className="text-xs text-indigo-700 uppercase font-semibold block">तिजोरी बाकी (Net)</span>
            <span className="text-xl font-extrabold text-indigo-700">₹ {((totalCreditAll + totalLateFineAll) - totalDebitAll).toLocaleString('en-IN')}</span>
          </div>
        </div>
      </div>

      {/* Members Table */}
      <div className="card">
        <div className="flex justify-between items-center mb-4 gap-3">
          <h2 className="font-semibold text-gray-800">मेम्बर्स की सूची</h2>
          <input
            type="text"
            className="input text-sm max-w-xs"
            placeholder="🔍 नाम या फोन खोजें..."
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </div>

        {filtered.length === 0 ? (
          <div className="text-center py-12 text-gray-400">
            <div className="text-5xl mb-3">👤</div>
            <p>कोई मेम्बर नहीं मिला।</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-200 text-left text-gray-500 bg-gray-50">
                  <th className="py-3 px-3">#</th>
                  <th className="py-3 px-3">मेम्बर का नाम</th>
                  <th className="py-3 px-3">मोबाइल</th>
                  <th className="py-3 px-3 text-right text-green-700">कुल जमा (Credit)</th>
                  <th className="py-3 px-3 text-right text-amber-700">लेट फाइन (जमा)</th>
                  <th className="py-3 px-3 text-right text-rose-700">लेट फाइन (बकाया Due)</th>
                  <th className="py-3 px-3 text-right text-red-700">कुल उठाया (Debit)</th>
                  <th className="py-3 px-3 text-right font-bold">नेट बैलेंस</th>
                  <th className="py-3 px-3 text-center">कमेटी स्थिति</th>
                  <th className="py-3 px-3 text-center">एक्शन (Actions)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filtered.map((m, i) => (
                  <tr key={m.id} className="hover:bg-gray-50">
                    <td className="py-3.5 px-3 text-gray-400">{i + 1}</td>
                    <td className="py-3.5 px-3 font-semibold text-gray-900">
                      <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-full overflow-hidden bg-emerald-50 border border-emerald-300 flex items-center justify-center shrink-0 shadow-sm">
                          {m.profile_photo ? (
                            <img src={getImageUrl(m.profile_photo)} alt={m.name} className="w-full h-full object-cover" />
                          ) : (
                            <span className="text-base">👤</span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span>{m.name}</span>
                          {m.role === 'admin' && (
                            <span className="text-[10px] bg-yellow-400 text-yellow-900 font-bold px-1.5 py-0.5 rounded-full">
                              ADMIN
                            </span>
                          )}
                          {m.role !== 'admin' && Object.values(parseMemberPerms(m.permissions)).some(Boolean) && (
                            <span className="text-[10px] bg-indigo-100 text-indigo-800 border border-indigo-300 font-extrabold px-2 py-0.5 rounded-full">
                              🛡️ Helper ({Object.values(parseMemberPerms(m.permissions)).filter(Boolean).length})
                            </span>
                          )}
                          {m.pending_payment_count > 0 && (
                            <Link
                              to="/admin/approvals"
                              className="bg-rose-500 hover:bg-rose-600 text-white text-[10px] font-black px-2 py-0.5 rounded-full animate-pulse shadow-sm flex items-center gap-1"
                              title="पेंडिंग पेमेंट अप्रूव करें"
                            >
                              <span>⏳</span> ₹{m.pending_payment_amount} अप्रूव करें →
                            </Link>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 px-3 text-gray-600 font-mono text-xs">{m.phone}</td>
                    <td className="py-3.5 px-3 text-right font-bold text-green-600">
                      ₹ {m.total_credit?.toLocaleString('en-IN')}
                    </td>
                    <td className="py-3.5 px-3 text-right font-bold text-amber-700">
                      {m.total_late_fine > 0 ? `₹ ${m.total_late_fine.toLocaleString('en-IN')}` : '—'}
                    </td>
                    <td className="py-3.5 px-3 text-right">
                      {m.late_fine_due > 0 ? (
                        <div className="flex flex-col items-end gap-1">
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-black bg-rose-100 text-rose-800 border border-rose-300 shadow-sm animate-pulse">
                            <span>⚠️</span> ₹{m.late_fine_due.toLocaleString('en-IN')} Due
                          </span>
                          <button
                            type="button"
                            onClick={() => openFineModal(m, 'waive')}
                            className="text-[11px] font-bold text-rose-600 hover:text-rose-800 hover:underline flex items-center gap-0.5"
                            title="बकाया लेट फाइन हटाएं या माफ़ करें"
                          >
                            <span>🗑️</span> हटाएं / माफ़ करें
                          </button>
                        </div>
                      ) : (
                        <span className="text-gray-400 text-xs">₹0 (कोई बकाया नहीं)</span>
                      )}
                    </td>
                    <td className="py-3.5 px-3 text-right font-bold text-red-600">
                      ₹ {m.total_debit?.toLocaleString('en-IN')}
                    </td>
                    <td className="py-3.5 px-3 text-right">
                      {(m.total_credit || 0) > 0 ? (
                        <span className="inline-block px-2.5 py-0.5 rounded-full text-xs font-bold bg-green-100 text-green-800 border border-green-200">
                          + ₹{m.total_credit?.toLocaleString('en-IN')}
                        </span>
                      ) : (
                        <span className="inline-block px-2.5 py-0.5 rounded-full text-xs font-semibold bg-gray-100 text-gray-700">
                          ₹ 0
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-3 text-center">
                      {m.rounds_won_count > 0 ? (
                        <span className="bg-amber-100 text-amber-900 border border-amber-300 text-xs px-2 py-0.5 rounded-full">
                          🏆 {m.rounds_won_count} बार ({m.rounds_won_info})
                        </span>
                      ) : (
                        <span className="text-gray-400 text-xs">नहीं उठाई</span>
                      )}
                    </td>
                    <td className="py-3.5 px-3 text-center">
                      <div className="flex items-center justify-center gap-1.5 flex-wrap">
                        {/* 1. Direct Khata / Ledger Edit button */}
                        <button
                          onClick={() => {
                            setEditKhataModal(m)
                            setKhataModalTab('add_entry')
                            setEntryType('installment')
                            setEntryAmount('')
                            setEntryMonth(now.getMonth() + 1)
                            setEntryYear(now.getFullYear())
                            setEntryNote('')
                            setEditCredit(m.total_credit || 0)
                            setEditDebit(m.total_debit || 0)
                            setEditLateFine(m.total_late_fine || 0)
                            setEditLateFineDue(m.late_fine_due || 0)
                            setEditAdjustFor('मासिक किश्त सुधार')
                            setEditNote('')
                          }}
                          className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-emerald-50 text-emerald-800 hover:bg-emerald-100 border border-emerald-300 transition-colors flex items-center gap-1 shadow-sm"
                          title="महीना अनुसार किश्त/पैसा जोड़ें या खाता सीधे एडिट करें"
                        >
                          <span>✏️</span> खाता एडिट
                        </button>

                        {/* 2. Impose / Manage late fine button */}
                        <button
                          onClick={() => openFineModal(m, m.late_fine_due > 0 ? 'waive' : 'add')}
                          className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1 shadow-sm ${
                            m.late_fine_due > 0
                              ? 'bg-rose-50 text-rose-800 hover:bg-rose-100 border border-rose-300'
                              : 'bg-amber-50 text-amber-800 hover:bg-amber-100 border border-amber-200'
                          }`}
                          title="लेट फाइन जोड़ें या हटाएं"
                        >
                          <span>⚡</span> लेट फाइन {m.late_fine_due > 0 && `(₹${m.late_fine_due})`}
                        </button>

                        {m.role !== 'admin' && (
                          <>
                            <button
                              onClick={() => openPermModal(m)}
                              className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition-colors flex items-center gap-1 shadow-sm ${
                                Object.values(parseMemberPerms(m.permissions)).some(Boolean)
                                  ? 'bg-indigo-600 text-white border-indigo-600 hover:bg-indigo-700'
                                  : 'bg-indigo-50 text-indigo-800 border-indigo-200 hover:bg-indigo-100'
                              }`}
                              title="इस सदस्य को Helper / Co-Manager पावर दें या हटाएं"
                            >
                              <span>🛡️</span> पावर दें
                            </button>

                            <button
                              onClick={() => openEditMemberModal(m)}
                              className="px-2 py-1 rounded-lg text-xs font-semibold bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200 transition-colors flex items-center gap-1 shadow-sm"
                              title="नाम व मोबाइल नंबर बदलें (Admin Only)"
                            >
                              <span>✏️</span>
                            </button>

                            <button
                              onClick={() => handleResetPassword(m.id, m.name)}
                              className="px-2 py-1 rounded-lg text-xs font-semibold bg-indigo-50 text-indigo-700 hover:bg-indigo-100 border border-indigo-200 transition-colors flex items-center gap-1 shadow-sm"
                              title="पासवर्ड रीसेट करें"
                            >
                              <span>🔑</span>
                            </button>

                            <button
                              onClick={() => toggleStatus(m.id, m.status)}
                              className={`px-2 py-1 rounded-lg text-xs font-semibold transition-colors ${
                                m.status === 'active'
                                  ? 'bg-green-50 text-green-700 hover:bg-green-100 border border-green-200'
                                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200 border border-gray-300'
                              }`}
                              title="एक्टिव या इन-एक्टिव बदलें"
                            >
                              {m.status === 'active' ? '🟢' : '⚪'}
                            </button>

                            <button
                              onClick={() => handleRemoveMember(m.id, m.name)}
                              className="px-2 py-1 rounded-lg text-xs font-semibold bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200 transition-colors flex items-center gap-1 shadow-sm"
                              title="कमिटी से मेम्बर हटाएं"
                            >
                              <span>🗑️</span>
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Direct Khata / Ledger Modal (Month-wise Add Entry OR Direct Total Override) */}
      {editKhataModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-50 animate-fadeIn">
          <div className="bg-white rounded-3xl p-6 max-w-lg w-full shadow-2xl border border-emerald-300 space-y-4 max-h-[92vh] overflow-y-auto">
            <div className="flex justify-between items-start">
              <div>
                <span className="px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-emerald-100 text-emerald-800 border border-emerald-200">
                  ✏️ सदस्य खाता एडिट (Edit Member Khata)
                </span>
                <h2 className="text-xl font-black text-gray-900 mt-2">
                  {editKhataModal.name}
                </h2>
                <p className="text-xs text-gray-500 font-mono">📱 {editKhataModal.phone}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditKhataModal(null)}
                className="text-gray-400 hover:text-gray-600 text-xl font-bold"
              >
                ✕
              </button>
            </div>

            {/* Modal Tabs */}
            <div className="flex gap-2 border-b border-gray-200 pb-2">
              <button
                type="button"
                onClick={() => setKhataModalTab('add_entry')}
                className={`flex-1 py-2 px-3 rounded-xl text-xs font-extrabold transition-all ${
                  khataModalTab === 'add_entry'
                    ? 'bg-emerald-600 text-white shadow'
                    : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                }`}
              >
                ➕ महीना अनुसार पैसा जोड़ें
              </button>
              <button
                type="button"
                onClick={() => setKhataModalTab('override')}
                className={`flex-1 py-2 px-3 rounded-xl text-xs font-extrabold transition-all ${
                  khataModalTab === 'override'
                    ? 'bg-slate-800 text-white shadow'
                    : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                }`}
              >
                ⚖️ कुल हिसाब बदलें
              </button>
            </div>

            {khataModalTab === 'add_entry' ? (
              <form onSubmit={handleAddKhataEntry} className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1.5">
                    किस चीज़ का पैसा जोड़ रहे हैं? *
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      { id: 'installment', label: '💰 मासिक किश्त', sub: 'उसी माह की किश्त जुड़ेगी' },
                      { id: 'late_fine', label: '⚡ लेट फाइन जमा', sub: 'जुर्माना खाते में जुड़ेगा' },
                      { id: 'repayment', label: '🔄 उठाया वापसी', sub: 'कमिटी वापसी घटेगी' },
                      { id: 'debit', label: '🔴 कमिटी उठाया', sub: 'कुल उठाया में जुड़ेगा' }
                    ].map(opt => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setEntryType(opt.id)}
                        className={`p-2.5 rounded-xl border text-left transition-all ${
                          entryType === opt.id
                            ? 'bg-emerald-50 border-emerald-500 ring-2 ring-emerald-500/30'
                            : 'bg-white border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <div className="text-xs font-extrabold text-slate-900">{opt.label}</div>
                        <div className="text-[10px] text-slate-500 mt-0.5">{opt.sub}</div>
                      </button>
                    ))}
                  </div>
                </div>

                {entryType === 'installment' && (
                  <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-900 font-medium">
                    ✅ <strong>किश्त चुनने पर:</strong> {editKhataModal.name} के <strong>{MONTH_NAMES[entryMonth]} {entryYear}</strong> की किश्त रिकॉर्ड हो जाएगी — Unpaid लिस्ट, पेमेंट हिस्ट्री और मासिक रिपोर्ट सबमें तुरंत जुड़ जाएगी!
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">महीना (Month) *</label>
                    <select
                      className="input text-sm"
                      value={entryMonth}
                      onChange={e => setEntryMonth(parseInt(e.target.value, 10))}
                    >
                      {MONTH_NAMES.slice(1).map((mName, i) => (
                        <option key={i} value={i + 1}>{mName}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">वर्ष (Year) *</label>
                    <select
                      className="input text-sm"
                      value={entryYear}
                      onChange={e => setEntryYear(parseInt(e.target.value, 10))}
                    >
                      {getYearOptions().map(y => (
                        <option key={y} value={y}>{y}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1 flex justify-between">
                    <span>राशि (Amount ₹) *</span>
                    <span className="text-[10px] text-slate-400 font-normal">
                      मौजूदा जमा: ₹{editKhataModal.total_credit || 0}
                    </span>
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="any"
                    required
                    placeholder="e.g. 1000"
                    className="input font-black text-emerald-700 text-lg"
                    value={entryAmount}
                    onChange={e => setEntryAmount(e.target.value)}
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">नोट / विवरण (वैकल्पिक)</label>
                  <input
                    type="text"
                    placeholder="जैसे: कैश से जमा किया / हाथ से दिया"
                    className="input text-sm"
                    value={entryNote}
                    onChange={e => setEntryNote(e.target.value)}
                  />
                </div>

                <div className="flex gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setEditKhataModal(null)}
                    className="flex-1 py-2.5 rounded-xl border border-gray-300 font-bold text-sm text-gray-700 hover:bg-gray-50 transition-all"
                  >
                    रद्द करें
                  </button>
                  <button
                    type="submit"
                    disabled={savingKhata}
                    className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 font-bold text-sm text-white shadow-lg shadow-emerald-600/30 transition-all"
                  >
                    {savingKhata ? 'जोड़ रहे हैं...' : '✅ खाते में जोड़ें'}
                  </button>
                </div>
              </form>
            ) : (
              <>
                <p className="text-xs text-slate-600 bg-slate-50 p-3 rounded-xl border border-slate-200">
                  💡 <strong>नोट:</strong> यहाँ आप सदस्य का कुल जमा (Credit), कुल उठाया (Debit), और लेट फाइन सीधे बदल सकते हैं — और नीचे कारण चुनकर बता सकते हैं कि बदलाव किस चीज़ के लिए किया गया है।
                </p>

                <form onSubmit={handleSaveKhata} className="space-y-3.5">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div className="sm:col-span-1">
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">किस के लिए बदलाव?</label>
                      <select
                        className="input text-xs"
                        value={editAdjustFor}
                        onChange={e => setEditAdjustFor(e.target.value)}
                      >
                        <option value="मासिक किश्त सुधार">मासिक किश्त सुधार</option>
                        <option value="लेट फाइन सुधार">लेट फाइन सुधार</option>
                        <option value="उठाया हिसाब मिलान">उठाया हिसाब मिलान</option>
                        <option value="पुराना बकाया मिलान">पुराना बकाया मिलान</option>
                        <option value="अन्य">अन्य</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">महीना</label>
                      <select
                        className="input text-xs"
                        value={entryMonth}
                        onChange={e => setEntryMonth(parseInt(e.target.value, 10))}
                      >
                        {MONTH_NAMES.slice(1).map((mName, i) => (
                          <option key={i} value={i + 1}>{mName}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">वर्ष</label>
                      <select
                        className="input text-xs"
                        value={entryYear}
                        onChange={e => setEntryYear(parseInt(e.target.value, 10))}
                      >
                        {getYearOptions().map(y => (
                          <option key={y} value={y}>{y}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Credit Input */}
                  <div>
                    <label className="block text-xs font-bold text-emerald-800 uppercase mb-1 flex items-center justify-between">
                      <span>🟢 कुल जमा किया (Total Credit ₹)</span>
                      <span className="text-[10px] text-gray-400 font-normal">पहले था: ₹{editKhataModal.total_credit || 0}</span>
                    </label>
                    <input
                      type="number"
                      min="0"
                      required
                      placeholder="0"
                      className="input font-bold text-emerald-700 text-lg"
                      value={editCredit}
                      onChange={e => setEditCredit(e.target.value)}
                    />
                  </div>

                  {/* Debit Input */}
                  <div>
                    <label className="block text-xs font-bold text-red-800 uppercase mb-1 flex items-center justify-between">
                      <span>🔴 कुल उठाया हुआ (Total Debit ₹)</span>
                      <span className="text-[10px] text-gray-400 font-normal">पहले था: ₹{editKhataModal.total_debit || 0}</span>
                    </label>
                    <input
                      type="number"
                      min="0"
                      required
                      placeholder="0"
                      className="input font-bold text-red-600 text-lg"
                      value={editDebit}
                      onChange={e => setEditDebit(e.target.value)}
                    />
                  </div>

                  {/* Late Fine Input */}
                  <div>
                    <label className="block text-xs font-bold text-amber-800 uppercase mb-1 flex items-center justify-between">
                      <span>⚡ कुल लेट फाइन जमा (Total Late Fine Collected ₹)</span>
                      <span className="text-[10px] text-gray-400 font-normal">पहले था: ₹{editKhataModal.total_late_fine || 0}</span>
                    </label>
                    <input
                      type="number"
                      min="0"
                      required
                      placeholder="0"
                      className="input font-bold text-amber-800 text-lg"
                      value={editLateFine}
                      onChange={e => setEditLateFine(e.target.value)}
                    />
                  </div>

                  {/* Late Fine Due (Bakaya) Input */}
                  <div>
                    <label className="block text-xs font-bold text-rose-800 uppercase mb-1 flex items-center justify-between">
                      <span>⚠️ लेट फाइन बकाया (Late Fine Due ₹)</span>
                      <span className="text-[10px] text-gray-400 font-normal">पहले था: ₹{editKhataModal.late_fine_due || 0}</span>
                    </label>
                    <input
                      type="number"
                      min="0"
                      placeholder="0"
                      className="input font-bold text-rose-700 text-lg"
                      value={editLateFineDue}
                      onChange={e => setEditLateFineDue(e.target.value)}
                    />
                  </div>

                  {/* Note */}
                  <div>
                    <label className="block text-xs font-bold text-gray-700 uppercase mb-1">
                      📝 कारण या टिप्पणी (Reason / Note)
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. कैश से जमा किया / हिसाब मिलान किया"
                      className="input text-sm"
                      value={editNote}
                      onChange={e => setEditNote(e.target.value)}
                    />
                  </div>

                  <div className="flex gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setEditKhataModal(null)}
                      className="flex-1 py-2.5 rounded-xl border border-gray-300 font-bold text-sm text-gray-700 hover:bg-gray-50 transition-all"
                    >
                      रद्द करें (Cancel)
                    </button>
                    <button
                      type="submit"
                      disabled={savingKhata}
                      className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 font-bold text-sm text-white shadow-lg shadow-emerald-600/30 transition-all flex items-center justify-center gap-1.5"
                    >
                      {savingKhata ? 'सेव हो रहा है...' : '💾 खाता सुरक्षित करें'}
                    </button>
                  </div>
                </form>
              </>
            )}
          </div>
        </div>
      )}

      {/* Late Fine Modal for Admin (Add Due OR Waive / Remove) */}
      {fineModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-50 animate-fadeIn">
          <div className="bg-white rounded-3xl p-6 max-w-lg w-full shadow-2xl border border-amber-200 space-y-4">
            
            {/* Modal Header */}
            <div className="flex justify-between items-start">
              <div>
                <span className="px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-amber-100 text-amber-800 border border-amber-200">
                  ⚡ लेट फाइन प्रबंधन (Late Fine Management)
                </span>
                <h2 className="text-xl font-black text-gray-900 mt-2">
                  {fineModal.memberName}
                </h2>
                <div className="flex items-center gap-2 mt-0.5">
                  <p className="text-xs text-gray-500 font-mono">📱 {fineModal.phone}</p>
                  <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${
                    fineModal.currentDue > 0
                      ? 'text-rose-700 bg-rose-50 border-rose-200 animate-pulse'
                      : 'text-emerald-700 bg-emerald-50 border-emerald-200'
                  }`}>
                    {fineModal.currentDue > 0 ? `वर्तमान बकाया: ₹${fineModal.currentDue} Due` : 'कोई बकाया नहीं (₹0)'}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setFineModal(null)}
                className="text-gray-400 hover:text-gray-600 text-xl font-bold"
              >
                ✕
              </button>
            </div>

            {/* Modal Navigation Tabs */}
            <div className="flex border-b border-gray-200 bg-gray-50 rounded-xl p-1 gap-1">
              <button
                type="button"
                onClick={() => setFineModalTab('add')}
                className={`flex-1 py-2 text-xs font-bold rounded-lg transition-all flex items-center justify-center gap-1.5 ${
                  fineModalTab === 'add'
                    ? 'bg-white text-amber-900 shadow-sm border border-amber-200'
                    : 'text-gray-500 hover:text-gray-800'
                }`}
              >
                <span>➕</span> नया फाइन लगाएं (Add Due)
              </button>
              <button
                type="button"
                onClick={() => setFineModalTab('waive')}
                className={`flex-1 py-2 text-xs font-bold rounded-lg transition-all flex items-center justify-center gap-1.5 ${
                  fineModalTab === 'waive'
                    ? 'bg-white text-rose-900 shadow-sm border border-rose-200'
                    : 'text-gray-500 hover:text-gray-800'
                }`}
              >
                <span>🗑️</span> हटाएं / माफ़ करें ({fineModal.currentDue > 0 ? `₹${fineModal.currentDue}` : '₹0'})
              </button>
            </div>

            {/* TAB 1: ADD FINE DUE */}
            {fineModalTab === 'add' && (
              <form onSubmit={handleAddFine} className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-gray-700 uppercase mb-1">
                    💵 लेट फाइन की रकम (Fine Amount in ₹) *
                  </label>
                  <input
                    type="number"
                    min="1"
                    required
                    placeholder="e.g. 50, 100, 200"
                    className="input font-bold text-amber-800 text-lg"
                    value={fineAmount}
                    onChange={e => setFineAmount(e.target.value)}
                    autoFocus
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-gray-700 uppercase mb-1">
                      📅 महीना (Month)
                    </label>
                    <select
                      className="input text-sm"
                      value={fineMonth}
                      onChange={e => setFineMonth(parseInt(e.target.value))}
                    >
                      {MONTH_NAMES.slice(1).map((m, idx) => (
                        <option key={idx + 1} value={idx + 1}>{m}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-700 uppercase mb-1">
                      📅 साल (Year)
                    </label>
                    <select
                      className="input text-sm"
                      value={fineYear}
                      onChange={e => setFineYear(parseInt(e.target.value))}
                    >
                      {getYearOptions().map(y => (
                        <option key={y} value={y}>{y}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 uppercase mb-1">
                    📝 कारण या नोट (Reason / Note)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. 10 तारीख के बाद जमा करने का फाइन"
                    className="input text-sm"
                    value={fineReason}
                    onChange={e => setFineReason(e.target.value)}
                  />
                </div>

                <div className="bg-amber-50 p-3 rounded-xl border border-amber-200 text-xs text-amber-900 leading-relaxed">
                  💡 <strong>नियम:</strong> यह लेट फाइन सदस्य की ID पर <strong>Due (बकाया)</strong> के रूप में जुड़ेगा। आप इसे कभी भी "हटाएं / माफ़ करें" टैब से हटा सकते हैं।
                </div>

                <div className="flex gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setFineModal(null)}
                    className="flex-1 py-2.5 rounded-xl border border-gray-300 font-bold text-sm text-gray-700 hover:bg-gray-50 transition-all"
                  >
                    रद्द करें (Cancel)
                  </button>
                  <button
                    type="submit"
                    disabled={submittingFine}
                    className="flex-1 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 font-bold text-sm text-white shadow-lg shadow-amber-600/30 transition-all flex items-center justify-center gap-1.5"
                  >
                    {submittingFine ? 'जोड़ रहे हैं...' : '⚡ फाइन लगाएं'}
                  </button>
                </div>
              </form>
            )}

            {/* TAB 2: REMOVE / WAIVE DUE FINES */}
            {fineModalTab === 'waive' && (
              <div className="space-y-4">
                <div className="bg-rose-50 border border-rose-200 p-3.5 rounded-2xl flex items-center justify-between">
                  <div>
                    <span className="text-xs font-bold text-rose-800 uppercase block">कुल बकाया लेट फाइन (Total Due)</span>
                    <span className="text-2xl font-black text-rose-700">₹ {fineModal.currentDue || 0}</span>
                  </div>
                  {fineModal.currentDue > 0 && (
                    <button
                      type="button"
                      onClick={handleWaiveAllFines}
                      disabled={actionFineLoading}
                      className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white text-xs font-black rounded-xl shadow-md transition-all flex items-center gap-1"
                    >
                      <span>✨</span> सभी माफ़ करें (Reset to ₹0)
                    </button>
                  )}
                </div>

                {loadingFines ? (
                  <div className="text-center py-6 text-gray-500 text-xs">
                    फाइन रिकॉर्ड लोड हो रहे हैं...
                  </div>
                ) : (
                  <div>
                    <h3 className="text-xs font-bold text-gray-700 uppercase tracking-wider mb-2">
                      बकाया लेट फाइन की सूची:
                    </h3>

                    {memberFines.filter(f => f.status === 'unpaid').length === 0 ? (
                      <div className="p-4 bg-emerald-50 rounded-2xl border border-emerald-200 text-center text-xs text-emerald-800 font-medium space-y-2">
                        <p className="text-lg">✅</p>
                        <p className="font-bold">इस सदस्य पर कोई सक्रिय लेट फाइन बकाया नहीं है।</p>
                        {fineModal.currentDue > 0 && (
                          <div className="pt-2">
                            <p className="text-slate-600 text-[11px] mb-2">
                              (खाते में कस्टम बकाया ₹{fineModal.currentDue} दर्ज है, इसे 0 करने के लिए नीचे बटन दबाएं)
                            </p>
                            <button
                              type="button"
                              onClick={handleWaiveAllFines}
                              disabled={actionFineLoading}
                              className="px-3 py-1.5 bg-emerald-700 text-white text-xs font-bold rounded-lg shadow-sm"
                            >
                              बकाया ₹0 करें
                            </button>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                        {memberFines.filter(f => f.status === 'unpaid').map(fine => (
                          <div
                            key={fine.id}
                            className="p-3 bg-white border border-rose-200 rounded-xl flex items-center justify-between gap-2 shadow-sm hover:border-rose-300 transition-all"
                          >
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="font-black text-rose-700 text-base">₹{fine.amount}</span>
                                <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-rose-100 text-rose-800">
                                  {MONTH_NAMES[fine.month]} {fine.year}
                                </span>
                              </div>
                              <p className="text-xs text-gray-600 mt-0.5">
                                📝 {fine.reason || 'लेट फाइन'}
                              </p>
                              <span className="text-[10px] text-gray-400">
                                लगाया: {fine.created_at ? new Date(fine.created_at).toLocaleDateString() : 'पूर्व'}
                              </span>
                            </div>

                            <button
                              type="button"
                              onClick={() => handleWaiveSingleFine(fine.id, fine.amount)}
                              disabled={actionFineLoading}
                              className="px-2.5 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 hover:text-rose-900 border border-rose-300 text-xs font-bold rounded-lg transition-colors flex items-center gap-1 shrink-0"
                              title="यह लेट फाइन हटाएं"
                            >
                              <span>🗑️</span> हटाएं
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <div className="flex pt-2">
                  <button
                    type="button"
                    onClick={() => setFineModal(null)}
                    className="w-full py-2.5 rounded-xl border border-gray-300 font-bold text-sm text-gray-700 hover:bg-gray-50 transition-all"
                  >
                    बंद करें (Close)
                  </button>
                </div>
              </div>
            )}

          </div>
        </div>
      )}
      {/* Edit Member Details Modal (Admin Only) */}
      {editMemberModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-50 animate-fadeIn">
          <div className="bg-white rounded-3xl p-6 max-w-md w-full shadow-2xl border border-slate-100 space-y-4">
            <div className="flex justify-between items-start">
              <div>
                <span className="px-3 py-1 rounded-full text-[10px] font-extrabold uppercase tracking-widest bg-blue-100 text-blue-900 border border-blue-200">
                  👑 ADMIN CONTROL
                </span>
                <h2 className="text-xl font-black text-slate-900 mt-1">
                  सदस्य का विवरण बदलें (Edit Member)
                </h2>
                <p className="text-xs text-slate-500">
                  सदस्य का नाम और मोबाइल नंबर केवल एडमिन बदल सकते हैं
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditMemberModal(null)}
                className="text-slate-400 hover:text-slate-600 text-xl font-bold"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveMemberDetails} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  👤 सदस्य का नाम (Full Name) *
                </label>
                <input
                  type="text"
                  required
                  className="input font-semibold"
                  placeholder="उदा. Md Nejam Ansari"
                  value={editMemberName}
                  onChange={e => setEditMemberName(e.target.value)}
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  📱 मोबाइल नंबर (Mobile Number) *
                </label>
                <input
                  type="tel"
                  required
                  className="input font-mono font-semibold"
                  placeholder="10 अंकों का मोबाइल नंबर"
                  value={editMemberPhone}
                  onChange={e => setEditMemberPhone(e.target.value)}
                />
                <p className="text-[11px] text-amber-700 font-medium mt-1">
                  ⚠️ मोबाइल नंबर बदलते ही सदस्य को नए नंबर से लॉगिन करना होगा।
                </p>
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditMemberModal(null)}
                  className="flex-1 py-3 rounded-xl border border-gray-300 font-bold text-sm text-gray-700 hover:bg-gray-50 transition-all"
                >
                  रद्द करें (Cancel)
                </button>
                <button
                  type="submit"
                  disabled={savingMemberDetails}
                  className="flex-1 py-3 bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm rounded-xl shadow-md transition-all disabled:opacity-50"
                >
                  {savingMemberDetails ? '⏳ सेव हो रहा है...' : '💾 विवरण सेव करें'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Co-Manager / Helper Permissions Modal (Main Admin Only) */}
      {permModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-50 animate-fadeIn">
          <div className="bg-white rounded-3xl p-6 max-w-lg w-full shadow-2xl border-2 border-indigo-200 space-y-4 max-h-[92vh] overflow-y-auto">
            <div className="flex justify-between items-start">
              <div>
                <span className="px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-indigo-100 text-indigo-800 border border-indigo-200">
                  🛡️ हेल्पर / Co-Manager पावर दें
                </span>
                <h2 className="text-xl font-black text-gray-900 mt-2">{permModal.name}</h2>
                <p className="text-xs text-gray-500 font-mono">📱 {permModal.phone}</p>
              </div>
              <button
                type="button"
                onClick={() => setPermModal(null)}
                className="text-gray-400 hover:text-gray-600 text-xl font-bold"
              >
                ✕
              </button>
            </div>

            <div className="p-3 bg-indigo-50/70 border border-indigo-200 rounded-xl text-xs text-indigo-950 space-y-1">
              <div><strong>🔒 सुरक्षा नियम:</strong> आप जो विकल्प चालू करेंगे, यह सदस्य सिर्फ वही काम कर पाएगा।</div>
              <div className="text-[11px] text-indigo-800">
                मेम्बर डिलीट करना, विनर चुनना, पूरा हिसाब बदलना, UPI QR/सेटिंग्स और बैकअप सिर्फ Main Admin के पास ही रहेंगे।
              </div>
            </div>

            <form onSubmit={handleSavePermissions} className="space-y-3">
              {HELPER_PERMISSIONS.map((p) => {
                const enabled = Boolean(permValues[p.key])
                return (
                  <label
                    key={p.key}
                    className={`flex items-start gap-3 p-3 rounded-2xl border cursor-pointer transition-all ${
                      enabled
                        ? 'bg-indigo-50 border-indigo-400 ring-1 ring-indigo-400/40'
                        : 'bg-slate-50 border-slate-200 hover:bg-white'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={enabled}
                      onChange={(e) => setPermValues(prev => ({ ...prev, [p.key]: e.target.checked }))}
                      className="mt-1 w-4 h-4 accent-indigo-600"
                    />
                    <div className="space-y-0.5">
                      <div className="text-xs sm:text-sm font-extrabold text-slate-900">{p.label}</div>
                      <div className="text-[11px] text-slate-600">{p.desc}</div>
                    </div>
                  </label>
                )
              })}

              <div className="flex flex-wrap gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPermValues(parseMemberPerms(null))}
                  className="px-3 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold text-xs"
                >
                  सभी पावर हटाएं
                </button>
                <button
                  type="button"
                  onClick={() => setPermModal(null)}
                  className="flex-1 py-2.5 rounded-xl border border-gray-300 font-bold text-sm text-gray-700 hover:bg-gray-50"
                >
                  रद्द करें
                </button>
                <button
                  type="submit"
                  disabled={savingPerms}
                  className="flex-1 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 font-bold text-sm text-white shadow-lg shadow-indigo-600/30 disabled:opacity-50"
                >
                  {savingPerms ? 'सेव हो रहा है...' : '🛡️ पावर सेव करें'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}