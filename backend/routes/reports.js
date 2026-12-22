const express = require('express');
const router = express.Router();
const PDFDocument = require('pdfkit');
const fs = require('fs');
const path = require('path');
const db = require('../database');
const { authMiddleware, adminOnly } = require('../middleware/auth');
const { getMembersWithLedger, calculateOverallTotals } = require('../utils/ledger');

function safePdfText(val) {
  if (val === null || val === undefined) return '';
  return String(val).replace(/[^\x20-\x7E]/g, ' ').replace(/\s+/g, ' ').trim();
}

function csvCell(val) {
  if (val === null || val === undefined) return '""';
  const str = String(val).replace(/"/g, '""');
  return `"${str}"`;
}

function getMonthExpenses(m, y) {
  const prefix = `${y}-${String(m).padStart(2, '0')}`;
  try {
    return db.prepare(`
      SELECT ce.*, u.name as created_by_name
      FROM committee_expenses ce
      LEFT JOIN users u ON ce.created_by = u.id
      WHERE ce.expense_date LIKE ?
      ORDER BY ce.expense_date DESC, ce.id DESC
    `).all(`${prefix}%`);
  } catch (e) {
    return [];
  }
}

const BACKUP_SECRET = process.env.BACKUP_SECRET || 'mera_kameti_backup_secret_9988';

function allowAdminOrSecret(req, res, next) {
  const secret = req.query.secret || req.headers['x-backup-secret'];
  if (secret && secret === BACKUP_SECRET) {
    return next();
  }
  authMiddleware(req, res, () => {
    if (req.user && req.user.role === 'admin') {
      return next();
    }
    return res.status(403).json({ error: 'Unauthorized: Sirf admin ya valid backup secret allowed hai.' });
  });
}

const MONTH_NAMES = ['', 'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'];

// Monthly report JSON
router.get('/monthly', authMiddleware, adminOnly, (req, res) => {
  const { month, year } = req.query;
  if (!month || !year) return res.status(400).json({ error: 'Month aur year daalen.' });

  const m = parseInt(month);
  const y = parseInt(year);

  const payments = db.prepare(`
    SELECT p.*, u.name as member_name, u.phone as member_phone
    FROM payments p
    JOIN users u ON p.user_id = u.id
    WHERE p.month = ? AND p.year = ?
    ORDER BY p.status, u.name
  `).all(m, y);

  const totalApproved = db.prepare(`
    SELECT COALESCE(SUM(amount), 0) as total FROM payments
    WHERE month = ? AND year = ? AND status = 'approved'
  `).get(m, y);

  const winner = db.prepare(`
    SELECT r.*, u.name as winner_name
    FROM committee_rounds r
    LEFT JOIN users u ON r.winner_user_id = u.id
    WHERE r.month = ? AND r.year = ?
  `).get(m, y);

  const payout = winner 
    ? (winner.payout_amount > 0 ? winner.payout_amount : winner.total_collected)
    : 0;

  const expenses = getMonthExpenses(m, y);
  const totalExpense = expenses.reduce((sum, ex) => sum + (parseFloat(ex.amount) || 0), 0);

  res.json({
    data: {
      month: m, year: y,
      monthName: MONTH_NAMES[m],
      totalCollected: totalApproved.total,
      winner: winner || null,
      payoutAmount: payout,
      expenses,
      totalExpense,
      payments
    }
  });
});

// Download PDF report
router.get('/pdf', authMiddleware, adminOnly, (req, res) => {
  const { month, year } = req.query;
  if (!month || !year) return res.status(400).json({ error: 'Month aur year daalen.' });

  const m = parseInt(month);
  const y = parseInt(year);

  const payments = db.prepare(`
    SELECT p.*, u.name as member_name, u.phone as member_phone
    FROM payments p
    JOIN users u ON p.user_id = u.id
    WHERE p.month = ? AND p.year = ?
    ORDER BY u.name
  `).all(m, y);

  const totalApproved = db.prepare(`
    SELECT COALESCE(SUM(amount), 0) as total FROM payments
    WHERE month = ? AND year = ? AND status = 'approved'
  `).get(m, y);

  const winner = db.prepare(`
    SELECT r.*, u.name as winner_name
    FROM committee_rounds r
    LEFT JOIN users u ON r.winner_user_id = u.id
    WHERE r.month = ? AND r.year = ?
  `).get(m, y);

  const payout = winner 
    ? (winner.payout_amount > 0 ? winner.payout_amount : winner.total_collected)
    : 0;

  const expenses = getMonthExpenses(m, y);
  const totalExpense = expenses.reduce((sum, ex) => sum + (parseFloat(ex.amount) || 0), 0);
  const overallTotals = calculateOverallTotals(getMembersWithLedger(db), db);

  // Generate PDF
  const doc = new PDFDocument({ margin: 40 });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename=apna-club-${MONTH_NAMES[m]}-${y}.pdf`);
  doc.pipe(res);

  // Header
  doc.fontSize(22).fillColor('#16a34a').text('Apna Club', { align: 'center' });
  doc.fontSize(14).fillColor('#333').text(`Monthly Report & Ledger: ${MONTH_NAMES[m]} ${y}`, { align: 'center' });
  doc.moveDown();

  // Summary box
  doc.fontSize(11).fillColor('#000');
  doc.text(`Total Credit (Approved Collection): Rs. ${totalApproved.total.toFixed(2)}`);
  doc.text(`Total Debit (Payout to Winner): Rs. ${payout.toFixed(2)}`);
  doc.text(`Committee Expenses (${MONTH_NAMES[m]} ${y}): Rs. ${totalExpense.toFixed(2)}`);
  doc.text(`Overall Club Net Balance: Rs. ${overallTotals.overallNetBalance.toFixed(2)}`);
  doc.text(`Winner: ${winner ? `${safePdfText(winner.winner_name) || 'Member'} (Rs. ${payout})` : 'Not announced yet'}`);
  doc.text(`Total Payment Submissions: ${payments.length}`);
  doc.moveDown();

  // Table header
  doc.fontSize(11).fillColor('#16a34a').text('Member Payments / Ledger:', { underline: true });
  doc.fillColor('#000').moveDown(0.5);

  payments.forEach((p, i) => {
    const statusTag = p.status === 'approved' ? '[APPROVED]' : p.status === 'rejected' ? '[REJECTED]' : '[PENDING]';
    const memberLabel = safePdfText(p.member_name) || `Member #${p.user_id}`;
    doc.fontSize(9.5).text(
      `${i + 1}. ${memberLabel} (${p.member_phone}) | Rs. ${p.amount} | ${statusTag} | Ref: ${safePdfText(p.reference_no) || '-'}`
    );
  });

  if (expenses.length > 0) {
    doc.moveDown();
    doc.fontSize(11).fillColor('#dc2626').text('Committee Expenses (This Month):', { underline: true });
    doc.fillColor('#000').moveDown(0.5);
    expenses.forEach((ex, i) => {
      const expTitle = safePdfText(ex.title) || `Expense #${ex.id}`;
      const expNote = safePdfText(ex.note);
      doc.fontSize(9.5).text(
        `${i + 1}. ${exp.expense_date} | ${expTitle} | Rs. ${parseFloat(ex.amount || 0).toFixed(2)}${expNote ? ` | Note: ${expNote}` : ''}`
      );
    });
  }

  doc.moveDown();
  doc.fontSize(9).fillColor('#888').text(`Generated on: ${new Date().toLocaleString()}`, { align: 'right' });

  doc.end();
});

// Export CSV (Excel-compatible UTF-8 BOM) for Full Khata Ledger or Monthly Report
router.get('/export-csv', authMiddleware, adminOnly, (req, res) => {
  try {
    const exportType = req.query.type === 'monthly' ? 'monthly' : 'ledger';
    const lines = [];

    if (exportType === 'monthly') {
      const now = new Date();
      const rawM = parseInt(req.query.month, 10) || (now.getMonth() + 1);
      const m = rawM >= 1 && rawM <= 12 ? rawM : (now.getMonth() + 1);
      const y = parseInt(req.query.year, 10) || now.getFullYear();
      const payments = db.prepare(`
        SELECT p.*, u.name as member_name, u.phone as member_phone
        FROM payments p
        JOIN users u ON p.user_id = u.id
        WHERE p.month = ? AND p.year = ?
        ORDER BY u.name
      `).all(m, y);
      const expenses = getMonthExpenses(m, y);

      lines.push(['Apna Club Monthly Report', `${MONTH_NAMES[m]} ${y}`].map(csvCell).join(','));
      lines.push('');
      lines.push(['Member Name', 'Phone', 'Installment (Rs)', 'Late Fine (Rs)', 'Repayment (Rs)', 'Status', 'UTR / Reference', 'Submitted At'].map(csvCell).join(','));
      for (const p of payments) {
        lines.push([
          p.member_name,
          p.member_phone,
          p.amount || 0,
          p.late_fine || 0,
          p.repayment_amount || 0,
          p.status,
          p.reference_no || '',
          p.submitted_at || ''
        ].map(csvCell).join(','));
      }

      lines.push('');
      lines.push(['Committee Expenses', `${MONTH_NAMES[m]} ${y}`].map(csvCell).join(','));
      lines.push(['Date', 'Title', 'Amount (Rs)', 'Note'].map(csvCell).join(','));
      for (const ex of expenses) {
        lines.push([ex.expense_date, ex.title, ex.amount || 0, ex.note || ''].map(csvCell).join(','));
      }

      const csvBody = '\uFEFF' + lines.join('\r\n');
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename=apna-club-${MONTH_NAMES[m]}-${y}.csv`);
      return res.send(csvBody);
    }

    // Full Khata Ledger CSV
    const members = getMembersWithLedger(db);
    const totals = calculateOverallTotals(members, db);
    let allExpenses = [];
    try {
      allExpenses = db.prepare('SELECT * FROM committee_expenses ORDER BY expense_date DESC, id DESC').all();
    } catch (e) {}

    lines.push(['Apna Club - Full Khata Ledger Export', new Date().toISOString().slice(0, 10)].map(csvCell).join(','));
    lines.push('');
    lines.push(['Overall Summary', 'Amount (Rs)'].map(csvCell).join(','));
    lines.push(['Total Credit (Installments)', totals.overallTotalCredit].map(csvCell).join(','));
    lines.push(['Total Late Fine Collected', totals.overallTotalLateFine].map(csvCell).join(','));
    lines.push(['Total Late Fine Due', totals.overallTotalLateFineDue].map(csvCell).join(','));
    lines.push(['Total Winner Payout (Debit)', totals.overallTotalDebit].map(csvCell).join(','));
    lines.push(['Total Committee Expenses', totals.overallTotalExpense].map(csvCell).join(','));
    lines.push(['Club Net Balance', totals.overallNetBalance].map(csvCell).join(','));

    lines.push('');
    lines.push(['Member Name', 'Phone', 'Role', 'Status', 'Total Credit (Rs)', 'Late Fine Paid (Rs)', 'Late Fine Due (Rs)', 'Total Debit (Rs)', 'Rounds Won'].map(csvCell).join(','));
    for (const mem of members) {
      lines.push([
        mem.name,
        mem.phone,
        mem.role,
        mem.status,
        mem.total_credit || 0,
        mem.total_late_fine || 0,
        mem.late_fine_due || 0,
        mem.total_debit || 0,
        mem.rounds_won_info || '0'
      ].map(csvCell).join(','));
    }

    lines.push('');
    lines.push(['Committee Expenses History'].map(csvCell).join(','));
    lines.push(['Date', 'Title', 'Amount (Rs)', 'Note'].map(csvCell).join(','));
    for (const ex of allExpenses) {
      lines.push([ex.expense_date, ex.title, ex.amount || 0, ex.note || ''].map(csvCell).join(','));
    }

    const csvBody = '\uFEFF' + lines.join('\r\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename=apna-club-full-ledger-${new Date().toISOString().slice(0, 10)}.csv`);
    return res.send(csvBody);
  } catch (err) {
    console.error('Export CSV error:', err);
    res.status(500).json({ error: 'CSV निर्यात करने में त्रुटि: ' + err.message });
  }
});

// Full database JSON backup (For Admin UI and Cloud Migration)
router.get('/backup-data', allowAdminOrSecret, (req, res) => {
  try {
    const users = db.prepare('SELECT * FROM users').all();
    const payments = db.prepare('SELECT * FROM payments').all();
    const committee_rounds = db.prepare('SELECT * FROM committee_rounds').all();
    const settings = db.prepare('SELECT * FROM settings').all();
    let late_fines = [];
    let payout_requests = [];
    let notifications = [];
    let committee_expenses = [];
    let activity_logs = [];

    try { late_fines = db.prepare('SELECT * FROM late_fines').all(); } catch (e) {}
    try { payout_requests = db.prepare('SELECT * FROM payout_requests').all(); } catch (e) {}
    try { notifications = db.prepare('SELECT * FROM notifications').all(); } catch (e) {}
    try { committee_expenses = db.prepare('SELECT * FROM committee_expenses').all(); } catch (e) {}
    try { activity_logs = db.prepare('SELECT * FROM activity_logs').all(); } catch (e) {}

    const backupPayload = {
      app: 'Apna Club',
      version: '1.0.0',
      timestamp: new Date().toISOString(),
      counts: {
        users: users.length,
        payments: payments.length,
        committee_rounds: committee_rounds.length,
        settings: settings.length,
        late_fines: late_fines.length,
        payout_requests: payout_requests.length,
        notifications: notifications.length,
        committee_expenses: committee_expenses.length,
        activity_logs: activity_logs.length
      },
      data: {
        users,
        payments,
        committee_rounds,
        settings,
        late_fines,
        payout_requests,
        notifications,
        committee_expenses,
        activity_logs
      }
    };

    if (req.query.download === 'true') {
      const filename = `apna-club-backup-${new Date().toISOString().slice(0, 10)}.json`;
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Content-Disposition', `attachment; filename=${filename}`);
      return res.send(JSON.stringify(backupPayload, null, 2));
    }

    res.json(backupPayload);
  } catch (err) {
    console.error('Backup error:', err);
    res.status(500).json({ error: 'डेटा बैकअप तैयार करने में त्रुटि: ' + err.message });
  }
});

// Download actual SQLite database file (.db)
router.get('/download-db', allowAdminOrSecret, (req, res) => {
  try {
    const { dbPath: persistentDbPath } = require('../utils/storagePath');
    const possiblePaths = [
      persistentDbPath,
      db.name,
      '/app/data/kameti.db',
      path.join(__dirname, '../kameti.db'),
      path.join(__dirname, '../../kameti.db'),
      path.join(process.cwd(), 'kameti.db')
    ];

    let dbPath = null;
    for (const p of possiblePaths) {
      if (p && fs.existsSync(p)) {
        dbPath = p;
        break;
      }
    }

    if (!dbPath) {
      return res.status(404).json({ error: 'डेटाबेस फ़ाइल सर्वर पर नहीं मिली।' });
    }

    const filename = `kameti-backup-${new Date().toISOString().slice(0, 10)}.db`;
    res.download(dbPath, filename);
  } catch (err) {
    console.error('Download DB error:', err);
    res.status(500).json({ error: 'डेटाबेस फ़ाइल डाउनलोड करने में त्रुटि: ' + err.message });
  }
});

// Restore full database from backup JSON (Strict zero data loss guarantee)
router.post('/restore-data', allowAdminOrSecret, (req, res) => {
  try {
    const { data } = req.body;
    if (!data) return res.status(400).json({ error: 'बैकअप डेटा नहीं मिला।' });

    const insertUser = db.prepare(`
      INSERT OR REPLACE INTO users (id, name, phone, email, password, role, status, created_at, profile_photo, security_hint, custom_credit, custom_debit, custom_late_fine, custom_late_fine_due, permissions)
      VALUES (@id, @name, @phone, @email, @password, @role, @status, @created_at, @profile_photo, @security_hint, @custom_credit, @custom_debit, @custom_late_fine, @custom_late_fine_due, @permissions)
    `);

    const insertPayment = db.prepare(`
      INSERT OR REPLACE INTO payments (id, user_id, amount, late_fine, screenshot_path, reference_no, note, month, year, status, admin_note, submitted_at, reviewed_at, repayment_amount)
      VALUES (@id, @user_id, @amount, @late_fine, @screenshot_path, @reference_no, @note, @month, @year, @status, @admin_note, @submitted_at, @reviewed_at, @repayment_amount)
    `);

    const insertRound = db.prepare(`
      INSERT OR REPLACE INTO committee_rounds (id, month, year, winner_user_id, total_collected, payout_amount, notes, created_at)
      VALUES (@id, @month, @year, @winner_user_id, @total_collected, @payout_amount, @notes, @created_at)
    `);

    const insertSetting = db.prepare(`
      INSERT OR REPLACE INTO settings (key, value) VALUES (@key, @value)
    `);

    let insertFine = null;
    try {
      insertFine = db.prepare(`
        INSERT OR REPLACE INTO late_fines (id, user_id, amount, month, year, reason, status, payment_id, created_at, paid_at)
        VALUES (@id, @user_id, @amount, @month, @year, @reason, @status, @payment_id, @created_at, @paid_at)
      `);
    } catch (e) {}

    let insertPayout = null;
    try {
      insertPayout = db.prepare(`
        INSERT OR REPLACE INTO payout_requests (id, user_id, month, year, requested_amount, reason, status, created_at)
        VALUES (@id, @user_id, @month, @year, @requested_amount, @reason, @status, @created_at)
      `);
    } catch (e) {}

    let insertNotification = null;
    try {
      insertNotification = db.prepare(`
        INSERT OR REPLACE INTO notifications (id, user_id, title, message, type, is_read, created_at)
        VALUES (@id, @user_id, @title, @message, @type, @is_read, @created_at)
      `);
    } catch (e) {}

    let insertExpense = null;
    try {
      insertExpense = db.prepare(`
        INSERT OR REPLACE INTO committee_expenses (id, title, amount, expense_date, note, receipt_path, created_by, created_at)
        VALUES (@id, @title, @amount, @expense_date, @note, @receipt_path, @created_by, @created_at)
      `);
    } catch (e) {}

    let insertActivityLog = null;
    try {
      insertActivityLog = db.prepare(`
        INSERT OR REPLACE INTO activity_logs (id, actor_id, actor_name, actor_role, action_type, target_name, details, created_at)
        VALUES (@id, @actor_id, @actor_name, @actor_role, @action_type, @target_name, @details, @created_at)
      `);
    } catch (e) {}

    const restoreTransaction = db.transaction(() => {
      if (Array.isArray(data.users)) {
        for (const u of data.users) {
          insertUser.run({
            id: u.id,
            name: u.name,
            phone: u.phone,
            email: u.email || null,
            password: u.password,
            role: u.role || 'member',
            status: u.status || 'active',
            created_at: u.created_at || new Date().toISOString(),
            profile_photo: u.profile_photo || null,
            security_hint: u.security_hint || null,
            custom_credit: u.custom_credit ?? null,
            custom_debit: u.custom_debit ?? null,
            custom_late_fine: u.custom_late_fine ?? null,
            custom_late_fine_due: u.custom_late_fine_due ?? null,
            permissions: u.permissions || null
          });
        }
      }

      if (Array.isArray(data.payments)) {
        for (const p of data.payments) {
          insertPayment.run({
            id: p.id,
            user_id: p.user_id,
            amount: p.amount,
            late_fine: p.late_fine || 0,
            screenshot_path: p.screenshot_path || null,
            reference_no: p.reference_no || null,
            note: p.note || null,
            month: p.month,
            year: p.year,
            status: p.status || 'pending',
            admin_note: p.admin_note || null,
            submitted_at: p.submitted_at || new Date().toISOString(),
            reviewed_at: p.reviewed_at || null,
            repayment_amount: p.repayment_amount || 0
          });
        }
      }

      if (Array.isArray(data.committee_rounds)) {
        for (const r of data.committee_rounds) {
          insertRound.run({
            id: r.id,
            month: r.month,
            year: r.year,
            winner_user_id: r.winner_user_id || null,
            total_collected: r.total_collected || 0,
            payout_amount: r.payout_amount || 0,
            notes: r.notes || null,
            created_at: r.created_at || new Date().toISOString()
          });
        }
      }

      if (Array.isArray(data.settings)) {
        for (const s of data.settings) {
          insertSetting.run({ key: s.key, value: s.value });
        }
      }

      if (insertFine && Array.isArray(data.late_fines)) {
        for (const f of data.late_fines) {
          insertFine.run({
            id: f.id,
            user_id: f.user_id,
            amount: f.amount,
            month: f.month,
            year: f.year,
            reason: f.reason || null,
            status: f.status || 'unpaid',
            payment_id: f.payment_id || null,
            created_at: f.created_at || new Date().toISOString(),
            paid_at: f.paid_at || null
          });
        }
      }

      if (insertPayout && Array.isArray(data.payout_requests)) {
        for (const pr of data.payout_requests) {
          insertPayout.run({
            id: pr.id,
            user_id: pr.user_id,
            month: pr.month,
            year: pr.year,
            requested_amount: pr.requested_amount,
            reason: pr.reason || null,
            status: pr.status || 'pending',
            created_at: pr.created_at || new Date().toISOString()
          });
        }
      }

      if (insertNotification && Array.isArray(data.notifications)) {
        for (const n of data.notifications) {
          insertNotification.run({
            id: n.id,
            user_id: n.user_id,
            title: n.title,
            message: n.message,
            type: n.type || 'info',
            is_read: n.is_read || 0,
            created_at: n.created_at || new Date().toISOString()
          });
        }
      }

      if (insertExpense && Array.isArray(data.committee_expenses)) {
        for (const ex of data.committee_expenses) {
          insertExpense.run({
            id: ex.id,
            title: ex.title,
            amount: ex.amount || 0,
            expense_date: ex.expense_date || new Date().toISOString().slice(0, 10),
            note: ex.note || null,
            receipt_path: ex.receipt_path || null,
            created_by: ex.created_by || null,
            created_at: ex.created_at || new Date().toISOString()
          });
        }
      }

      if (insertActivityLog && Array.isArray(data.activity_logs)) {
        for (const lg of data.activity_logs) {
          insertActivityLog.run({
            id: lg.id,
            actor_id: lg.actor_id || null,
            actor_name: lg.actor_name || 'Admin',
            actor_role: lg.actor_role || 'admin',
            action_type: lg.action_type || 'info',
            target_name: lg.target_name || null,
            details: lg.details || '',
            created_at: lg.created_at || new Date().toISOString()
          });
        }
      }
    });

    restoreTransaction();
    res.json({
      message: 'डेटा सफलतापूर्वक रिस्टोर हो गया! ✅',
      restored: {
        users: (data.users || []).length,
        payments: (data.payments || []).length,
        committee_rounds: (data.committee_rounds || []).length,
        committee_expenses: (data.committee_expenses || []).length,
        activity_logs: (data.activity_logs || []).length
      }
    });
  } catch (err) {
    console.error('Restore error:', err);
    res.status(500).json({ error: 'डेटा रिस्टोर करने में त्रुटि: ' + err.message });
  }
});

// Get Audit / Activity Log (Main Admin Only)
router.get('/activity-logs', authMiddleware, adminOnly, (req, res) => {
  try {
    const limit = Math.min(500, Math.max(10, parseInt(req.query.limit, 10) || 200));
    const logs = db.prepare(`
      SELECT * FROM activity_logs
      ORDER BY id DESC
      LIMIT ?
    `).all(limit);

    res.json({ data: logs });
  } catch (err) {
    console.error('Activity logs fetch error:', err);
    res.status(500).json({ error: 'Activity logs load nahi huye: ' + err.message });
  }
});

module.exports = router;
