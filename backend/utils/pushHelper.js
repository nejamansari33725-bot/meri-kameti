let webPush = null;
try {
  webPush = require('web-push');
} catch (err) {
  console.warn('web-push module not available:', err.message);
}

const pendingPushQueue = [];
let vapidConfiguredFor = null;

function getVapidKeys() {
  const publicKey = (process.env.VAPID_PUBLIC_KEY || '').trim();
  const privateKey = (process.env.VAPID_PRIVATE_KEY || '').trim();
  const subject = (process.env.VAPID_SUBJECT || 'mailto:apnaclub@merakameti.app').trim();
  return { publicKey, privateKey, subject };
}

function ensureVapidConfigured() {
  if (!webPush) return null;
  const { publicKey, privateKey, subject } = getVapidKeys();
  if (!publicKey || !privateKey) return null;
  const cacheKey = `${publicKey}:${subject}`;
  if (vapidConfiguredFor !== cacheKey) {
    try {
      webPush.setVapidDetails(subject, publicKey, privateKey);
      vapidConfiguredFor = cacheKey;
    } catch (err) {
      console.warn('Invalid VAPID configuration:', err.message);
      return null;
    }
  }
  return { publicKey, privateKey, subject };
}

function getPublicVapidKey() {
  const cfg = ensureVapidConfigured();
  return cfg ? cfg.publicKey : null;
}

function getTargetUrl(type, role) {
  if (type === 'expense') return '/expenses';
  if (type === 'payment_reminder') return '/pay';
  if (role === 'admin') {
    if (type === 'payment_pending') return '/admin/approvals';
    if (type === 'payout_request' || type === 'winner_announced') return '/admin/committee';
    return '/admin';
  }
  if (type === 'late_fine') return '/pay';
  if (type === 'payment_approved_broadcast' || type === 'late_fine_notice') return '/ledger';
  if (type === 'payment_approved' || type === 'payment_rejected') return '/history';
  return '/dashboard';
}

function queuePushNotification(userId, title, message, type = 'info') {
  if (!userId || !title) return;
  if (!ensureVapidConfigured()) return;
  pendingPushQueue.push({
    userId: Number(userId),
    title: String(title),
    message: String(message || ''),
    type: String(type || 'info')
  });
}

async function sendDirectPushBatch(db, items) {
  if (!db || !items || items.length === 0) return { attempted: 0, sent: 0, removed: 0 };
  if (!ensureVapidConfigured()) return { attempted: 0, sent: 0, removed: 0 };

  const userMetaCache = new Map();
  const tasks = [];
  let attempted = 0;
  let sent = 0;
  let removed = 0;

  for (const item of items) {
    if (!userMetaCache.has(item.userId)) {
      const userRow = db.prepare('SELECT role FROM users WHERE id = ?').get(item.userId);
      const subs = db.prepare('SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ?').all(item.userId);
      const unreadRow = db.prepare('SELECT COUNT(*) as count FROM notifications WHERE user_id = ? AND is_read = 0').get(item.userId);
      userMetaCache.set(item.userId, {
        role: userRow?.role || 'member',
        subs: subs || [],
        unreadCount: Number(unreadRow?.count || 0)
      });
    }

    const meta = userMetaCache.get(item.userId);
    if (!meta.subs.length) continue;

    const payload = JSON.stringify({
      title: item.title,
      body: item.message,
      type: item.type,
      url: getTargetUrl(item.type, meta.role),
      badgeCount: meta.unreadCount,
      tag: `apnaclub-${item.type}-${Date.now()}`
    });

    for (const sub of meta.subs) {
      attempted++;
      const pushSub = {
        endpoint: sub.endpoint,
        keys: { p256dh: sub.p256dh, auth: sub.auth }
      };
      const p = webPush.sendNotification(pushSub, payload, { TTL: 86400 })
        .then(() => { sent++; })
        .catch((err) => {
          if (err && (err.statusCode === 404 || err.statusCode === 410)) {
            try {
              db.prepare('DELETE FROM push_subscriptions WHERE id = ?').run(sub.id);
              removed++;
            } catch (e) {}
          } else {
            console.warn('Web push send warning:', err?.statusCode || err?.message);
          }
        });
      tasks.push(p);
    }
  }

  if (tasks.length === 0) return { attempted: 0, sent: 0, removed: 0 };

  await Promise.race([
    Promise.allSettled(tasks),
    new Promise((resolve) => setTimeout(resolve, 4500))
  ]);

  return { attempted, sent, removed };
}

async function flushQueuedPushNotifications(db) {
  if (pendingPushQueue.length === 0) return { attempted: 0, sent: 0, removed: 0 };
  const batch = pendingPushQueue.splice(0, pendingPushQueue.length);
  return sendDirectPushBatch(db, batch);
}

module.exports = {
  getPublicVapidKey,
  queuePushNotification,
  flushQueuedPushNotifications,
  sendDirectPushBatch
};
