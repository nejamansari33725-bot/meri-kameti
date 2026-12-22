const express = require('express');
const router = express.Router();
const db = require('../database');
const { authMiddleware, adminOnly, requirePermission } = require('../middleware/auth');
const { createImageUpload, persistUploadedFile } = require('../utils/uploadHelper');
const { notifyAllMembers, notifyAdmins } = require('../utils/notifyHelper');
const { logActivity } = require('../utils/auditHelper');

const upload = createImageUpload('रसीद (Receipt) के लिए सिर्फ इमेज फाइल (jpg, png, gif, webp) अपलोड करें।');

// Get all committee expenses (Admin + Active Members read-only)
router.get('/', authMiddleware, (req, res) => {
  try {
    const expenses = db.prepare(`
      SELECT ce.*, u.name as created_by_name
      FROM committee_expenses ce
      LEFT JOIN users u ON ce.created_by = u.id
      ORDER BY ce.expense_date DESC, ce.id DESC
    `).all();

    const totalExpense = expenses.reduce((sum, e) => sum + (parseFloat(e.amount) || 0), 0);

    res.json({
      data: {
        expenses,
        totalExpense,
        count: expenses.length
      }
    });
  } catch (err) {
    console.error('Get expenses error:', err);
    res.status(500).json({ error: 'खर्च सूची लोड करने में समस्या आई।' });
  }
});

// Add new committee expense (Main Admin or Expense-Helper)
router.post('/', authMiddleware, requirePermission('can_add_expenses'), upload.single('receipt'), async (req, res) => {
  try {
    const { title, amount, expense_date, note } = req.body;
    const cleanTitle = (title || '').trim();
    const numericAmount = parseFloat(amount);

    if (!cleanTitle) {
      return res.status(400).json({ error: 'कृपया खर्च का नाम / विवरण लिखें (जैसे: चाय-नाश्ता, रजिस्टर)।' });
    }
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      return res.status(400).json({ error: 'कृपया सही रकम (₹) डालें जो 0 से ज़्यादा हो।' });
    }

    const cleanDate = (expense_date || '').trim() || new Date().toISOString().slice(0, 10);
    const cleanNote = (note || '').trim() || null;

    let receiptPath = null;
    if (req.file) {
      receiptPath = await persistUploadedFile(req.file, 'expense', db);
    }

    const result = db.prepare(`
      INSERT INTO committee_expenses (title, amount, expense_date, note, receipt_path, created_by)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(cleanTitle, numericAmount, cleanDate, cleanNote, receiptPath, req.user.id);

    const created = db.prepare(`
      SELECT ce.*, u.name as created_by_name
      FROM committee_expenses ce
      LEFT JOIN users u ON ce.created_by = u.id
      WHERE ce.id = ?
    `).get(result.lastInsertRowid);

    // Notify all active members about the committee expense
    const formattedAmt = numericAmount.toLocaleString('en-IN');
    const notifTitle = `💸 कमिटी खर्च जुड़ा: ₹${formattedAmt}`;
    const byLabel = req.user.role === 'admin' ? 'एडमिन' : `${req.user.name} (Co-Admin)`;
    const notifMsg = `${byLabel} ने कमिटी खाते से ₹${formattedAmt} का खर्च जोड़ा है — "${cleanTitle}" (${cleanDate})${cleanNote ? ` • नोट: ${cleanNote}` : ''}। यह राशि कमिटी के नेट बैलेंस से कटेगी।`;
    const notifiedCount = notifyAllMembers(db, notifTitle, notifMsg, 'expense');

    if (req.user.role !== 'admin') {
      notifyAdmins(
        db,
        `🛡️ Co-Admin अपडेट: कमिटी खर्च जुड़ा`,
        `${req.user.name} (Co-Admin) ने ₹${formattedAmt} का खर्च "${cleanTitle}" (${cleanDate}) जोड़ा है।`,
        'expense'
      );
    }

    logActivity(
      db,
      req.user,
      'expense_added',
      cleanTitle,
      `₹${formattedAmt} कमिटी खर्च जोड़ा (${cleanDate})${cleanNote ? ` • नोट: ${cleanNote}` : ''}`
    );

    res.status(201).json({
      message: `₹${formattedAmt} का कमिटी खर्च सफलतापूर्वक जुड़ गया और ${notifiedCount} सदस्यों को सूचना भेज दी गई! ✅`,
      data: created,
      notifiedCount
    });
  } catch (err) {
    console.error('Add expense error:', err);
    res.status(500).json({ error: 'खर्च जोड़ने में समस्या आई: ' + err.message });
  }
});

// Update committee expense (Admin Only)
router.put('/:id', authMiddleware, adminOnly, upload.single('receipt'), async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    const existing = db.prepare('SELECT * FROM committee_expenses WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ error: 'यह खर्च रिकॉर्ड नहीं मिला।' });
    }

    const cleanTitle = (req.body.title !== undefined ? req.body.title : existing.title || '').trim();
    const numericAmount = req.body.amount !== undefined ? parseFloat(req.body.amount) : parseFloat(existing.amount);

    if (!cleanTitle) {
      return res.status(400).json({ error: 'खर्च का विवरण खाली नहीं हो सकता।' });
    }
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      return res.status(400).json({ error: 'रकम 0 से ज़्यादा होनी चाहिए।' });
    }

    const cleanDate = (req.body.expense_date || existing.expense_date || '').trim() || new Date().toISOString().slice(0, 10);
    const cleanNote = req.body.note !== undefined ? (req.body.note || '').trim() || null : existing.note;

    let receiptPath = existing.receipt_path;
    if (req.body.remove_receipt === 'true') {
      receiptPath = null;
    }
    if (req.file) {
      receiptPath = await persistUploadedFile(req.file, 'expense', db);
    }

    db.prepare(`
      UPDATE committee_expenses
      SET title = ?, amount = ?, expense_date = ?, note = ?, receipt_path = ?
      WHERE id = ?
    `).run(cleanTitle, numericAmount, cleanDate, cleanNote, receiptPath, id);

    const updated = db.prepare(`
      SELECT ce.*, u.name as created_by_name
      FROM committee_expenses ce
      LEFT JOIN users u ON ce.created_by = u.id
      WHERE ce.id = ?
    `).get(id);

    logActivity(
      db,
      req.user,
      'expense_edited',
      cleanTitle,
      `कमिटी खर्च अपडेट किया: ₹${numericAmount.toLocaleString('en-IN')} (${cleanDate})`
    );

    res.json({
      message: 'कमिटी खर्च अपडेट हो गया! ✅',
      data: updated
    });
  } catch (err) {
    console.error('Update expense error:', err);
    res.status(500).json({ error: 'खर्च अपडेट करने में समस्या आई: ' + err.message });
  }
});

// Delete committee expense (Admin Only)
router.delete('/:id', authMiddleware, adminOnly, (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    const existing = db.prepare('SELECT * FROM committee_expenses WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ error: 'यह खर्च रिकॉर्ड नहीं मिला।' });
    }

    db.prepare('DELETE FROM committee_expenses WHERE id = ?').run(id);
    logActivity(
      db,
      req.user,
      'expense_deleted',
      existing.title,
      `₹${Number(existing.amount || 0).toLocaleString('en-IN')} का कमिटी खर्च हटाया गया`
    );
    res.json({ message: 'कमिटी खर्च हटा दिया गया और नेट बैलेंस अपडेट हो गया। 🗑️' });
  } catch (err) {
    console.error('Delete expense error:', err);
    res.status(500).json({ error: 'खर्च हटाने में समस्या आई।' });
  }
});

module.exports = router;
