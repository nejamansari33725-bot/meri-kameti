import { downloadPaymentReceiptPng } from '../utils/receiptGenerator'

const MONTH_NAMES = ['', 'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December']

export default function ReceiptPreviewModal({ payment, memberName, memberPhone, onClose }) {
  if (!payment) return null

  const amt = parseFloat(payment.amount) || 0
  const fine = parseFloat(payment.late_fine) || 0
  const rep = parseFloat(payment.repayment_amount) || 0
  const total = amt + fine + rep
  const receiptNo = `AC-${String(payment.id || 0).padStart(5, '0')}`
  const approvedDate = new Date(payment.reviewed_at || payment.submitted_at || Date.now()).toLocaleDateString('en-IN')

  return (
    <div
      className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-3xl shadow-2xl max-w-md w-full overflow-hidden border border-slate-200"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-gradient-to-r from-emerald-800 to-teal-700 text-white p-5 flex items-center justify-between">
          <div>
            <div className="text-xl font-black tracking-tight">APNA CLUB</div>
            <div className="text-xs text-emerald-100">डिजिटल पेमेंट रसीद • #{receiptNo}</div>
          </div>
          <span className="bg-emerald-500 text-white text-xs font-black px-3 py-1 rounded-full border border-emerald-300">
            PAID ✓ स्वीकृत
          </span>
        </div>

        <div className="p-5 space-y-4">
          <div className="bg-slate-50 rounded-2xl p-3.5 border border-slate-200/80">
            <div className="text-[10px] font-bold text-slate-400 uppercase">सदस्य विवरण</div>
            <div className="text-lg font-black text-slate-900 mt-0.5">{memberName || 'Member'}</div>
            <div className="text-xs text-slate-600 mt-0.5">
              📱 {memberPhone || '-'} • 📅 {MONTH_NAMES[payment.month] || payment.month} {payment.year} • स्वीकृति: {approvedDate}
            </div>
          </div>

          <div className="space-y-2 text-sm divide-y divide-slate-100">
            <div className="flex justify-between py-1">
              <span className="text-slate-600">मासिक किश्त (Installment)</span>
              <span className="font-bold text-slate-900">₹ {amt.toLocaleString('en-IN')}</span>
            </div>
            <div className="flex justify-between py-1">
              <span className="text-slate-600">लेट फाइन (Late Fine)</span>
              <span className="font-bold text-amber-700">₹ {fine.toLocaleString('en-IN')}</span>
            </div>
            <div className="flex justify-between py-1">
              <span className="text-slate-600">उठाया वापसी (Repayment)</span>
              <span className="font-bold text-indigo-700">₹ {rep.toLocaleString('en-IN')}</span>
            </div>
            <div className="flex justify-between py-1">
              <span className="text-slate-600">UTR / Reference No.</span>
              <span className="font-mono text-xs font-bold text-slate-700">{payment.reference_no || '—'}</span>
            </div>
          </div>

          <div className="bg-emerald-50 border border-emerald-300 rounded-2xl p-3.5 flex items-center justify-between">
            <span className="font-bold text-emerald-900 text-sm">कुल भुगतान (Total Paid)</span>
            <span className="text-2xl font-black text-emerald-700">₹ {total.toLocaleString('en-IN')}</span>
          </div>

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={() => downloadPaymentReceiptPng({ payment, memberName, memberPhone })}
              className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs sm:text-sm py-2.5 px-3 rounded-xl shadow flex items-center justify-center gap-1.5"
            >
              <span>📥</span> रसीद डाउनलोड (PNG)
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs sm:text-sm"
            >
              बंद करें
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
