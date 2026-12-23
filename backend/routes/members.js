const express = require('express');
const router = express.Router();
const db = require('../database');
const { authMiddleware, adminOnly, requirePermission, parsePermissions, PERMISSION_KEYS } = require('../middleware/auth');
const { notifyWhatsApp } = require('../utils/whatsapp');
const {
  getMembersWithLedger,
  calculateOverallTotals,
  applyApprovedPaymentToCustomLedger,
  settleMemberLateFines
} = require('../utils/ledger');
const { createNotification, notifyAllMembers, notifyAdmins } = require('../utils/notifyHelper');
const { logActivity } = require('../utils/auditHelper');
const bcrypt = require('bcryptjs');

const MONTH_NAMES = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Get all members with full ledger details
router.get('/', authMiddleware, (req, res) => {
  const members = getMembersWithLedger(db);
  res.json({ data: members });
});

// Get pending member registrations waiting for Admin/Helper approval
router.get('/pending-registrations', authMiddleware, requirePermission('can_approve_members'), (req, res) => {
  const pending = db.prepare(`
    SELECT id, name, phone, email, profile_photo, status, created_at
    FROM users
    WHERE role = 'member' AND status = 'pending'
    ORDER BY created_at DESC
  `).all();
  res.json({ data: pending });
});

// Approve member registration (Admin or authorized Helper)
router.put('/:id/approve-registration', authMiddleware, requirePermission('can_approve_members'), (req, res) => {
  const user = db.prepare("SELECT id, name, phone, status FROM users WHERE id = ?").get(req.params.id);
  if (!user) return res.status(404).json({ error: 'User nahi mila.' });

  db.prepare("UPDATE users SET status = 'active' WHERE id = ?").run(req.params.id);

  // Notify member via WhatsApp & in-app bell
  notifyWhatsApp(user.phone, `🎉 Mubarak ho ${user.name}!\nAapka Apna Club account approve kar diya gaya hai. Ab aap login kar sakte hain!\n- Apna Club`);
  createNotification(
    db,
    user.id,
    '🎉 अकाउंट अप्रूव हो गया!',
    `स्वागत है ${user.name}! आपका Apna Club अकाउंट स्वीकृत कर दिया गया है।`,
    'account_approved'
  );

  if (req.user.role !== 'admin') {
    notifyAdmins(
      db,
      `🛡️ Co-Admin अपडेट: नया सदस्य अप्रूव`,
      `${req.user.name} (Co-Admin) ने ${user.name} (${user.phone}) का अकाउंट अप्रूव किया है।`,
      'info'
    );
  }

  logActivity(db, req.user, 'member_approved', user.name, `${user.name} (${user.phone}) का सदस्य रजिस्ट्रेशन अप्रूव किया गया`);
  res.json({ message: `${user.name} ka account approve ho gaya! Ab yeh login kar sakte hain. ✅` });
});

// Reject member registration (Admin or authorized Helper)
router.put('/:id/reject-registration', authMiddleware, requirePermission('can_approve_members'), (req, res) => {
  const user = db.prepare("SELECT id, name, phone, status FROM users WHERE id = ?").get(req.params.id);
  if (!user) return res.status(404).json({ error: 'User nahi mila.' });

  db.prepare("UPDATE users SET status = 'rejected' WHERE id = ?").run(req.params.id);

  notifyWhatsApp(user.phone, `Aapka Apna Club registration request reject kar diya gaya hai.`);

  if (req.user.role !== 'admin') {
    notifyAdmins(
      db,
      `🛡️ Co-Admin अपडेट: रजिस्ट्रेशन रिजेक्ट`,
      `${req.user.name} (Co-Admin) ने ${user.name} (${user.phone}) का रजिस्ट्रेशन रिजेक्ट किया है।`,
      'info'
    );
  }

  logActivity(db, req.user, 'member_rejected', user.name, `${user.name} (${user.phone}) का सदस्य रजिस्ट्रेशन रिजेक्ट किया गया`);
  res.json({ message: `${user.name} ka registration request reject kar diya gaya.` });
});

// Main Admin Only: Grant or Revoke Co-Manager / Helper permissions for an active member
router.put('/:id/permissions', authMiddleware, adminOnly, async (req, res) => {
  try {
    const memberId = parseInt(req.params.id, 10);
    const member = db.prepare("SELECT id, name, phone, role, status FROM users WHERE id = ?").get(memberId);
    if (!member) return res.status(404).json({ error: 'Member nahi mila.' });
    if (member.role === 'admin') {
      return res.status(400).json({ error: 'Main Admin ke paas pehle se sabhi powers hain.' });
    }

    const incoming = req.body?.permissions || {};
    const sanitized = {};
    let enabledCount = 0;
    for (const k of PERMISSION_KEYS) {
      const flag = Boolean(incoming[k]);
      sanitized[k] = flag;
      if (flag) enabledCount++;
    }

    const permValue = enabledCount > 0 ? JSON.stringify(sanitized) : null;
    db.prepare('UPDATE users SET permissions = ? WHERE id = ?').run(permValue, memberId);

    const LABELS = {
      can_approve_payments: 'पेमेंट अप्रूव/रिजेक्ट',
      can_add_cash: 'नकद किश्त जोड़ना',
      can_send_reminders: 'रिमाइंडर भेजना',
      can_add_expenses: 'कमिटी खर्च जोड़ना',
      can_approve_members: 'नए सदस्य अप्रूव'
    };
    const grantedNames = PERMISSION_KEYS.filter(k => sanitized[k]).map(k => LABELS[k]);

    createNotification(
      db,
      memberId,
      enabledCount > 0 ? '🛡️ आपको Co-Admin पावर मिली!' : 'ℹ️ Co-Admin पावर हटाई गई',
      enabledCount > 0
        ? `Main Admin ने आपको Co-Admin (को-एडमिन) की जिम्मेदारी दी है: ${grantedNames.join(', ')}। अब आपको ऐप में "🛡️ को-एडमिन पैनल" दिखेगा।`
        : 'Main Admin ने आपकी Co-Admin permissions हटा दी हैं।',
      'ledger_update'
    );

    logActivity(
      db,
      req.user,
      'helper_permissions',
      member.name,
      enabledCount > 0 ? `Co-Admin पावर्स दी गईं: ${grantedNames.join(', ')}` : 'सभी Co-Admin पावर्स हटाई गईं'
    );

    try {
      await db.syncToGitHub();
    } catch (e) {}

    res.json({
      message: enabledCount > 0
        ? `${member.name} को ${enabledCount} Co-Admin पावर्स दे दी गईं! 🛡️✅`
        : `${member.name} की सभी Co-Admin पावर्स हटा दी गईं।`,
      data: { permissions: parsePermissions(permValue) }
    });
  } catch (err) {
    console.error('Update permissions error:', err);
    res.status(500).json({ error: 'Permissions save karne me problem aayi.' });
  }
});

// Dedicated Khata / Ledger summary of all members (Overall Total Credit, Debit, Late Fine)
router.get('/ledger', authMiddleware, (req, res) => {
  const members = getMembersWithLedger(db);
  const totals = calculateOverallTotals(members, db);
  const totalCreditAll = totals.overallTotalCredit;
  const totalLateFineAll = totals.overallTotalLateFine;
  const totalLateFineDueAll = totals.overallTotalLateFineDue;
  const totalDebitAll = totals.overallTotalDebit;
  const totalExpenseAll = totals.overallTotalExpense;
  const netBalanceAll = totals.overallNetBalance;

  // Get chronological feed of recent transactions (Approved Deposits + Winner Payouts)
  const approvedPayments = db.prepare(`
    SELECT 
      p.id,
      p.user_id,
      u.name as member_name,
      u.phone as member_phone,
      'credit' as type,
      'जमा (Payment Deposit)' as type_label,
      p.amount,
      COALESCE(p.late_fine, 0) as late_fine,
      COALESCE(p.repayment_amount, 0) as repayment_amount,
      p.month,
      p.year,
      p.reference_no,
      p.submitted_at as date,
      'approved' as status
    FROM payments p
    JOIN users u ON p.user_id = u.id
    WHERE p.status = 'approved'
    ORDER BY p.submitted_at DESC
    LIMIT 40
  `).all();

  const winnerPayouts = db.prepare(`
    SELECT 
      cr.id,
      cr.winner_user_id as user_id,
      u.name as member_name,
      u.phone as member_phone,
      'debit' as type,
      'उठाया (Committee Won)' as type_label,
      (CASE WHEN cr.payout_amount > 0 THEN cr.payout_amount ELSE cr.total_collected END) as amount,
      0 as late_fine,
      cr.month,
      cr.year,
      cr.notes as reference_no,
      cr.created_at as date,
      'paid' as status
    FROM committee_rounds cr
    JOIN users u ON cr.winner_user_id = u.id
    WHERE cr.winner_user_id IS NOT NULL
    ORDER BY cr.created_at DESC
    LIMIT 40
  `).all();

  let expenseEntries = [];
  try {
    expenseEntries = db.prepare(`
      SELECT
        ce.id,
        0 as user_id,
        ce.title as member_name,
        '' as member_phone,
        'expense' as type,
        '💸 कमिटी खर्च (Expense)' as type_label,
        ce.amount,
        0 as late_fine,
        0 as month,
        0 as year,
        ce.note as reference_no,
        ce.expense_date as date,
        ce.receipt_path,
        'paid' as status
      FROM committee_expenses ce
      ORDER BY ce.expense_date DESC, ce.id DESC
      LIMIT 40
    `).all();
  } catch (e) {}

  const recentTransactions = [...approvedPayments, ...winnerPayouts, ...expenseEntries]
    .sort((a, b) => new Date(b.date) - new Date(a.date))
    .slice(0, 40);

  res.json({
    data: {
      summary: {
        total_credit: totalCreditAll,
        total_late_fine: totalLateFineAll,
        total_late_fine_due: totalLateFineDueAll,
        total_debit: totalDebitAll,
        total_expense: totalExpenseAll,
        net_balance: netBalanceAll,
        total_members: members.length
      },
      members,
      recentTransactions
    }
  });
});

// Member-specific detailed statement / passbook
router.get('/:id/statement', authMiddleware, async (req, res) => {
  const memberId = parseInt(req.params.id);
  if (req.user.role !== 'admin' && req.user.id !== memberId) {
    return res.status(403).json({ error: 'Sirf apna statement dekh sakte hain.' });
  }

  const member = db.prepare("SELECT id, name, phone, email, role, status, created_at, custom_credit, custom_debit, custom_late_fine, custom_late_fine_due FROM users WHERE id = ?").get(memberId);
  if (!member) return res.status(404).json({ error: 'Member nahi mila.' });

  const payments = db.prepare(`
    SELECT id, amount, late_fine, repayment_amount, month, year, reference_no, status, admin_note, submitted_at, reviewed_at
    FROM payments
    WHERE user_id = ?
    ORDER BY year DESC, month DESC
  `).all(memberId);

  const roundsWon = db.prepare(`
    SELECT id, month, year, total_collected, payout_amount, notes, created_at
    FROM committee_rounds
    WHERE winner_user_id = ?
    ORDER BY year DESC, month DESC
  `).all(memberId);

  // Active Unpaid Late Fines
  const unpaidFines = db.prepare(`
    SELECT id, amount, month, year, reason, status, created_at
    FROM late_fines
    WHERE user_id = ? AND status = 'unpaid'
    ORDER BY created_at DESC
  `).all(memberId);

  const totalRepayment = payments
    .filter(p => p.status === 'approved')
    .reduce((sum, p) => sum + (p.repayment_amount || 0), 0);

  const calcCredit = payments
    .filter(p => p.status === 'approved')
    .reduce((sum, p) => sum + p.amount, 0);

  const calcLateFine = payments
    .filter(p => p.status === 'approved')
    .reduce((sum, p) => sum + (p.late_fine || 0), 0);

  const calcDebit = Math.max(0, roundsWon
    .reduce((sum, r) => sum + (r.payout_amount > 0 ? r.payout_amount : r.total_collected), 0) - totalRepayment);

  const calcLateFineDue = unpaidFines.reduce((sum, f) => sum + (f.amount || 0), 0);

  const totalCredit = member.custom_credit !== null ? member.custom_credit : calcCredit;
  const totalDebit = member.custom_debit !== null ? member.custom_debit : calcDebit;
  const totalLateFine = member.custom_late_fine !== null ? member.custom_late_fine : calcLateFine;
  const totalLateFineDue = member.custom_late_fine_due !== null ? member.custom_late_fine_due : calcLateFineDue;

  // If member has no unpaid late fine, clear any stale late_fine alerts
  if (totalLateFineDue === 0) {
    try {
      const stale = db.prepare("SELECT COUNT(*) as cnt FROM notifications WHERE user_id = ? AND type = 'late_fine'").get(memberId);
      if (stale && stale.cnt > 0) {
        const del = db.prepare("DELETE FROM notifications WHERE user_id = ? AND type = 'late_fine'").run(memberId);
        if (del.changes > 0) {
          await db.syncToGitHub();
        }
      }
    } catch (e) {}
  }

  res.json({
    data: {
      member,
      total_credit: totalCredit,
      total_late_fine: totalLateFine,
      late_fine_due: totalLateFineDue,
      unpaid_fines: unpaidFines,
      total_debit: totalDebit,
      total_repayment: totalRepayment,
      net_balance: totalCredit,
      payments,
      roundsWon
    }
  });
});

// Admin or Cash-Helper: Add Month-wise Specific Entry to Member Khata (Installment / Late Fine / Repayment / Debit)
router.post('/:id/add-khata-entry', authMiddleware, requirePermission('can_add_cash'), async (req, res) => {
  try {
    const memberId = parseInt(req.params.id, 10);
    const { entry_type, amount, month, year, note } = req.body;
    const member = db.prepare('SELECT id, name, phone FROM users WHERE id = ?').get(memberId);
    if (!member) return res.status(404).json({ error: 'Member nahi mila.' });

    const allowedTypes = ['installment', 'late_fine', 'repayment', 'debit'];
    if (!allowedTypes.includes(entry_type)) {
      return res.status(400).json({ error: 'कृपया सही प्रकार चुनें (किश्त, लेट फाइन, वापसी या उठाया)।' });
    }
    if (entry_type === 'debit' && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'कमिटी उठाया (Debit) सिर्फ Main Admin दर्ज कर सकते हैं।' });
    }

    const numericAmount = parseFloat(amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      return res.status(400).json({ error: 'कृपया सही रकम (₹) डालें जो 0 से ज़्यादा हो।' });
    }

    const now = new Date();
    const m = parseInt(month, 10) || (now.getMonth() + 1);
    const y = parseInt(year, 10) || now.getFullYear();
    if (m < 1 || m > 12 || y < 2020) {
      return res.status(400).json({ error: 'सही महीना और वर्ष चुनें।' });
    }

    const cleanNote = (note || '').trim();
    const mName = MONTH_NAMES[m] || m;
    const TYPE_LABELS = {
      installment: 'मासिक किश्त (Installment)',
      late_fine: 'लेट फाइन जमा (Late Fine)',
      repayment: 'उठाया पैसा वापसी (Repayment)',
      debit: 'कमिटी उठाया (Debit)'
    };

    if (entry_type === 'debit') {
      const members = getMembersWithLedger(db);
      const currentMember = members.find(item => Number(item.id) === memberId);
      const currentDebit = parseFloat(currentMember?.total_debit) || 0;
      const newDebit = currentDebit + numericAmount;

      db.prepare('UPDATE users SET custom_debit = ? WHERE id = ?').run(newDebit, memberId);
    } else {
      const instAmt = entry_type === 'installment' ? numericAmount : 0;
      const fineAmt = entry_type === 'late_fine' ? numericAmount : 0;
      const repAmt = entry_type === 'repayment' ? numericAmount : 0;

      const defaultAdminNote = `${TYPE_LABELS[entry_type]} (${mName} ${y})`;
      const actorTag = req.user.role === 'admin' ? 'Admin' : `Co-Admin: ${req.user.name}`;
      const result = db.prepare(`
        INSERT INTO payments (
          user_id, amount, late_fine, repayment_amount, reference_no, note,
          month, year, status, admin_note, reviewed_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'approved', ?, CURRENT_TIMESTAMP)
      `).run(
        memberId,
        instAmt,
        fineAmt,
        repAmt,
        `${actorTag}: ${entry_type}`,
        cleanNote || defaultAdminNote,
        m,
        y,
        cleanNote ? `${cleanNote} (${actorTag})` : `${defaultAdminNote} (${actorTag})`
      );

      if (fineAmt > 0) {
        settleMemberLateFines(db, memberId, result.lastInsertRowid, fineAmt, m, y);
      }
      applyApprovedPaymentToCustomLedger(db, memberId, instAmt, repAmt, fineAmt);
    }

    const typeLabel = TYPE_LABELS[entry_type];
    createNotification(
      db,
      memberId,
      `✅ ${typeLabel} दर्ज (${mName} ${y})`,
      `एडमिन ने आपके खाते में ${mName} ${y} के लिए ₹${numericAmount.toLocaleString('en-IN')} (${typeLabel}) जोड़ा है${cleanNote ? ` — नोट: ${cleanNote}` : ''}।`,
      entry_type === 'installment' ? 'payment_approved' : 'ledger_update'
    );

    if (entry_type === 'installment') {
      notifyAllMembers(
        db,
        `✅ किश्त जमा - ${member.name}`,
        `${member.name} की ${mName} ${y} की किश्त (₹${numericAmount.toLocaleString('en-IN')}) खाते में दर्ज हो गई है।`,
        'payment_approved_broadcast',
        memberId
      );
    }

    if (req.user.role !== 'admin') {
      notifyAdmins(
        db,
        `🛡️ Co-Admin अपडेट: नकद/खाता एंट्री`,
        `${req.user.name} (Co-Admin) ने ${member.name} के खाते में ${mName} ${y} के लिए ₹${numericAmount.toLocaleString('en-IN')} (${typeLabel}) जोड़ा है।`,
        'info'
      );
    }

    logActivity(
      db,
      req.user,
      'khata_entry',
      member.name,
      `${mName} ${y} के लिए ₹${numericAmount.toLocaleString('en-IN')} (${typeLabel}) जोड़ा${cleanNote ? ` • ${cleanNote}` : ''}`
    );

    try {
      await db.syncToGitHub();
    } catch (e) {}

    if (member.phone) {
      notifyWhatsApp(
        member.phone,
        `✅ Apna Club Notice: ${member.name} ji, Admin ne aapke khate me ${mName} ${y} ke liye Rs. ${numericAmount} (${typeLabel}) add kiya hai.${cleanNote ? `\nNote: ${cleanNote}` : ''}`
      );
    }

    res.status(201).json({
      message: `${member.name} के खाते में ${mName} ${y} का ₹${numericAmount.toLocaleString('en-IN')} (${typeLabel}) सफलतापूर्वक जुड़ गया! ✅`
    });
  } catch (err) {
    console.error('Add khata entry error:', err);
    res.status(500).json({ error: 'खाते में पैसा जोड़ने में समस्या आई: ' + err.message });
  }
});

// Admin Edit Member Khata / Ledger (Credit, Debit, Late Fine, Fine Due directly)
router.put('/:id/ledger-adjustment', authMiddleware, adminOnly, async (req, res) => {
  const memberId = parseInt(req.params.id);
  const { total_credit, total_debit, total_late_fine, late_fine_due, note, adjustment_for, month, year } = req.body;
  const member = db.prepare('SELECT id, name, phone FROM users WHERE id = ?').get(memberId);
  if (!member) return res.status(404).json({ error: 'Member nahi mila.' });

  const creditVal = (total_credit !== undefined && total_credit !== null && total_credit !== '') ? parseFloat(total_credit) : null;
  const debitVal = (total_debit !== undefined && total_debit !== null && total_debit !== '') ? parseFloat(total_debit) : null;
  const fineVal = (total_late_fine !== undefined && total_late_fine !== null && total_late_fine !== '') ? parseFloat(total_late_fine) : null;
  const fineDueVal = (late_fine_due !== undefined && late_fine_due !== null && late_fine_due !== '') ? parseFloat(late_fine_due) : null;

  db.prepare(`
    UPDATE users 
    SET custom_credit = ?, custom_debit = ?, custom_late_fine = ?, custom_late_fine_due = ? 
    WHERE id = ?
  `).run(creditVal, debitVal, fineVal, fineDueVal, memberId);

  // If late_fine_due is set to 0 or null, clear any active unpaid fines and notifications
  if (fineDueVal === 0) {
    try {
      db.prepare("DELETE FROM late_fines WHERE user_id = ? AND status = 'unpaid'").run(memberId);
      db.prepare("DELETE FROM notifications WHERE user_id = ? AND type = 'late_fine'").run(memberId);
    } catch(e) {}
  }

  const contextParts = [];
  if (adjustment_for) contextParts.push(`प्रकार: ${adjustment_for}`);
  if (month && year) contextParts.push(`माह: ${MONTH_NAMES[parseInt(month, 10)] || month} ${year}`);
  if (note) contextParts.push(note);
  const fullNote = contextParts.join(' • ');

  createNotification(
    db,
    memberId,
    'ℹ️ खाता हिसाब अपडेट हुआ',
    `एडमिन ने आपका खाता अपडेट किया (कुल जमा: ₹${creditVal ?? 0}, उठाया: ₹${debitVal ?? 0})${fullNote ? ` — ${fullNote}` : ''}`,
    'ledger_update'
  );

  logActivity(
    db,
    req.user,
    'khata_override',
    member.name,
    `खाता कुल हिसाब बदला (जमा: ₹${creditVal ?? 0}, उठाया: ₹${debitVal ?? 0}, फाइन: ₹${fineVal ?? 0}, बकाया: ₹${fineDueVal ?? 0})${fullNote ? ` • ${fullNote}` : ''}`
  );

  // Explicit sync to GitHub so the changes are saved permanently
  try {
    await db.syncToGitHub();
  } catch(e) {}

  if (member.phone && fullNote) {
    notifyWhatsApp(member.phone, `ℹ️ Apna Club Notice: Admin dwara aapka khata hisab update kiya gaya hai:\nKul Jama (Credit): Rs. ${creditVal !== null ? creditVal : 'N/A'}\nKul Uthaya (Debit): Rs. ${debitVal !== null ? debitVal : 'N/A'}\nLate Fine Jama: Rs. ${fineVal !== null ? fineVal : 'N/A'}\nLate Fine Bakaya (Due): Rs. ${fineDueVal !== null ? fineDueVal : 'N/A'}\nDetails: ${fullNote}`);
  }

  res.json({ 
    message: `${member.name} का खाता हिसाब सफलतापूर्वक अपडेट हो गया! ✅`,
    data: { total_credit: creditVal, total_debit: debitVal, total_late_fine: fineVal, late_fine_due: fineDueVal }
  });
});

// Toggle member status (admin only)
router.put('/:id/status', authMiddleware, adminOnly, (req, res) => {
  const { status } = req.body;
  if (!['active', 'inactive'].includes(status)) {
    return res.status(400).json({ error: 'Status sirf active ya inactive ho sakta hai.' });
  }
  const member = db.prepare("SELECT id, role FROM users WHERE id = ?").get(req.params.id);
  if (!member) return res.status(404).json({ error: 'Member nahi mila.' });
  if (member.role === 'admin') return res.status(400).json({ error: 'Admin ko deactivate nahi kiya ja sakta.' });

  db.prepare('UPDATE users SET status = ? WHERE id = ?').run(status, req.params.id);
  res.json({ message: `Member ${status === 'active' ? 'activate' : 'deactivate'} ho gaya.` });
});

// Remove / Delete member permanently (Admin only)
router.delete('/:id', authMiddleware, adminOnly, (req, res) => {
  const memberId = parseInt(req.params.id);
  const member = db.prepare("SELECT id, name, phone, role FROM users WHERE id = ?").get(memberId);
  if (!member) {
    return res.status(404).json({ error: 'Member nahi mila.' });
  }
  if (member.role === 'admin') {
    return res.status(400).json({ error: 'Admin account ko remove nahi kiya ja sakta.' });
  }

  // Delete all member dependencies safely inside a transaction
  const deleteTx = db.transaction(() => {
    try { db.prepare('DELETE FROM push_subscriptions WHERE user_id = ?').run(memberId); } catch(e){}
    try { db.prepare('DELETE FROM notifications WHERE user_id = ?').run(memberId); } catch(e){}
    try { db.prepare('DELETE FROM payout_requests WHERE user_id = ?').run(memberId); } catch(e){}
    try { db.prepare('DELETE FROM late_fines WHERE user_id = ?').run(memberId); } catch(e){}
    try { db.prepare('DELETE FROM payments WHERE user_id = ?').run(memberId); } catch(e){}
    try { db.prepare('UPDATE committee_rounds SET winner_user_id = NULL WHERE winner_user_id = ?').run(memberId); } catch(e){}
    db.prepare('DELETE FROM users WHERE id = ?').run(memberId);
  });

  try {
    deleteTx();
    logActivity(db, req.user, 'member_deleted', member.name, `${member.name} (${member.phone}) को कमिटी से हटाया गया`);
    if (member.phone) {
      notifyWhatsApp(member.phone, `Aapka account Apna Club se remove kar diya gaya hai.`);
    }
    res.json({ message: `${member.name} ko kameti se safaltapoorvak remove kar diya gaya. 🗑️` });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Member remove karne me truti aayi: ' + err.message });
  }
});

// Add / impose Late Fine on a member directly (Admin only) - Tracks as active Due
router.post('/:id/late-fine', authMiddleware, adminOnly, (req, res) => {
  const memberId = parseInt(req.params.id);
  const { amount, month, year, reason } = req.body;
  const fineAmount = parseFloat(amount);

  if (isNaN(fineAmount) || fineAmount <= 0) {
    return res.status(400).json({ error: 'Valid late fine amount daalen (jaise Rs. 100).' });
  }

  const member = db.prepare("SELECT id, name, phone, role, custom_late_fine_due FROM users WHERE id = ?").get(memberId);
  if (!member) return res.status(404).json({ error: 'Member nahi mila.' });

  const m = parseInt(month) || (new Date().getMonth() + 1);
  const y = parseInt(year) || new Date().getFullYear();

  // Insert into late_fines table as 'unpaid' Due
  const result = db.prepare(`
    INSERT INTO late_fines (user_id, amount, month, year, reason, status)
    VALUES (?, ?, ?, ?, ?, 'unpaid')
  `).run(
    memberId,
    fineAmount,
    m,
    y,
    reason || 'समय पर किश्त जमा न करने पर'
  );

  // Calculate updated total unpaid late fine due for this member
  const totalDueObj = db.prepare(
    "SELECT SUM(amount) as total FROM late_fines WHERE user_id = ? AND status = 'unpaid'"
  ).get(memberId);
  const totalDue = totalDueObj?.total || fineAmount;

  // Sync custom_late_fine_due to the latest total unpaid fines
  db.prepare('UPDATE users SET custom_late_fine_due = ? WHERE id = ?')
    .run(totalDue, memberId);

  // Insert in-app notification for the fined member and broadcast notice to all other active members
  const reasonText = reason || 'समय पर किश्त जमा न करने पर';
  createNotification(
    db,
    memberId,
    `⚡ लेट फाइन बकाया सूचना (Late Fine Due) - ${MONTH_NAMES[m]} ${y}`,
    `एडमिन द्वारा आपके खाते में ₹${fineAmount} का लेट फाइन लगाया गया है (${MONTH_NAMES[m]} ${y})। कुल लेट फाइन बकाया: ₹${totalDue}। कारण: ${reasonText}। कृपया Pay पेज पर जाकर इसे जमा करें।`,
    'late_fine'
  );
  notifyAllMembers(
    db,
    `⚠️ लेट फाइन सूचना - ${member.name}`,
    `एडमिन द्वारा ${member.name} पर ₹${fineAmount} का लेट फाइन लगाया गया है (${MONTH_NAMES[m]} ${y})। कारण: ${reasonText}।`,
    'late_fine_notice',
    memberId
  );

  // Notify member via WhatsApp placeholder
  if (member.phone) {
    notifyWhatsApp(member.phone, `⚠️ Apna Club Notice: Admin dwara aapke khate me Rs. ${fineAmount} ka Late Fine Due lagaya gaya hai (${MONTH_NAMES[m]} ${y}).\nKul Bakaya Late Fine: Rs. ${totalDue}\nKaran: ${reason || 'Kisht time par jama na karne par'}\nKripya Pay page par jakar ise jama karein: https://apnaclub.vercel.app/pay\n- Apna Club`);
  }

  logActivity(db, req.user, 'late_fine_added', member.name, `${MONTH_NAMES[m]} ${y} के लिए ₹${fineAmount} लेट फाइन लगाया (${reasonText})`);
  res.json({ 
    message: `${member.name} के खाते में ₹${fineAmount} का लेट फाइन बकाया (Due) दर्ज हो गया! ✅`,
    data: {
      fineId: result.lastInsertRowid,
      memberId,
      name: member.name,
      phone: member.phone,
      amount: fineAmount,
      total_late_fine_due: totalDue,
      month: m,
      year: y,
      reason: reason || 'समय पर किश्त जमा न करने पर'
    }
  });
});

// Admin Get Member's All Late Fines (Unpaid & Paid)
router.get('/:id/late-fines', authMiddleware, (req, res) => {
  const memberId = parseInt(req.params.id);
  const fines = db.prepare(`
    SELECT * FROM late_fines 
    WHERE user_id = ? 
    ORDER BY created_at DESC
  `).all(memberId);
  res.json({ data: fines });
});

// Admin Waive / Remove an Unpaid Late Fine
router.delete('/:id/late-fine/:fineId', authMiddleware, adminOnly, async (req, res) => {
  const memberId = parseInt(req.params.id);
  const fineId = parseInt(req.params.fineId);

  const fine = db.prepare("SELECT * FROM late_fines WHERE id = ? AND user_id = ? AND status = 'unpaid'").get(fineId, memberId);
  if (!fine) return res.status(404).json({ error: 'Unpaid late fine record nahi mila.' });

  db.prepare("DELETE FROM late_fines WHERE id = ?").run(fineId);

  // Recalculate remaining unpaid late fines for this member
  const remaining = db.prepare("SELECT COALESCE(SUM(amount), 0) as total FROM late_fines WHERE user_id = ? AND status = 'unpaid'").get(memberId);
  const remainingDue = remaining?.total || 0;

  try {
    db.prepare('UPDATE users SET custom_late_fine_due = ? WHERE id = ?')
      .run(remainingDue > 0 ? remainingDue : 0, memberId);

    if (remainingDue === 0) {
      db.prepare("DELETE FROM notifications WHERE user_id = ? AND type = 'late_fine'").run(memberId);
    }
  } catch(e) {}

  logActivity(db, req.user, 'late_fine_waived', `Member #${memberId}`, `₹${fine.amount} लेट फाइन माफ़/हटाया गया (बाकी: ₹${remainingDue})`);
  try {
    await db.syncToGitHub();
  } catch(e) {}

  res.json({ 
    message: `₹${fine.amount} का लेट फाइन सफलतापूर्वक माफ / हटा दिया गया! ✅`,
    remainingDue
  });
});

// Admin Waive / Remove ALL Unpaid Late Fines for a Member (One-click complete waiver)
router.post('/:id/late-fine/waive-all', authMiddleware, adminOnly, async (req, res) => {
  const memberId = parseInt(req.params.id);
  const member = db.prepare('SELECT id, name FROM users WHERE id = ?').get(memberId);
  if (!member) return res.status(404).json({ error: 'Member nahi mila.' });

  db.prepare("DELETE FROM late_fines WHERE user_id = ? AND status = 'unpaid'").run(memberId);
  db.prepare("UPDATE users SET custom_late_fine_due = 0 WHERE id = ?").run(memberId);
  try {
    db.prepare("DELETE FROM notifications WHERE user_id = ? AND type = 'late_fine'").run(memberId);
  } catch(e) {}

  logActivity(db, req.user, 'late_fine_waived', member.name, `${member.name} के सभी बकाया लेट फाइन माफ़ किए गए`);
  try {
    await db.syncToGitHub();
  } catch(e) {}

  res.json({ message: `${member.name} के सभी लेट फाइन सफलतापूर्वक माफ / हटा दिए गए! (बकाया: ₹0) ✅` });
});

// Admin Edit Member Name & Phone (Admin Only)
router.put('/:id/edit-details', authMiddleware, adminOnly, async (req, res) => {
  const memberId = parseInt(req.params.id);
  const { name, phone } = req.body;

  let member = db.prepare('SELECT id, name, phone, role FROM users WHERE id = ?').get(memberId);
  if (!member) {
    try {
      await db.refreshFromGitHub(true);
      member = db.prepare('SELECT id, name, phone, role FROM users WHERE id = ?').get(memberId);
    } catch (e) {}
  }
  if (!member) return res.status(404).json({ error: 'Member nahi mila.' });

  const updatedName = name && name.trim() ? name.trim() : member.name;
  let updatedPhone = member.phone;

  if (phone && phone.trim() && phone.trim() !== member.phone) {
    const raw = phone.trim();
    const digits = raw.replace(/\D/g, '');
    const cleanPhone = digits.length >= 10 ? digits.slice(-10) : raw;
    const existing = db.prepare('SELECT id FROM users WHERE phone = ? AND id != ?').get(cleanPhone, memberId);
    if (existing) {
      return res.status(400).json({ error: 'Yeh phone number pehle se kisi aur sadasya ke pass registered hai.' });
    }
    updatedPhone = cleanPhone;
  }

  db.prepare('UPDATE users SET name = ?, phone = ? WHERE id = ?').run(updatedName, updatedPhone, memberId);
  logActivity(db, req.user, 'member_edited', updatedName, `विवरण अपडेट: ${updatedName} (${updatedPhone})`);
  await db.syncToGitHub();

  res.json({
    message: `${updatedName} का विवरण सफलतापूर्वक अपडेट हो गया! ✅`,
    data: { id: memberId, name: updatedName, phone: updatedPhone }
  });
});

// Admin Reset Member Password
router.put('/:id/reset-password', authMiddleware, adminOnly, async (req, res) => {
  const memberId = parseInt(req.params.id);
  const { new_password } = req.body;
  const pass = new_password && new_password.trim() ? new_password.trim() : '123456';

  let member = db.prepare('SELECT id, name, phone, role FROM users WHERE id = ?').get(memberId);
  if (!member) {
    try {
      await db.refreshFromGitHub(true);
      member = db.prepare('SELECT id, name, phone, role FROM users WHERE id = ?').get(memberId);
    } catch (e) {}
  }
  if (!member) return res.status(404).json({ error: 'Member nahi mila.' });
  if (member.role === 'admin') return res.status(400).json({ error: 'Admin password yahan se reset nahi kiya ja sakta.' });

  const hashedPassword = bcrypt.hashSync(pass, 10);
  db.prepare('UPDATE users SET password = ? WHERE id = ?').run(hashedPassword, memberId);
  logActivity(db, req.user, 'password_reset', member.name, `${member.name} (${member.phone}) का पासवर्ड रीसेट किया गया`);

  // Immediately commit updated password to GitHub
  await db.syncToGitHub();

  if (member.phone) {
    notifyWhatsApp(member.phone, `🔐 Apna Club: Admin dwara aapka password reset karke '${pass}' kar diya gaya hai. Ab aap login kar sakte hain.`);
  }

  res.json({ message: `${member.name} ka password reset ho gaya! Naya password: ${pass} ✅` });
});

module.exports = router;
