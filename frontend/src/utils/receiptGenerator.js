const MONTH_NAMES = ['', 'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December']

function drawRoundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.lineTo(x + w - r, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + r)
  ctx.lineTo(x + w, y + h - r)
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
  ctx.lineTo(x + r, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - r)
  ctx.lineTo(x, y + r)
  ctx.quadraticCurveTo(x, y, x + r, y)
  ctx.closePath()
}

export function downloadPaymentReceiptPng({ payment, memberName, memberPhone }) {
  const amt = parseFloat(payment.amount) || 0
  const fine = parseFloat(payment.late_fine) || 0
  const rep = parseFloat(payment.repayment_amount) || 0
  const total = amt + fine + rep
  const receiptNo = `AC-${String(payment.id || 0).padStart(5, '0')}`
  const periodLabel = `${MONTH_NAMES[payment.month] || payment.month} ${payment.year}`
  const approvedDate = payment.reviewed_at || payment.submitted_at
    ? new Date(payment.reviewed_at || payment.submitted_at).toLocaleDateString('en-IN')
    : new Date().toLocaleDateString('en-IN')

  const canvas = document.createElement('canvas')
  canvas.width = 900
  canvas.height = 1040
  const ctx = canvas.getContext('2d')

  // Background
  ctx.fillStyle = '#f8fafc'
  ctx.fillRect(0, 0, canvas.width, canvas.height)

  // Card
  drawRoundedRect(ctx, 40, 40, 820, 960, 28)
  ctx.fillStyle = '#ffffff'
  ctx.fill()
  ctx.lineWidth = 3
  ctx.strokeStyle = '#cbd5e1'
  ctx.stroke()

  // Header gradient bar
  ctx.save()
  drawRoundedRect(ctx, 40, 40, 820, 170, 28)
  ctx.clip()
  const grad = ctx.createLinearGradient(40, 40, 860, 210)
  grad.addColorStop(0, '#065f46')
  grad.addColorStop(1, '#047857')
  ctx.fillStyle = grad
  ctx.fillRect(40, 40, 820, 170)
  ctx.restore()

  ctx.fillStyle = '#ffffff'
  ctx.font = 'bold 42px system-ui, -apple-system, sans-serif'
  ctx.fillText('APNA CLUB', 85, 115)
  ctx.font = '600 22px system-ui, -apple-system, sans-serif'
  ctx.fillStyle = '#a7f3d0'
  ctx.fillText('आधिकारिक डिजिटल पेमेंट रसीद / Official Receipt', 85, 155)

  // Paid Stamp Badge
  drawRoundedRect(ctx, 640, 82, 180, 56, 28)
  ctx.fillStyle = '#10b981'
  ctx.fill()
  ctx.fillStyle = '#ffffff'
  ctx.font = 'bold 22px system-ui, sans-serif'
  ctx.fillText('PAID ✓ स्वीकृत', 658, 118)

  // Receipt Meta
  ctx.fillStyle = '#475569'
  ctx.font = '600 20px system-ui, sans-serif'
  ctx.fillText(`रसीद नंबर: #${receiptNo}`, 85, 265)
  ctx.fillText(`तारीख: ${approvedDate}`, 620, 265)

  // Divider
  ctx.strokeStyle = '#e2e8f0'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(85, 290)
  ctx.lineTo(815, 290)
  ctx.stroke()

  // Member Details Box
  drawRoundedRect(ctx, 85, 320, 730, 140, 18)
  ctx.fillStyle = '#f1f5f9'
  ctx.fill()

  ctx.fillStyle = '#64748b'
  ctx.font = 'bold 18px system-ui, sans-serif'
  ctx.fillText('सदस्य विवरण / MEMBER DETAILS', 115, 360)

  ctx.fillStyle = '#0f172a'
  ctx.font = 'bold 30px system-ui, sans-serif'
  ctx.fillText(memberName || 'Apna Club Member', 115, 405, 670)

  ctx.fillStyle = '#475569'
  ctx.font = '600 20px system-ui, sans-serif'
  ctx.fillText(`मोबाइल: ${memberPhone || '-'}    •    माह: ${periodLabel}`, 115, 440, 670)

  // Amount Breakdown Rows
  const rows = [
    ['मासिक किश्त (Installment)', `₹ ${amt.toLocaleString('en-IN')}`],
    ['लेट फाइन (Late Fine)', `₹ ${fine.toLocaleString('en-IN')}`],
    ['उठाया वापसी (Repayment)', `₹ ${rep.toLocaleString('en-IN')}`],
    ['UTR / Reference No.', payment.reference_no || '—']
  ]

  let y = 525
  rows.forEach(([label, val]) => {
    ctx.fillStyle = '#475569'
    ctx.font = '600 22px system-ui, sans-serif'
    ctx.fillText(label, 95, y)

    ctx.fillStyle = '#0f172a'
    ctx.font = 'bold 24px system-ui, sans-serif'
    ctx.textAlign = 'right'
    ctx.fillText(String(val), 805, y)
    ctx.textAlign = 'left'

    ctx.strokeStyle = '#f1f5f9'
    ctx.beginPath()
    ctx.moveTo(95, y + 20)
    ctx.lineTo(805, y + 20)
    ctx.stroke()
    y += 65
  })

  // Total Paid Highlight Box
  drawRoundedRect(ctx, 85, 795, 730, 100, 20)
  ctx.fillStyle = '#ecfdf5'
  ctx.fill()
  ctx.lineWidth = 2
  ctx.strokeStyle = '#10b981'
  ctx.stroke()

  ctx.fillStyle = '#065f46'
  ctx.font = 'bold 26px system-ui, sans-serif'
  ctx.fillText('कुल स्वीकृत राशि (Total Paid)', 115, 855)

  ctx.fillStyle = '#047857'
  ctx.font = 'bold 38px system-ui, sans-serif'
  ctx.textAlign = 'right'
  ctx.fillText(`₹ ${total.toLocaleString('en-IN')}`, 785, 858)
  ctx.textAlign = 'left'

  // Footer
  ctx.fillStyle = '#64748b'
  ctx.font = '600 18px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillText('apnaclub.vercel.app  •  Admin Verified Digital Receipt', 450, 950)
  ctx.textAlign = 'left'

  const link = document.createElement('a')
  link.download = `apna-club-receipt-${receiptNo}.png`
  link.href = canvas.toDataURL('image/png')
  link.click()
}
