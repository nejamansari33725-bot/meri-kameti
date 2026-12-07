/**
 * Shared helper to insert an in-app notification for a user and keep the table compact.
 */
function createNotification(db, userId, title, message, type = 'info') {
  if (!db || !userId) return;
  try {
    db.prepare(`
      INSERT INTO notifications (user_id, title, message, type)
      VALUES (?, ?, ?, ?)
    `).run(userId, title, message, type);

    // Keep at most the newest 200 notifications globally so live_data.json stays small
    db.prepare(`
      DELETE FROM notifications
      WHERE id NOT IN (SELECT id FROM notifications ORDER BY id DESC LIMIT 200)
    `).run();
  } catch (err) {
    console.warn('Notification insert warning:', err.message);
  }
}

/**
 * Notify all active admins (usually MD NEJAM ANSARI).
 */
function notifyAdmins(db, title, message, type = 'info') {
  if (!db) return;
  try {
    const admins = db.prepare("SELECT id FROM users WHERE role = 'admin' AND status = 'active'").all();
    for (const admin of admins) {
      createNotification(db, admin.id, title, message, type);
    }
  } catch (err) {
    console.warn('Admin notification warning:', err.message);
  }
}

module.exports = {
  createNotification,
  notifyAdmins
};
