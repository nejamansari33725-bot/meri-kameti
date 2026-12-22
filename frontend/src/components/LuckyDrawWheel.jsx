import { useEffect, useMemo, useState } from 'react'

const SLICE_COLORS = [
  '#059669', '#0284c7', '#d97706', '#7c3aed',
  '#db2777', '#0d9488', '#ea580c', '#4f46e5',
  '#16a34a', '#e11d48', '#2563eb', '#ca8a04'
]

function polarToCartesian(cx, cy, r, angleDeg) {
  const rad = ((angleDeg - 90) * Math.PI) / 180
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad)
  }
}

function buildSlicePath(cx, cy, r, startDeg, endDeg) {
  const start = polarToCartesian(cx, cy, r, endDeg)
  const end = polarToCartesian(cx, cy, r, startDeg)
  const largeArc = endDeg - startDeg <= 180 ? '0' : '1'
  return `M ${cx} ${cy} L ${start.x} ${start.y} A ${r} ${r} 0 ${largeArc} 0 ${end.x} ${end.y} Z`
}

function secureRandomIndex(max) {
  if (max <= 1) return 0
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    const arr = new Uint32Array(1)
    window.crypto.getRandomValues(arr)
    return arr[0] % max
  }
  return Math.floor(Math.random() * max)
}

export default function LuckyDrawWheel({
  allMembers = [],
  monthName = '',
  year = '',
  payoutDisplay = '',
  saving = false,
  onConfirmWinner
}) {
  const [onlyNotWonYet, setOnlyNotWonYet] = useState(true)
  const [onlyPaidThisMonth, setOnlyPaidThisMonth] = useState(false)
  const [rotation, setRotation] = useState(0)
  const [spinning, setSpinning] = useState(false)
  const [pickedWinner, setPickedWinner] = useState(null)

  useEffect(() => {
    if (!spinning) {
      setPickedWinner(null)
    }
  }, [monthName, year, allMembers])

  const candidates = useMemo(() => {
    return allMembers.filter((m) => {
      if (onlyNotWonYet && Number(m.previous_wins || 0) > 0) return false
      if (onlyPaidThisMonth && parseFloat(m.amount || 0) <= 0) return false
      return true
    })
  }, [allMembers, onlyNotWonYet, onlyPaidThisMonth])

  const handleSpin = () => {
    if (spinning || candidates.length === 0) return
    setPickedWinner(null)
    setSpinning(true)

    const winnerIdx = secureRandomIndex(candidates.length)
    const winner = candidates[winnerIdx]
    const sliceAngle = 360 / candidates.length
    const centerDeg = (winnerIdx + 0.5) * sliceAngle
    const desiredMod = (360 - (centerDeg % 360)) % 360
    const currentMod = ((rotation % 360) + 360) % 360
    const deltaToTarget = (desiredMod - currentMod + 360) % 360
    const safeJitter = candidates.length > 1
      ? (Math.random() - 0.5) * sliceAngle * 0.45
      : 0

    const nextRotation = rotation + 6 * 360 + deltaToTarget + safeJitter
    setRotation(nextRotation)

    setTimeout(() => {
      setSpinning(false)
      setPickedWinner(winner)
    }, 4600)
  }

  return (
    <div className="card border-2 border-indigo-200 bg-gradient-to-br from-indigo-50/50 via-white to-amber-50/40 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg sm:text-xl font-black text-indigo-950 flex items-center gap-2">
            <span>🎡</span> डिजिटल पर्ची / लकी ड्रॉ व्हील (Lucky Draw Wheel)
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            {monthName} {year} के लिए सबके सामने निष्पक्ष पर्ची / स्पिन से विनर चुनें
          </p>
        </div>

        <div className="flex flex-wrap gap-2 text-xs">
          <label className="inline-flex items-center gap-1.5 bg-white border border-slate-200 px-3 py-1.5 rounded-xl font-semibold text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={onlyNotWonYet}
              disabled={spinning}
              onChange={(e) => {
                setOnlyNotWonYet(e.target.checked)
                setPickedWinner(null)
              }}
            />
            सिर्फ जिन्हें अभी कमिटी नहीं मिली ({allMembers.filter(m => Number(m.previous_wins || 0) === 0).length})
          </label>
          <label className="inline-flex items-center gap-1.5 bg-white border border-slate-200 px-3 py-1.5 rounded-xl font-semibold text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={onlyPaidThisMonth}
              disabled={spinning}
              onChange={(e) => {
                setOnlyPaidThisMonth(e.target.checked)
                setPickedWinner(null)
              }}
            />
            सिर्फ इस माह किश्त जमा वाले
          </label>
        </div>
      </div>

      {candidates.length === 0 ? (
        <div className="text-center py-8 bg-white/80 rounded-2xl border border-dashed border-slate-300">
          <p className="text-sm font-bold text-slate-700">इन फ़िल्टर में कोई पात्र सदस्य नहीं बचा है।</p>
          <p className="text-xs text-slate-500 mt-1">ऊपर का फ़िल्टर बदलकर सभी सदस्यों को शामिल करें।</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-center">
          {/* Wheel Graphic */}
          <div className="flex flex-col items-center justify-center">
            <div className="relative w-72 h-72 sm:w-80 sm:h-80 flex items-center justify-center">
              {/* Top Pointer */}
              <div
                className="absolute -top-3 left-1/2 -translate-x-1/2 z-20 drop-shadow-md"
                aria-hidden="true"
              >
                <div className="w-0 h-0 border-l-[14px] border-r-[14px] border-t-[24px] border-l-transparent border-r-transparent border-t-rose-600"></div>
              </div>

              {/* Rotating SVG Wheel */}
              <div
                className="w-full h-full rounded-full shadow-2xl border-4 border-slate-900 bg-white overflow-hidden"
                style={{
                  transform: `rotate(${rotation}deg)`,
                  transition: spinning ? 'transform 4.5s cubic-bezier(0.12, 0.85, 0.14, 1)' : 'none'
                }}
              >
                <svg viewBox="0 0 360 360" className="w-full h-full">
                  {candidates.length === 1 ? (
                    <g>
                      <circle cx="180" cy="180" r="176" fill={SLICE_COLORS[0]} />
                      <text
                        x="180"
                        y="110"
                        fill="#ffffff"
                        fontSize="14"
                        fontWeight="bold"
                        textAnchor="middle"
                      >
                        {(candidates[0].name || '').slice(0, 18)}
                      </text>
                    </g>
                  ) : (
                    candidates.map((m, idx) => {
                      const sliceAngle = 360 / candidates.length
                      const startDeg = idx * sliceAngle
                      const endDeg = startDeg + sliceAngle
                      const midDeg = startDeg + sliceAngle / 2
                      const fill = SLICE_COLORS[idx % SLICE_COLORS.length]
                      const labelPos = polarToCartesian(180, 180, 112, midDeg)
                      const shortName = (m.name || 'Member').split(' ')[0].slice(0, 11)
                      const fontSize = candidates.length > 16 ? 9 : candidates.length > 10 ? 10.5 : 12

                      return (
                        <g key={m.id}>
                          <path
                            d={buildSlicePath(180, 180, 176, startDeg, endDeg)}
                            fill={fill}
                            stroke="#ffffff"
                            strokeWidth="2"
                          />
                          <text
                            x={labelPos.x}
                            y={labelPos.y}
                            fill="#ffffff"
                            fontSize={fontSize}
                            fontWeight="800"
                            textAnchor="middle"
                            dominantBaseline="middle"
                            transform={`rotate(${midDeg - 90}, ${labelPos.x}, ${labelPos.y})`}
                          >
                            {shortName}
                          </text>
                        </g>
                      )
                    })
                  )}
                  <circle cx="180" cy="180" r="24" fill="#0f172a" stroke="#ffffff" strokeWidth="4" />
                  <text x="180" y="185" fill="#ffffff" fontSize="14" textAnchor="middle">🎯</text>
                </svg>
              </div>
            </div>

            <button
              type="button"
              onClick={handleSpin}
              disabled={spinning || saving}
              className="mt-5 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 disabled:opacity-50 text-white font-black px-6 py-3 rounded-2xl shadow-lg shadow-indigo-600/30 text-sm sm:text-base flex items-center gap-2 transition-transform active:scale-95"
            >
              <span>🎲</span>
              {spinning ? 'पर्ची घूम रही है...' : `लकी व्हील घुमाएँ (${candidates.length} नाम)`}
            </button>
          </div>

          {/* Candidates & Picked Result */}
          <div className="space-y-4">
            {pickedWinner ? (
              <div className="p-5 rounded-2xl bg-gradient-to-br from-amber-50 to-yellow-100 border-2 border-amber-400 shadow-lg space-y-3">
                <div className="text-xs font-black uppercase tracking-wider text-amber-800">
                  🎉 पर्ची से निकला नाम / Lucky Pick
                </div>
                <div className="text-2xl font-black text-slate-900">
                  🏆 {pickedWinner.name}
                </div>
                <div className="text-xs text-slate-700 font-medium">
                  📱 {pickedWinner.phone} • पहले जीते: {pickedWinner.previous_wins || 0} बार
                  {payoutDisplay ? ` • पेआउट: ₹${Number(payoutDisplay).toLocaleString('en-IN')}` : ''}
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => onConfirmWinner(pickedWinner.id, pickedWinner.name)}
                    className="bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-black text-xs sm:text-sm px-4 py-2.5 rounded-xl shadow flex items-center gap-1.5"
                  >
                    <span>✅</span> इन्हें {monthName} {year} का विनर पक्का करें
                  </button>
                  <button
                    type="button"
                    disabled={spinning}
                    onClick={handleSpin}
                    className="bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 font-bold text-xs sm:text-sm px-3.5 py-2.5 rounded-xl"
                  >
                    🔄 दोबारा घुमाएँ
                  </button>
                </div>
              </div>
            ) : (
              <div className="p-4 rounded-2xl bg-white/80 border border-indigo-100 text-xs text-slate-600 space-y-1">
                <div className="font-bold text-indigo-950 text-sm">📌 ड्रॉ में शामिल नाम ({candidates.length}):</div>
                <div className="flex flex-wrap gap-1.5 pt-2 max-h-48 overflow-y-auto">
                  {candidates.map((c) => (
                    <span
                      key={c.id}
                      className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-800 font-semibold text-[11px] border border-slate-200"
                    >
                      {c.name}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
