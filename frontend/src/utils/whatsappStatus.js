export function buildMonthStatusMessage({ monthLabel, membersStatus = [], totalCollected = 0, whatsappLink = '' }) {
  const paidList = membersStatus.filter(m => parseFloat(m.amount || 0) > 0)
  const pendingList = membersStatus.filter(m => m.role !== 'admin' && parseFloat(m.amount || 0) <= 0 && Number(m.pending_count || 0) > 0)
  const unpaidList = membersStatus.filter(m => m.role !== 'admin' && parseFloat(m.amount || 0) <= 0 && Number(m.pending_count || 0) <= 0)

  const lines = [
    `📊 *APNA CLUB — ${monthLabel} किश्त स्टेटस*`,
    `━━━━━━━━━━━━━━━━━━━━`,
    `💰 इस माह कुल जमा: *₹${Number(totalCollected || 0).toLocaleString('en-IN')}*`,
    `✅ जमा हुए: *${paidList.length}*  |  ⏳ पेंडिंग: *${pendingList.length}*  |  ❌ बाकी: *${unpaidList.length}*`,
    ``
  ]

  if (paidList.length > 0) {
    lines.push(`*✅ जमा हो चुके सदस्य (${paidList.length}):*`)
    paidList.forEach((m, idx) => {
      lines.push(`${idx + 1}. ${m.name} ✅ (₹${Number(m.amount || 0).toLocaleString('en-IN')})`)
    })
    lines.push(``)
  }

  if (pendingList.length > 0) {
    lines.push(`*⏳ रसीद अप्रूवल पेंडिंग (${pendingList.length}):*`)
    pendingList.forEach((m, idx) => {
      lines.push(`${idx + 1}. ${m.name} ⏳`)
    })
    lines.push(``)
  }

  if (unpaidList.length > 0) {
    lines.push(`*❌ अभी किश्त बाकी (${unpaidList.length}):*`)
    unpaidList.forEach((m, idx) => {
      lines.push(`${idx + 1}. ${m.name} ❌`)
    })
    lines.push(``)
  }

  lines.push(`━━━━━━━━━━━━━━━━━━━━`)
  lines.push(`👉 किश्त जमा करें: https://apnaclub.vercel.app/pay`)
  if (whatsappLink) {
    lines.push(`💬 ग्रुप: ${whatsappLink}`)
  }

  return lines.join('\n')
}

export async function copyTextToClipboard(text) {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // Fall back to execCommand below for strict WebViews / mobile browsers
    }
  }
  const ta = document.createElement('textarea')
  ta.value = text
  ta.style.position = 'fixed'
  ta.style.left = '-9999px'
  document.body.appendChild(ta)
  ta.focus()
  ta.select()
  const ok = document.execCommand('copy')
  document.body.removeChild(ta)
  return ok
}
