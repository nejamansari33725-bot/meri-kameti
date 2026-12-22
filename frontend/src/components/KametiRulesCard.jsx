import { Link } from 'react-router-dom'

export default function KametiRulesCard({ summary, isAdmin = false }) {
  if (!summary) return null

  const rules = summary.rules || {}
  const completedRounds = Number(summary.completedRounds || 0)
  const totalMonths = Number(rules.total_months) > 0
    ? Number(rules.total_months)
    : Number(summary.totalMembers || 0)

  const progressPct = totalMonths > 0
    ? Math.min(100, Math.round((completedRounds / totalMonths) * 100))
    : 0

  const monthlyAmount = Number(rules.monthly_amount || 0)
  const dueDay = Number(rules.due_day || 0)
  const defaultFine = Number(rules.default_late_fine || 0)
  const rulesNote = (rules.rules_note || '').trim()

  return (
    <div className="card border border-emerald-200/80 bg-gradient-to-br from-white via-emerald-50/30 to-teal-50/40 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm sm:text-base font-extrabold text-slate-900 flex items-center gap-2">
            <span>📜</span> कमिटी नियम व प्रगति / Rules & Progress
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            कमिटी के राउंड, किश्त की अंतिम तारीख और जुर्माने का विवरण
          </p>
        </div>

        {isAdmin && (
          <Link
            to="/admin/settings"
            className="text-xs font-bold text-emerald-700 hover:text-emerald-900 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 px-3 py-1.5 rounded-xl transition-all"
          >
            ⚙️ नियम बदलें
          </Link>
        )}
      </div>

      {/* Progress Bar */}
      {totalMonths > 0 && (
        <div className="bg-white/90 rounded-2xl p-3.5 border border-emerald-100 space-y-2">
          <div className="flex items-center justify-between text-xs font-bold">
            <span className="text-slate-700">
              🏆 कमिटी राउंड प्रगति: <span className="text-emerald-700">{completedRounds} / {totalMonths} माह पूरे</span>
            </span>
            <span className="text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
              {progressPct}%
            </span>
          </div>
          <div className="w-full h-3 bg-slate-100 rounded-full overflow-hidden border border-slate-200/60">
            <div
              className="h-full bg-gradient-to-r from-emerald-500 to-teal-500 rounded-full transition-all duration-700"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <p className="text-[11px] text-slate-500">
            {completedRounds >= totalMonths
              ? '🎉 सभी निर्धारित राउंड पूरे हो चुके हैं!'
              : `अभी ${Math.max(0, totalMonths - completedRounds)} राउंड शेष हैं`}
          </p>
        </div>
      )}

      {/* Rule Pills */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
        <div className="p-3 rounded-xl bg-white border border-slate-200/80 flex items-center gap-2.5">
          <span className="text-xl">💰</span>
          <div>
            <div className="text-[10px] font-bold text-slate-500 uppercase">मासिक किश्त</div>
            <div className="font-extrabold text-slate-900 text-sm">
              {monthlyAmount > 0 ? `₹ ${monthlyAmount.toLocaleString('en-IN')} / माह` : 'तय किश्त अनुसार'}
            </div>
          </div>
        </div>

        <div className="p-3 rounded-xl bg-white border border-slate-200/80 flex items-center gap-2.5">
          <span className="text-xl">📅</span>
          <div>
            <div className="text-[10px] font-bold text-slate-500 uppercase">अंतिम तारीख (Due Date)</div>
            <div className="font-extrabold text-slate-900 text-sm">
              {dueDay > 0 ? `हर माह की ${dueDay} तारीख` : 'समय पर जमा करें'}
            </div>
          </div>
        </div>

        <div className="p-3 rounded-xl bg-white border border-slate-200/80 flex items-center gap-2.5">
          <span className="text-xl">⚡</span>
          <div>
            <div className="text-[10px] font-bold text-slate-500 uppercase">लेट फाइन नियम</div>
            <div className="font-extrabold text-amber-700 text-sm">
              {defaultFine > 0 ? `₹ ${defaultFine.toLocaleString('en-IN')} लेट जुर्माना` : 'एडमिन अनुसार'}
            </div>
          </div>
        </div>
      </div>

      {rulesNote && (
        <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200 text-xs text-amber-950 font-medium">
          📌 <strong>नोट:</strong> {rulesNote}
        </div>
      )}
    </div>
  )
}
