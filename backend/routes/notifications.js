const express = require('express');
const router = express.Router();
const db = require('../database');
const { authMiddleware, adminOnly } = require('../middleware/auth');
const { notifyAllMembers } = require('../utils/notifyHelper');
const { getPublicVapidKey, sendDirectPushBatch } = require('../utils/pushHelper');

// Get current user's notifications
router.get('/', authMiddleware, (req, res) => {
  try {
    const list = db.prepare(`
      SELECT * FROM notifications 
      WHERE user_id = ? 
      ORDER BY created_at DESC 
      LIMIT 30
    `).all(req.user.id);

    const unreadCount = db.prepare(`
      SELECT COUNT(*) as count FROM notifications 
      WHERE user_id = ? AND is_read = 0
    `).get(req.user.id);

    res.json({
      data: list,
      unreadCount: unreadCount.count
    });
  } catch (err) {
    res.status(500).json({ error: 'Notifications load nahi huye: ' + err.message });
  }
});

// Mark single notification as read
router.put('/:id/read', authMiddleware, (req, res) => {
  try {
    db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?')
      .run(req.params.id, req.user.id);
    res.json({ message: 'Marked as read' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Mark all as read
router.put('/read-all', authMiddleware, (req, res) => {
  try {
    db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?')
      .run(req.user.id);
    res.json({ message: 'All marked as read' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Broadcast notification from Admin to all active members
router.post('/broadcast', authMiddleware, adminOnly, (req, res) => {
  const { title, message } = req.body;
  if (!title || !title.trim() || !message || !message.trim()) {
    return res.status(400).json({ error: 'सूचना का शीर्षक (Title) और संदेश (Message) दोनों लिखना जरूरी है।' });
  }

  const sentCount = notifyAllMembers(
    db,
    `📢 ${title.trim()}`,
    message.trim(),
    'admin_broadcast'
  );

  res.json({
    message: `सभी ${sentCount} सक्रिय सदस्यों को नोटिफिकेशन भेज दिया गया! 🔔✅`,
    sentCount
  });
});

// Get public VAPID key + current device push status
router.get('/push-config', authMiddleware, (req, res) => {
  const publicKey = getPublicVapidKey();
  const subCount = db.prepare('SELECT COUNT(*) as count FROM push_subscriptions WHERE user_id = ?').get(req.user.id);
  res.json({
    enabled: Boolean(publicKey),
    publicKey: publicKey || null,
    deviceCount: Number(subCount?.count || 0)
  });
});

// Subscribe current device for Web Push notifications
router.post('/push-subscribe', authMiddleware, (req, res) => {
  try {
    const { subscription } = req.body || {};
    const endpoint = String(subscription?.endpoint || '').trim();
    const p256dh = String(subscription?.keys?.p256dh || '').trim();
    const auth = String(subscription?.keys?.auth || '').trim();

    if (!endpoint.startsWith('https://') || !p256dh || !auth) {
      return res.status(400).json({ error: 'अमान्य Push Subscription डेटा।' });
    }

    const userAgent = String(req.headers['user-agent'] || '').slice(0, 220);
    const existing = db.prepare('SELECT id, user_id, p256dh, auth FROM push_subscriptions WHERE endpoint = ?').get(endpoint);

    if (existing) {
      const unchanged =
        Number(existing.user_id) === Number(req.user.id) &&
        existing.p256dh === p256dh &&
        existing.auth === auth;
      if (!unchanged) {
        db.prepare(`
          UPDATE push_subscriptions
          SET user_id = ?, p256dh = ?, auth = ?, user_agent = ?, updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `).run(req.user.id, p256dh, auth, userAgent, existing.id);
      }
    } else {
      db.prepare(`
        INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
        VALUES (?, ?, ?, ?, ?)
      `).run(req.user.id, endpoint, p256dh, auth, userAgent);
    }

    res.json({ message: 'फ़ोन नोटिफिकेशन सफलतापूर्वक चालू हो गया! 🔔✅' });
  } catch (err) {
    res.status(500).json({ error: 'Push subscribe error: ' + err.message });
  }
});

// Unsubscribe current device
router.post('/push-unsubscribe', authMiddleware, (req, res) => {
  try {
    const endpoint = String(req.body?.endpoint || '').trim();
    if (endpoint) {
      db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?').run(endpoint, req.user.id);
    } else {
      db.prepare('DELETE FROM push_subscriptions WHERE user_id = ?').run(req.user.id);
    }
    res.json({ message: 'इस डिवाइस से फ़ोन नोटिफिकेशन बंद कर दिया गया।' });
  } catch (err) {
    res.status(500).json({ error: 'Push unsubscribe error: ' + err.message });
  }
});

// Send a test push alert to the current user's subscribed devices
router.post('/push-test', authMiddleware, async (req, res) => {
  try {
    if (!getPublicVapidKey()) {
      return res.status(503).json({ error: 'Server par Push Notification abhi configure nahi hai.' });
    }
    const result = await sendDirectPushBatch(db, [{
      userId: req.user.id,
      title: '🔔 Apna Club अलर्ट चालू है!',
      message: 'अब पेमेंट, लेट फाइन, रिमाइंडर और विनर के अलर्ट सीधे आपके फ़ोन स्क्रीन पर आएंगे। ✅',
      type: 'info'
    }]);
    if (result.attempted === 0) {
      return res.status(400).json({ error: 'पहले इस फ़ोन पर Notification Allow करें।' });
    }
    res.json({ message: 'टेस्ट नोटिफिकेशन भेज दिया गया! फ़ोन स्क्रीन चेक करें। 📲', result });
  } catch (err) {
    res.status(500).json({ error: 'Test push failed: ' + err.message });
  }
});

module.exports = router;
