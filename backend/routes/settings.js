const express = require('express');
const router = express.Router();
const db = require('../database');
const { authMiddleware, adminOnly } = require('../middleware/auth');
const { createImageUpload, persistUploadedFile } = require('../utils/uploadHelper');
const { logActivity } = require('../utils/auditHelper');

const upload = createImageUpload('Sirf images allow hain (jpg, png, webp).');

// Get settings (public for all authenticated members and guests)
router.get('/', (req, res) => {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const settings = {};
  rows.forEach(r => { settings[r.key] = r.value; });
  res.json({ data: settings });
});

// Update settings (Admin only)
router.put('/', authMiddleware, adminOnly, upload.single('qr_image'), async (req, res) => {
  const {
    committee_name,
    upi_id,
    upi_name,
    default_late_fine,
    whatsapp_group_link,
    monthly_amount,
    due_day,
    total_months,
    rules_note
  } = req.body;
  
  const upsert = db.prepare(`
    INSERT INTO settings (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `);

  if (committee_name !== undefined) upsert.run('committee_name', committee_name);
  if (upi_id !== undefined) upsert.run('upi_id', upi_id);
  if (upi_name !== undefined) upsert.run('upi_name', upi_name);
  if (default_late_fine !== undefined) upsert.run('default_late_fine', default_late_fine);
  if (whatsapp_group_link !== undefined) upsert.run('whatsapp_group_link', whatsapp_group_link);
  if (monthly_amount !== undefined) upsert.run('monthly_amount', String(monthly_amount));
  if (due_day !== undefined) upsert.run('due_day', String(due_day));
  if (total_months !== undefined) upsert.run('total_months', String(total_months));
  if (rules_note !== undefined) upsert.run('rules_note', String(rules_note));

  if (req.file) {
    const qrUrl = await persistUploadedFile(req.file, 'qr', db);
    if (qrUrl) upsert.run('qr_code_url', qrUrl);
  }

  // Fetch updated settings
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const updated = {};
  rows.forEach(r => { updated[r.key] = r.value; });

  logActivity(
    db,
    req.user,
    'settings_updated',
    committee_name || 'Apna Club',
    `कमिटी नियम/सेटिंग्स अपडेट (लेट फाइन: ₹${default_late_fine ?? '-'}, किश्त: ₹${monthly_amount || '-'}, अंतिम तारीख: ${due_day || '-'})`
  );

  res.json({ message: 'Settings successfully update ho gayi! ✅', data: updated });
});

module.exports = router;
