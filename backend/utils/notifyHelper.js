const MAX_NOTIFICATIONS = 500;
const { queuePushNotification } = require('./pushHelper');

function trimNotifications(db) {
  try {
    db.prepare(`
      DELETE FROM notifications
      WHERE id NOT IN (SELECT id FROM notifications ORDER BY id DESC LIMIT ?)
    `).run(MAX_NOTIFICATIONS);
  } catch (err) {
    console.warn('Notification trim warning:', err.message);
  }
}

/**
 * Insert a single notification row without trimming (use trimNotifications after batch inserts).
 */
function insertNotificationRaw(db, userId, title, message, type = 'info') {
  db.prepare(`
    INSERT INTO notifications (user_id, title, message, type)
    VALUES (?, ?, ?, ?)
  `).run(userId, title, message, type);
  queuePushNotification(userId, title, message, type);
}

/**
 * Shared helper to insert an in-app notification for a user and keep the table compact.
 */
function createNotification(db, userId, title, message, type = 'info') {
  if (!db || !userId) return;
  try {
    insertNotificationRaw(db, userId, title, message, type);
    trimNotifications(db);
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
      insertNotificationRaw(db, admin.id, title, message, type);
    }
    if (admins.length > 0) trimNotifications(db);
  } catch (err) {
    console.warn('Admin notification warning:', err.message);
  }
}

/**
 * Notify all active members (optionally excluding one user who already received a personal alert).
 * Returns the number of members notified.
 */
function notifyAllMembers(db, title, message, type = 'admin_broadcast', excludeUserId = null) {
  if (!db) return 0;
  try {
    const members = db.prepare("SELECT id FROM users WHERE role = 'member' AND status = 'active'").all();
    let count = 0;
    for (const m of members) {
      if (excludeUserId && Number(m.id) === Number(excludeUserId)) continue;
      insertNotificationRaw(db, m.id, title, message, type);
      count++;
    }
    if (count > 0) trimNotifications(db);
    return count;
  } catch (err) {
    console.warn('Broadcast notification warning:', err.message);
    return 0;
  }
}

module.exports = {
  createNotification,
  notifyAdmins,
  notifyAllMembers,
  insertNotificationRaw,
  trimNotifications
};
