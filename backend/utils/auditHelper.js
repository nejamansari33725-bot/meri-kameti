const MAX_ACTIVITY_LOGS = 500;

function trimActivityLogs(db) {
  try {
    db.prepare(`
      DELETE FROM activity_logs
      WHERE id NOT IN (SELECT id FROM activity_logs ORDER BY id DESC LIMIT ?)
    `).run(MAX_ACTIVITY_LOGS);
  } catch (err) {
    console.warn('Activity log trim warning:', err.message);
  }
}

/**
 * Record an important Admin or Helper action in activity_logs for complete audit transparency.
 * Wrapped in try/catch so logging never breaks primary operations.
 */
function logActivity(db, actor, actionType, targetName, details) {
  if (!db) return;
  try {
    const actorId = actor?.id || null;
    const actorName = actor?.name || 'Admin';
    const actorRole = actor?.role === 'admin' ? 'admin' : 'helper';
    db.prepare(`
      INSERT INTO activity_logs (actor_id, actor_name, actor_role, action_type, target_name, details)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(actorId, actorName, actorRole, actionType, targetName || null, details || '');
    trimActivityLogs(db);
  } catch (err) {
    console.warn('Activity log write warning:', err.message);
  }
}

module.exports = {
  logActivity,
  trimActivityLogs
};
