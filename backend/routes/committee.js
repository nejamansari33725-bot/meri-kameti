const express = require('express');
const router = express.Router();
const db = require('../database');
const { authMiddleware, adminOnly, requirePermission } = require('../middleware/auth');
const { notifyWhatsApp } = require('../utils/whatsapp');
const { getMembersWithLedger, calculateOverallTotals } = require('../utils/ledger');
const { notifyAdmins, insertNotificationRaw, trimNotifications } = require('../utils/notifyHelper');
const { logActivity } = require('../utils/auditHelper');

const MONTH_NAMES = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Get all committee rounds
router.get('/rounds', authMiddleware, (req, res) => {
  const rounds = db.prepare(`
    SELECT r.*, u.name as winner_name, u.phone as winner_phone, u.profile_photo as winner_photo
    FROM committee_rounds r
    LEFT JOIN users u ON r.winner_user_id = u.id
    ORDER BY r.year DESC, r.month DESC
  `).all();
  res.json({ data: rounds });
});

// Get current month and overall committee summary
router.get('/summary', authMiddleware, (req, res) => {
  const now = new Date();
  const month = now.getMonth() + 1;
  const year = now.getFullYear();

  // This month collected
  const totalCollected = db.prepare(`
    SELECT COALESCE(SUM(amount), 0) as total
    FROM payments
    WHERE month = ? AND year = ? AND status = 'approved'
  `).get(month, year);

  // This month pending payments
  const pendingCount = db.prepare(`
    SELECT COUNT(*) as count FROM payments
    WHERE month = ? AND year = ? AND status = 'pending'
  `).get(month, year);

  // Pending Member registrations waiting for approval
  const pendingMembers = db.prepare(`
    SELECT COUNT(*) as count FROM users
    WHERE role = 'member' AND status = 'pending'
  `).get();

  // This month winner
  const winner = db.prepare(`
    SELECT r.*, u.name as winner_name
    FROM committee_rounds r
    LEFT JOIN users u ON r.winner_user_id = u.id
    WHERE r.month = ? AND r.year = ?
  `).get(month, year);

  const totalMembers = db.prepare("SELECT COUNT(*) as count FROM users WHERE status = 'active'").get();
  const paidMembers = db.prepare(`
    SELECT COUNT(DISTINCT user_id) as count FROM payments
    WHERE month = ? AND year = ? AND status = 'approved'
  `).get(month, year);

  // Lifetime Overall Credit, Late Fine, Debit, Expense, Net Balance
  // Accurately reflects member ledger adjustments (custom_credit, custom_debit, custom_late_fine) & committee expenses
  const members = getMembersWithLedger(db);
  const totals = calculateOverallTotals(members, db);

  const completedRoundsRow = db.prepare(`
    SELECT COUNT(id) as count FROM committee_rounds WHERE winner_user_id IS NOT NULL
  `).get();

  const settingsRows = db.prepare('SELECT key, value FROM settings').all();
  const settingsMap = {};
  settingsRows.forEach(r => { settingsMap[r.key] = r.value; });

  res.json({
    data: {
      month, year,
      totalCollected: totalCollected.total,
      pendingCount: pendingCount.count,
      pendingMembersCount: pendingMembers.count,
      winner: winner || null,
      totalMembers: totalMembers.count,
      paidMembers: paidMembers.count,
      completedRounds: completedRoundsRow?.count || 0,
      rules: {
        monthly_amount: settingsMap.monthly_amount || '',
        due_day: settingsMap.due_day || '',
        total_months: settingsMap.total_months || '',
        default_late_fine: settingsMap.default_late_fine || '0',
        rules_note: settingsMap.rules_note || ''
      },
      overallTotalCredit: totals.overallTotalCredit,
      overallTotalLateFine: totals.overallTotalLateFine,
      overallTotalLateFineDue: totals.overallTotalLateFineDue,
      overallTotalDebit: totals.overallTotalDebit,
      overallTotalExpense: totals.overallTotalExpense,
      overallNetBalance: totals.overallNetBalance
    }
  });
});

// Assign winner for a month (admin)
router.post('/rounds', authMiddleware, adminOnly, (req, res) => {
  const { month, year, winner_user_id, payout_amount, notes } = req.body;
  if (!month || !year || !winner_user_id) {
    return res.status(400).json({ error: 'Month, year aur winner zaroori hain.' });
  }

  // Get total collected for that month
  const totalCollected = db.prepare(`
    SELECT COALESCE(SUM(amount), 0) as total FROM payments
    WHERE month = ? AND year = ? AND status = 'approved'
  `).get(parseInt(month), parseInt(year));

  const actualPayout = payout_amount && parseFloat(payout_amount) > 0 
    ? parseFloat(payout_amount) 
    : totalCollected.total;

  // Check if round already exists
  const existing = db.prepare('SELECT id, winner_user_id, total_collected, payout_amount FROM committee_rounds WHERE month = ? AND year = ?').get(parseInt(month), parseInt(year));

  // If replacing an existing winner/payout on this round, reverse previous custom_debit adjustment
  if (existing && existing.winner_user_id) {
    const prevPayout = existing.payout_amount > 0 ? existing.payout_amount : existing.total_collected;
    if (prevPayout > 0) {
      db.prepare('UPDATE users SET custom_debit = MAX(0, custom_debit - ?) WHERE id = ? AND custom_debit IS NOT NULL')
        .run(prevPayout, existing.winner_user_id);
    }
  }

  if (existing) {
    db.prepare(`
      UPDATE committee_rounds 
      SET winner_user_id = ?, total_collected = ?, payout_amount = ?, notes = ? 
      WHERE month = ? AND year = ?
    `).run(parseInt(winner_user_id), totalCollected.total, actualPayout, notes || null, parseInt(month), parseInt(year));
  } else {
    db.prepare(`
      INSERT INTO committee_rounds (month, year, winner_user_id, total_collected, payout_amount, notes)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(parseInt(month), parseInt(year), parseInt(winner_user_id), totalCollected.total, actualPayout, notes || null);
  }

  // Update winner's custom_debit if they have a custom ledger baseline set
  if (actualPayout > 0) {
    db.prepare('UPDATE users SET custom_debit = custom_debit + ? WHERE id = ? AND custom_debit IS NOT NULL')
      .run(actualPayout, parseInt(winner_user_id));
  }

  // Mark winner's payout application (if any) as approved for this round
  try {
    db.prepare("UPDATE payout_requests SET status = 'pending' WHERE month = ? AND year = ? AND status = 'approved'")
      .run(parseInt(month), parseInt(year));
    db.prepare("UPDATE payout_requests SET status = 'approved' WHERE user_id = ? AND month = ? AND year = ?")
      .run(parseInt(winner_user_id), parseInt(month), parseInt(year));
  } catch (e) {}

  const winner = db.prepare('SELECT name, phone FROM users WHERE id = ?').get(parseInt(winner_user_id));

  // Notify all active members about the committee winner
  const mName = MONTH_NAMES[parseInt(month)] || month;
  const activeUsers = db.prepare("SELECT id FROM users WHERE status = 'active'").all();
  for (const u of activeUsers) {
    const isWin = u.id === parseInt(winner_user_id);
    insertNotificationRaw(
      db,
      u.id,
      isWin ? `🏆 बधाई हो! आप ${mName} ${year} के विनर बने!` : `🏆 कमिटी विनर घोषित - ${mName} ${year}`,
      isWin
        ? `आपको ${mName} ${year} की कमिटी (₹${actualPayout}) का विनर चुना गया है।`
        : `${winner?.name} को ${mName} ${year} की कमिटी (₹${actualPayout}) का विनर चुना गया है।`,
      'winner_announced'
    );
  }
  if (activeUsers.length > 0) trimNotifications(db);

  logActivity(
    db,
    req.user,
    'winner_set',
    winner?.name || `Member #${winner_user_id}`,
    `${mName} ${year} का कमिटी विनर सेट किया गया (पेआउट: ₹${actualPayout})`
  );

  res.json({ message: `${winner?.name} ko winner set kar diya gaya! (Rs. ${actualPayout})` });
});

// Get members with their payment status for a specific month (Admin or Reminder-Helper)
router.get('/members-status', authMiddleware, requirePermission('can_send_reminders'), (req, res) => {
  const { month, year } = req.query;
  if (!month || !year) return res.status(400).json({ error: 'Month aur year daalen.' });

  const members = db.prepare(`
    SELECT u.id, u.name, u.phone, u.role, u.profile_photo,
      COALESCE((
        SELECT SUM(amount) FROM payments 
        WHERE user_id = u.id AND month = ? AND year = ? AND status = 'approved'
      ), 0) as amount,
      COALESCE((
        SELECT COUNT(id) FROM payments
        WHERE user_id = u.id AND month = ? AND year = ? AND status = 'pending'
      ), 0) as pending_count,
      (SELECT COUNT(id) FROM committee_rounds WHERE winner_user_id = u.id) as previous_wins
    FROM users u
    WHERE u.status = 'active'
    ORDER BY u.name ASC
  `).all(parseInt(month), parseInt(year), parseInt(month), parseInt(year));

  res.json({ data: members });
});

// Send in-app payment reminder notification to all unpaid active members for a month (Admin or Reminder-Helper)
router.post('/remind-unpaid', authMiddleware, requirePermission('can_send_reminders'), (req, res) => {
  try {
    const now = new Date();
    const m = parseInt(req.body?.month, 10) || (now.getMonth() + 1);
    const y = parseInt(req.body?.year, 10) || now.getFullYear();
    const mName = MONTH_NAMES[m] || m;

    const unpaidMembers = db.prepare(`
      SELECT u.id, u.name, u.phone
      FROM users u
      WHERE u.status = 'active'
        AND u.role = 'member'
        AND COALESCE((
          SELECT SUM(amount) FROM payments
          WHERE user_id = u.id AND month = ? AND year = ? AND status = 'approved'
        ), 0) <= 0
      ORDER BY u.name ASC
    `).all(m, y);

    for (const member of unpaidMembers) {
      insertNotificationRaw(
        db,
        member.id,
        `⏰ किश्त रिमाइंडर — ${mName} ${y}`,
        `${member.name} जी, ${mName} ${y} की कमिटी किश्त अभी बाकी है। कृपया समय पर पेमेंट करके रसीद अपलोड करें।`,
        'payment_reminder'
      );
    }

    if (unpaidMembers.length > 0) {
      trimNotifications(db);
      logActivity(
        db,
        req.user,
        'unpaid_reminded',
        `${mName} ${y}`,
        `${unpaidMembers.length} बाकी सदस्यों को किश्त रिमाइंडर नोटिफिकेशन भेजा गया`
      );
      if (req.user.role !== 'admin') {
        notifyAdmins(
          db,
          `🛡️ Co-Admin अपडेट: किश्त रिमाइंडर भेजे गए`,
          `${req.user.name} (Co-Admin) ने ${mName} ${y} के ${unpaidMembers.length} बाकी सदस्यों को रिमाइंडर भेजा है।`,
          'info'
        );
      }
    }

    res.json({
      message: unpaidMembers.length > 0
        ? `सभी ${unpaidMembers.length} बाकी सदस्यों को रिमाइंडर नोटिफिकेशन भेज दिया गया! ⏰🔔`
        : `${mName} ${y} में किसी भी सदस्य की किश्त बाकी नहीं है! 🎉`,
      remindedCount: unpaidMembers.length,
      unpaidMembers
    });
  } catch (err) {
    console.error('Remind unpaid error:', err);
    res.status(500).json({ error: 'रिमाइंडर भेजने में समस्या आई: ' + err.message });
  }
});

// Member Apply for Committee Payout / Bid
router.post('/apply-payout', authMiddleware, (req, res) => {
  const { month, year, requested_amount, reason } = req.body;
  if (!month || !year || !requested_amount) {
    return res.status(400).json({ error: 'Month, Year aur Requested Amount bharna zaroori hai.' });
  }

  const amt = parseFloat(requested_amount);
  if (isNaN(amt) || amt <= 0) {
    return res.status(400).json({ error: 'Valid amount daalen.' });
  }

  // Check if member already applied for this month
  const existing = db.prepare("SELECT id FROM payout_requests WHERE user_id = ? AND month = ? AND year = ? AND status = 'pending'").get(req.user.id, parseInt(month), parseInt(year));
  if (existing) {
    db.prepare('UPDATE payout_requests SET requested_amount = ?, reason = ? WHERE id = ?').run(amt, reason || null, existing.id);
    return res.json({ message: 'Aapka aavedan update ho gaya! ✅' });
  }

  db.prepare(`
    INSERT INTO payout_requests (user_id, month, year, requested_amount, reason)
    VALUES (?, ?, ?, ?, ?)
  `).run(req.user.id, parseInt(month), parseInt(year), amt, reason || null);

  // Notify admin (WhatsApp + in-app bell)
  const admin = db.prepare("SELECT phone FROM users WHERE role = 'admin' LIMIT 1").get();
  if (admin) {
    notifyWhatsApp(admin.phone, `🙋‍♂️ Naya Committee Payout Application!\nMember: ${req.user.name} (${req.user.phone})\nMaangi gayi Rakam: Rs. ${amt}\nMonth: ${month}/${year}\nReason: ${reason || 'Zaroorat'}`);
  }
  notifyAdmins(
    db,
    `🙋‍♂️ कमिटी लेने का नया आवेदन (₹${amt})`,
    `${req.user.name} ने ${month}/${year} की कमिटी के लिए ₹${amt} की अर्जी भेजी है।`,
    'payout_request'
  );

  res.json({ message: 'Aapka aavedan safaltapoorvak bhej diya gaya hai! Admin winner chunenge tab faisla hoga. ✅' });
});

// Member Get My Payout Requests
router.get('/my-payout-requests', authMiddleware, (req, res) => {
  const requests = db.prepare(`
    SELECT * FROM payout_requests WHERE user_id = ? ORDER BY created_at DESC
  `).all(req.user.id);
  res.json({ data: requests });
});

// Admin Get Payout Requests for a Month
router.get('/payout-requests', authMiddleware, adminOnly, (req, res) => {
  const { month, year } = req.query;
  const m = month ? parseInt(month) : null;
  const y = year ? parseInt(year) : null;

  let query = `
    SELECT pr.*, u.name as member_name, u.phone as member_phone, u.profile_photo as member_photo,
      COALESCE((
        SELECT SUM(amount) FROM payments 
        WHERE user_id = u.id AND month = pr.month AND year = pr.year AND status = 'approved'
      ), 0) as paid_amount,
      (SELECT COUNT(id) FROM committee_rounds WHERE winner_user_id = u.id) as previous_wins
    FROM payout_requests pr
    JOIN users u ON pr.user_id = u.id
    WHERE 1=1
  `;
  const params = [];
  if (m) { query += ' AND pr.month = ?'; params.push(m); }
  if (y) { query += ' AND pr.year = ?'; params.push(y); }
  query += ' ORDER BY pr.created_at DESC';

  const requests = db.prepare(query).all(...params);
  res.json({ data: requests });
});

module.exports = router;
