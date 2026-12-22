import { useEffect, useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import api, { getImageUrl } from '../api/axios'
import { useAuth } from '../context/AuthContext'

export default function CommitteeExpenses() {
  const { user, hasPermission } = useAuth()
  const isAdmin = user?.role === 'admin'
  const canAddExpense = isAdmin || hasPermission('can_add_expenses')

  const [expenses, setExpenses] = useState([])
  const [totalExpense, setTotalExpense] = useState(0)
  const [summary, setSummary] = useState(null)
  const [loading, setLoading] = useState(true)

  const [search, setSearch] = useState('')
  const [monthFilter, setMonthFilter] = useState('')
  const [previewImage, setPreviewImage] = useState(null)

  // Admin add/edit modal state
  const [showForm, setShowForm] = useState(false)
  const [editingExpense, setEditingExpense] = useState(null)
  const [title, setTitle] = useState('')
  const [amount, setAmount] = useState('')
  const [expenseDate, setExpenseDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [note, setNote] = useState('')
  const [receiptFile, setReceiptFile] = useState(null)
  const [removeReceipt, setRemoveReceipt] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  const loadData = async () => {
    setLoading(true)
    try {
      const [expRes, sumRes] = await Promise.all([
        api.get('/expenses'),
        api.get('/committee/summary')
      ])
      setExpenses(expRes.data?.data?.expenses || [])
      setTotalExpense(expRes.data?.data?.totalExpense || 0)
      setSummary(sumRes.data?.data || null)
    } catch (err) {
      toast.error(err.response?.data?.error || 'खर्च डेटा लोड करने में दिक्कत आई।')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [])

  const openAddForm = () => {
    setEditingExpense(null)
    setTitle('')
    setAmount('')
    setExpenseDate(new Date().toISOString().slice(0, 10))
    setNote('')
    setReceiptFile(null)
    setRemoveReceipt(false)
    setShowForm(true)
  }

  const openEditForm = (exp) => {
    setEditingExpense(exp)
    setTitle(exp.title || '')
    setAmount(String(exp.amount || ''))
    setExpenseDate(exp.expense_date || new Date().toISOString().slice(0, 10))
    setNote(exp.note || '')
    setReceiptFile(null)
    setRemoveReceipt(false)
    setShowForm(true)
  }

    const handleSubmit = async (e) => {
    e.preventDefault()
    if (!canAddExpense || (editingExpense && !isAdmin)) return

    const cleanTitle = title.trim()
    const numAmount = parseFloat(amount)
    if (!cleanTitle) {
      toast.error('कृपया खर्च का नाम / विवरण लिखें।')
      return
    }
    if (!Number.isFinite(numAmount) || numAmount <= 0) {
      toast.error('कृपया सही रकम (₹) डालें जो 0 से ज़्यादा हो।')
      return
    }

    setSubmitting(true)
    try {
      const fd = new FormData()
      fd.append('title', cleanTitle)
      fd.append('amount', String(numAmount))
      fd.append('expense_date', expenseDate || new Date().toISOString().slice(0, 10))
      fd.append('note', note.trim())
      if (receiptFile) {
        fd.append('receipt', receiptFile)
      }
      if (editingExpense && removeReceipt) {
        fd.append('remove_receipt', 'true')
      }

      if (editingExpense) {
        const res = await api.put(`/expenses/${editingExpense.id}`, fd, {
          headers: { 'Content-Type': 'multipart/form-data' }
        })
        toast.success(res.data?.message || 'कमिटी खर्च अपडेट हो गया! ✅')
      } else {
        const res = await api.post('/expenses', fd, {
          headers: { 'Content-Type': 'multipart/form-data' }
        })
        toast.success(res.data?.message || 'कमिटी खर्च जुड़ गया और सभी सदस्यों को सूचना भेज दी गई! ✅')
      }

      setShowForm(false)
      setEditingExpense(null)
      await loadData()
    } catch (err) {
      toast.error(err.response?.data?.error || 'खर्च सेव करने में समस्या आई।')
    } finally {
      setSubmitting(false)
    }
  }

  const handleDelete = async (exp) => {
    if (!isAdmin) return
    if (!window.confirm(`क्या आप वाकई "${exp.title}" (₹${exp.amount}) खर्च को हटाना चाहते हैं? हटाने पर यह राशि कमिटी के नेट बैलेंस में वापस जुड़ जाएगी।`)) {
      return
    }
    try {
      const res = await api.delete(`/expenses/${exp.id}`)
      toast.success(res.data?.message || 'खर्च हटा दिया गया।')
      await loadData()
    } catch (err) {
      toast.error(err.response?.data?.error || 'खर्च हटाने में समस्या आई।')
    }
  }

  const filteredExpenses = useMemo(() => {
    return expenses.filter((exp) => {
      const matchesMonth = !monthFilter || (exp.expense_date || '').startsWith(monthFilter)
      const q = search.trim().toLowerCase()
      const matchesSearch =
        !q ||
        (exp.title || '').toLowerCase().includes(q) ||
        (exp.note || '').toLowerCase().includes(q)
      return matchesMonth && matchesSearch
    })
  }, [expenses, search, monthFilter])

  const filteredTotal = useMemo(() => {
    return filteredExpenses.reduce((sum, e) => sum + (parseFloat(e.amount) || 0), 0)
  }, [filteredExpenses])

  if (loading) {
    return (
      <div className="flex justify-center items-center h-64">
        <div className="animate-spin rounded-full h-12 w-12 border-4 border-primary-600 border-t-transparent"></div>
      </div>
    )
  }

  return (
    <div className="max-w-6xl mx-auto px-4 py-6 space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black text-slate-900 flex items-center gap-2">
            <span>💸</span> कमिटी खर्च / Committee Expenses
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            कमिटी के कामों (चाय-नाश्ता, रजिस्टर, टेंट आदि) में लगे खर्च का पूरा हिसाब — नेट बैलेंस से सीधा घटता है।
          </p>
        </div>

        {canAddExpense ? (
          <button
            onClick={openAddForm}
            className="bg-rose-600 hover:bg-rose-700 text-white font-bold px-4 py-2.5 rounded-xl shadow-md shadow-rose-600/20 flex items-center gap-2 transition-all text-sm"
          >
            <span>➕</span> नया कमिटी खर्च जोड़ें
          </button>
        ) : (
          <span className="inline-flex items-center gap-1.5 bg-slate-100 text-slate-700 border border-slate-200 px-3 py-1.5 rounded-xl text-xs font-semibold">
            👁️ सिर्फ देखने के लिए (सिर्फ एडमिन जोड़ सकते हैं)
          </span>
        )}
      </div>

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="card bg-gradient-to-br from-rose-50 to-orange-50 border-rose-200">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-rose-900 uppercase tracking-wider">कुल कमिटी खर्च</span>
            <span className="text-xl">💸</span>
          </div>
          <div className="text-2xl sm:text-3xl font-black text-rose-700 mt-2">
            ₹ {totalExpense.toLocaleString('en-IN')}
          </div>
          <p className="text-xs text-rose-600 mt-1">
            कुल {expenses.length} खर्च दर्ज
          </p>
        </div>

        <div className="card bg-gradient-to-br from-indigo-50 to-blue-50 border-indigo-200">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-indigo-900 uppercase tracking-wider">तिजोरी शेष (Net Balance)</span>
            <span className="text-xl">💼</span>
          </div>
          <div className="text-2xl sm:text-3xl font-black text-indigo-700 mt-2">
            ₹ {(summary?.overallNetBalance ?? 0).toLocaleString('en-IN')}
          </div>
          <p className="text-xs text-indigo-600 mt-1">
            (जमा + लेट फाइन) - (उठाया + खर्च)
          </p>
        </div>

        <div className="card bg-gradient-to-br from-emerald-50 to-teal-50 border-emerald-200">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-emerald-900 uppercase tracking-wider">कुल जमा (Credit)</span>
            <span className="text-xl">🟢</span>
          </div>
          <div className="text-2xl sm:text-3xl font-black text-emerald-700 mt-2">
            ₹ {(summary?.overallTotalCredit ?? 0).toLocaleString('en-IN')}
          </div>
          <p className="text-xs text-emerald-600 mt-1">
            कमिटी में आया कुल पैसा
          </p>
        </div>
      </div>

      {/* Filters */}
      <div className="card flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="flex-1 flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="खर्च खोजें (नाम या नोट से)..."
            className="input flex-1"
          />
          <input
            type="month"
            value={monthFilter}
            onChange={(e) => setMonthFilter(e.target.value)}
            className="input sm:w-48"
          />
          {(search || monthFilter) && (
            <button
              type="button"
              onClick={() => { setSearch(''); setMonthFilter('') }}
              className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
            >
              साफ़ करें ✕
            </button>
          )}
        </div>
        {(search || monthFilter) && (
          <div className="text-xs font-bold text-rose-700 bg-rose-50 border border-rose-200 px-3 py-2 rounded-xl">
            फ़िल्टर योग: ₹ {filteredTotal.toLocaleString('en-IN')} ({filteredExpenses.length})
          </div>
        )}
      </div>

      {/* Expenses List */}
      <div className="card">
        {filteredExpenses.length === 0 ? (
          <div className="text-center py-12 space-y-2">
            <div className="text-4xl">🧾</div>
            <p className="text-slate-600 font-semibold">अभी तक कोई कमिटी खर्च दर्ज नहीं हुआ है।</p>
            {canAddExpense && (
              <button
                onClick={openAddForm}
                className="mt-2 inline-flex items-center gap-1.5 text-sm font-bold text-rose-600 hover:underline"
              >
                ➕ पहला कमिटी खर्च जोड़ें
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredExpenses.map((exp) => (
              <div
                key={exp.id}
                className="py-4 px-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 rounded-xl transition-colors"
              >
                <div className="flex items-start gap-3">
                  <div className="w-11 h-11 rounded-2xl bg-rose-100 text-rose-700 flex items-center justify-center text-xl shrink-0">
                    💸
                  </div>
                  <div className="space-y-0.5">
                    <div className="font-bold text-slate-900 text-base flex flex-wrap items-center gap-2">
                      <span>{exp.title}</span>
                      <span className="text-[11px] font-semibold bg-slate-100 text-slate-600 px-2 py-0.5 rounded-full">
                        📅 {exp.expense_date}
                      </span>
                    </div>
                    {exp.note && (
                      <p className="text-xs text-slate-600">📝 {exp.note}</p>
                    )}
                    <p className="text-[11px] text-slate-400">
                      दर्ज किया: {exp.created_by_name || 'Admin'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-3 pl-14 sm:pl-0">
                  {exp.receipt_path && (
                    <button
                      type="button"
                      onClick={() => setPreviewImage(getImageUrl(exp.receipt_path))}
                      className="text-xs font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 px-2.5 py-1.5 rounded-lg flex items-center gap-1"
                    >
                      🧾 बिल देखें
                    </button>
                  )}

                  <div className="text-right">
                    <div className="text-lg font-black text-rose-600">
                      - ₹ {Number(exp.amount || 0).toLocaleString('en-IN')}
                    </div>
                  </div>

                  {isAdmin && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEditForm(exp)}
                        className="p-2 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-700 text-xs font-bold border border-amber-200"
                        title="बदलें / Edit"
                      >
                        ✏️
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(exp)}
                        className="p-2 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold border border-rose-200"
                        title="हटाएं / Delete"
                      >
                        🗑️
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Admin / Expense-Helper Add Modal (Only Main Admin can edit) */}
      {((editingExpense && isAdmin) || (!editingExpense && canAddExpense)) && showForm && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center border-b border-slate-100 pb-3">
              <h2 className="text-lg font-black text-slate-900">
                {editingExpense ? '✏️ कमिटी खर्च बदलें' : '➕ नया कमिटी खर्च जोड़ें'}
              </h2>
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="text-slate-400 hover:text-slate-700 text-xl font-bold"
              >
                ✕
              </button>
            </div>

            {!editingExpense && (
              <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-xl p-3 text-xs font-medium">
                🔔 खर्च जोड़ते ही यह कमिटी के नेट बैलेंस से घट जाएगा और सभी सक्रिय सदस्यों को नोटिफिकेशन चला जाएगा।
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  खर्च किस चीज़ के लिए हुआ? *
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="जैसे: रजिस्टर और पेन, चाय-नाश्ता, टेंट किराया..."
                  className="input"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    रकम (₹) *
                  </label>
                  <input
                    type="number"
                    required
                    min="1"
                    step="any"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="500"
                    className="input"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    तारीख / Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={expenseDate}
                    onChange={(e) => setExpenseDate(e.target.value)}
                    className="input"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  नोट / विवरण (वैकल्पिक)
                </label>
                <textarea
                  rows="2"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="कोई अतिरिक्त जानकारी हो तो लिखें..."
                  className="input"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  बिल / रसीद की फ़ोटो (वैकल्पिक)
                </label>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => {
                    setReceiptFile(e.target.files?.[0] || null)
                    if (e.target.files?.[0]) setRemoveReceipt(false)
                  }}
                  className="block w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-bold file:bg-slate-100 file:text-slate-700 hover:file:bg-slate-200"
                />
                {editingExpense?.receipt_path && !receiptFile && (
                  <label className="flex items-center gap-2 text-xs text-rose-600 font-semibold mt-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={removeReceipt}
                      onChange={(e) => setRemoveReceipt(e.target.checked)}
                    />
                    पुरानी रसीद फ़ोटो हटाएं
                  </label>
                )}
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowForm(false)}
                  className="flex-1 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-sm"
                >
                  रद्द करें
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-sm disabled:opacity-50"
                >
                  {submitting ? 'सेव हो रहा है...' : editingExpense ? 'अपडेट करें' : 'खर्च जोड़ें ✅'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Receipt Image Preview Modal */}
      {previewImage && (
        <div
          className="fixed inset-0 bg-black/75 z-50 flex items-center justify-center p-4"
          onClick={() => setPreviewImage(null)}
        >
          <div className="bg-white rounded-2xl p-3 max-w-lg w-full relative" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setPreviewImage(null)}
              className="absolute top-3 right-3 bg-slate-900/80 text-white w-8 h-8 rounded-full font-bold text-sm"
            >
              ✕
            </button>
            <img
              src={previewImage}
              alt="Expense Receipt"
              className="w-full max-h-[75vh] object-contain rounded-xl"
            />
          </div>
        </div>
      )}
    </div>
  )
}
