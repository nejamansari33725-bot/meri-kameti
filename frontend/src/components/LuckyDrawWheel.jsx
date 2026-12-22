import { useEffect, useMemo, useRef, useState } from 'react'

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
  const [showMemberPicker, setShowMemberPicker] = useState(false)
  const [selectedIds, setSelectedIds] = useState(null) // null = all from basePool
  const [customCountInput, setCustomCountInput] = useState('')
  const [targetWinnerCount, setTargetWinnerCount] = useState(1)

  const [rotation, setRotation] = useState(0)
  const [spinning, setSpinning] = useState(false)
  const [pickedWinners, setPickedWinners] = useState([])
  const spinTimerRef = useRef(null)

  useEffect(() => {
    return () => {
      if (spinTimerRef.current) clearTimeout(spinTimerRef.current)
    }
  }, [])

  const basePool = useMemo(() => {
    return allMembers.filter((m) => {
      if (onlyNotWonYet && Number(m.previous_wins || 0) > 0) return false
      if (onlyPaidThisMonth && parseFloat(m.amount || 0) <= 0) return false
      return true
    })
  }, [allMembers, onlyNotWonYet, onlyPaidThisMonth])

  // Reset picks when month, year, or underlying members/filter changes
  useEffect(() => {
    if (!spinning) {
      setPickedWinners([])
      setSelectedIds(null)
      setCustomCountInput('')
    }
  }, [monthName, year, allMembers, onlyNotWonYet, onlyPaidThisMonth])

  // Active selected members for the wheel
  const selectedPool = useMemo(() => {
    if (selectedIds === null) return basePool
    const idSet = new Set(selectedIds)
    return basePool.filter(m => idSet.has(m.id))
  }, [basePool, selectedIds])

  // Remaining candidates (exclude already picked in multi-winner sequence)
  const candidates = useMemo(() => {
    const pickedSet = new Set(pickedWinners.map(w => w.id))
    const remaining = selectedPool.filter(m => !pickedSet.has(m.id))
    return remaining.length > 0 ? remaining : selectedPool
  }, [selectedPool, pickedWinners])

  const applyParticipantCount = (countVal) => {
    if (spinning || basePool.length === 0) return
    const n = Math.max(1, Math.min(basePool.length, parseInt(countVal, 10) || basePool.length))
    if (n === basePool.length) {
      setSelectedIds(null)
    } else {
      setSelectedIds(basePool.slice(0, n).map(m => m.id))
    }
    setCustomCountInput(String(n))
    setPickedWinners([])
  }

  const toggleMemberSelection = (memberId) => {
    if (spinning) return
    const currentSet = new Set(selectedIds === null ? basePool.map(m => m.id) : selectedIds)
    if (currentSet.has(memberId)) {
      currentSet.delete(memberId)
    } else {
      currentSet.add(memberId)
    }
    setSelectedIds(Array.from(currentSet))
    setPickedWinners([])
  }

  const handleSpin = () => {
    if (spinning || candidates.length === 0) return
    const resetSequence = pickedWinners.length >= targetWinnerCount
    const activeCandidates = resetSequence ? selectedPool : candidates
    if (activeCandidates.length === 0) return
    if (resetSequence) setPickedWinners([])

    setSpinning(true)

    const winnerIdx = secureRandomIndex(activeCandidates.length)
    const winner = activeCandidates[winnerIdx]
    const sliceAngle = 360 / activeCandidates.length
    const centerDeg = (winnerIdx + 0.5) * sliceAngle
    const desiredMod = (360 - (centerDeg % 360)) % 360
    const currentMod = ((rotation % 360) + 360) % 360
    const deltaToTarget = (desiredMod - currentMod + 360) % 360
    const safeJitter = activeCandidates.length > 1
      ? (Math.random() - 0.5) * sliceAngle * 0.45
      : 0

    const nextRotation = rotation + 6 * 360 + deltaToTarget + safeJitter
    setRotation(nextRotation)

    if (spinTimerRef.current) clearTimeout(spinTimerRef.current)
    spinTimerRef.current = setTimeout(() => {
      setSpinning(false)
      setPickedWinners(prev => (resetSequence ? [winner] : [...prev, winner]))
    }, 4600)
  }

  const latestPicked = pickedWinners.length > 0 ? pickedWinners[pickedWinners.length - 1] : null

  return (
    <div className="card border-2 border-indigo-200 bg-gradient-to-br from-indigo-50/50 via-white to-amber-50/40 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg sm:text-xl font-black text-indigo-950 flex items-center gap-2">
            <span>🎡</span> डिजिटल पर्ची / लकी ड्रॉ व्हील (Lucky Draw Wheel)
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            {monthName} {year} के लिए अपनी मर्ज़ी से सदस्य व संख्या चुनकर निष्पक्ष पर्ची / स्पिन से विनर निकालें
          </p>
        </div>

        <div className="flex flex-wrap gap-2 text-xs">
          <label className="inline-flex items-center gap-1.5 bg-white border border-slate-200 px-3 py-1.5 rounded-xl font-semibold text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={onlyNotWonYet}
              disabled={spinning}
              onChange={(e) => setOnlyNotWonYet(e.target.checked)}
            />
            सिर्फ जिन्हें कमिटी नहीं मिली ({allMembers.filter(m => Number(m.previous_wins || 0) === 0).length})
          </label>
          <label className="inline-flex items-center gap-1.5 bg-white border border-slate-200 px-3 py-1.5 rounded-xl font-semibold text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={onlyPaidThisMonth}
              disabled={spinning}
              onChange={(e) => setOnlyPaidThisMonth(e.target.checked)}
            />
            सिर्फ इस माह किश्त जमा वाले
          </label>
          <button
            type="button"
            disabled={spinning}
            onClick={() => setShowMemberPicker(!showMemberPicker)}
            className={`px-3 py-1.5 rounded-xl font-bold border transition-all flex items-center gap-1.5 ${
              showMemberPicker
                ? 'bg-indigo-600 text-white border-indigo-600'
                : 'bg-indigo-50 text-indigo-800 border-indigo-200 hover:bg-indigo-100'
            }`}
          >
            <span>🎛️</span>
            कितने सदस्य का ड्रॉ ({selectedPool.length}/{basePool.length})
          </button>
        </div>
      </div>

      {/* Admin Member Count & Selection Controls */}
      {showMemberPicker && (
        <div className="p-4 bg-white/95 rounded-2xl border border-indigo-200 space-y-3 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-extrabold text-slate-800">🔢 कितने सदस्य व्हील में रखें:</span>
              <input
                type="number"
                min="1"
                max={Math.max(1, basePool.length)}
                value={customCountInput}
                disabled={spinning}
                onChange={(e) => setCustomCountInput(e.target.value)}
                placeholder={String(basePool.length)}
                className="w-20 border border-slate-300 rounded-lg px-2.5 py-1 text-xs font-bold text-slate-900"
              />
              <button
                type="button"
                disabled={spinning || !customCountInput}
                onClick={() => applyParticipantCount(customCountInput)}
                className="bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white font-bold px-3 py-1 rounded-lg"
              >
                सेट करें
              </button>
              {[5, 10].filter(n => n < basePool.length).map(n => (
                <button
                  key={n}
                  type="button"
                  disabled={spinning}
                  onClick={() => applyParticipantCount(n)}
                  className="bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold px-2.5 py-1 rounded-lg"
                >
                  {n} सदस्य
                </button>
              ))}
              <button
                type="button"
                disabled={spinning}
                onClick={() => { setSelectedIds(null); setCustomCountInput(String(basePool.length)); setPickedWinners([]) }}
                className="bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 font-bold px-2.5 py-1 rounded-lg"
              >
                सभी ({basePool.length})
              </button>
              <button
                type="button"
                disabled={spinning}
                onClick={() => { setSelectedIds([]); setCustomCountInput('0'); setPickedWinners([]) }}
                className="bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold px-2.5 py-1 rounded-lg"
              >
                सब हटाएं
              </button>
            </div>

            <div className="flex items-center gap-2 text-xs">
              <span className="font-bold text-slate-700">🏆 कितने विनर चुनने हैं:</span>
              <select
                value={targetWinnerCount}
                disabled={spinning}
                onChange={(e) => { setTargetWinnerCount(parseInt(e.target.value, 10) || 1); setPickedWinners([]) }}
                className="border border-slate-300 rounded-lg px-2.5 py-1 font-bold text-indigo-800 bg-white"
              >
                {[1, 2, 3, 4, 5].map(num => (
                  <option key={num} value={num}>{num} विनर</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 max-h-48 overflow-y-auto pt-1">
            {basePool.map((m) => {
              const checked = selectedIds === null || selectedIds.includes(m.id)
              return (
                <label
                  key={m.id}
                  className={`flex items-center gap-2 px-2.5 py-1.5 rounded-xl border text-xs cursor-pointer transition-colors ${
                    checked
                      ? 'bg-indigo-50 border-indigo-300 text-indigo-950 font-bold'
                      : 'bg-slate-50 border-slate-200 text-slate-500'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={spinning}
                    onChange={() => toggleMemberSelection(m.id)}
                  />
                  <span className="truncate">{m.name}</span>
                </label>
              )
            })}
          </div>
        </div>
      )}

      {selectedPool.length === 0 ? (
        <div className="text-center py-8 bg-white/80 rounded-2xl border border-dashed border-slate-300">
          <p className="text-sm font-bold text-slate-700">ड्रॉ के लिए कोई सदस्य चुना हुआ नहीं है।</p>
          <p className="text-xs text-slate-500 mt-1">ऊपर फ़िल्टर या "कितने सदस्य का ड्रॉ" में से सदस्य चुनें।</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-center">
          {/* Wheel Graphic */}
          <div className="flex flex-col items-center justify-center">
            <div className="relative w-72 h-72 sm:w-80 sm:h-80 flex items-center justify-center">
              <div
                className="absolute -top-3 left-1/2 -translate-x-1/2 z-20 drop-shadow-md"
                aria-hidden="true"
              >
                <div className="w-0 h-0 border-l-[14px] border-r-[14px] border-t-[24px] border-l-transparent border-r-transparent border-t-rose-600"></div>
              </div>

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
              {spinning
                ? 'पर्ची घूम रही है...'
                : pickedWinners.length > 0 && pickedWinners.length < targetWinnerCount
                  ? `अगला विनर (#${pickedWinners.length + 1}) घुमाएँ (${candidates.length} बाकी)`
                  : `लकी व्हील घुमाएँ (${selectedPool.length} सदस्य)`}
            </button>
          </div>

          {/* Candidates & Picked Results */}
          <div className="space-y-4">
            {pickedWinners.length > 0 ? (
              <div className="space-y-3">
                {pickedWinners.map((w, idx) => (
                  <div
                    key={w.id}
                    className={`p-4 rounded-2xl border-2 shadow-md space-y-2.5 ${
                      w.id === latestPicked?.id
                        ? 'bg-gradient-to-br from-amber-50 to-yellow-100 border-amber-400'
                        : 'bg-white border-amber-200'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-black uppercase tracking-wider text-amber-800">
                        🎉 पर्ची #{idx + 1} / Lucky Pick
                      </span>
                      {targetWinnerCount > 1 && (
                        <span className="text-[11px] font-bold bg-amber-200/70 text-amber-950 px-2 py-0.5 rounded-full">
                          {idx + 1} / {targetWinnerCount}
                        </span>
                      )}
                    </div>
                    <div className="text-xl font-black text-slate-900">🏆 {w.name}</div>
                    <div className="text-xs text-slate-700 font-medium">
                      📱 {w.phone} • पहले जीते: {w.previous_wins || 0} बार
                      {payoutDisplay ? ` • पेआउट: ₹${Number(payoutDisplay).toLocaleString('en-IN')}` : ''}
                    </div>
                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => onConfirmWinner(w.id, w.name)}
                        className="bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-black text-xs px-4 py-2 rounded-xl shadow flex items-center gap-1.5"
                      >
                        <span>✅</span> इन्हें {monthName} {year} का विनर पक्का करें
                      </button>
                    </div>
                  </div>
                ))}

                <button
                  type="button"
                  disabled={spinning}
                  onClick={handleSpin}
                  className="bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 font-bold text-xs sm:text-sm px-4 py-2.5 rounded-xl w-full"
                >
                  {pickedWinners.length < targetWinnerCount
                    ? `🎲 विनर #${pickedWinners.length + 1} के लिए व्हील घुमाएँ`
                    : '🔄 नया ड्रॉ दोबारा शुरू करें'}
                </button>
              </div>
            ) : (
              <div className="p-4 rounded-2xl bg-white/80 border border-indigo-100 text-xs text-slate-600 space-y-1">
                <div className="font-bold text-indigo-950 text-sm">
                  📌 ड्रॉ में शामिल नाम ({selectedPool.length}):
                </div>
                <div className="flex flex-wrap gap-1.5 pt-2 max-h-48 overflow-y-auto">
                  {selectedPool.map((c) => (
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
