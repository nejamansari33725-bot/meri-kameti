const jwt = require('jsonwebtoken');
const db = require('../database');

const PERMISSION_KEYS = [
  'can_approve_payments',
  'can_add_cash',
  'can_send_reminders',
  'can_add_expenses',
  'can_approve_members'
];

function parsePermissions(raw) {
  const result = {};
  for (const k of PERMISSION_KEYS) result[k] = false;
  if (!raw) return result;
  try {
    const obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (obj && typeof obj === 'object') {
      for (const k of PERMISSION_KEYS) {
        result[k] = Boolean(obj[k]);
      }
    }
  } catch (e) {}
  return result;
}

function authMiddleware(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Token nahi mila. Login karein.' });
  }
  const token = authHeader.split(' ')[1];
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET || 'mera_kameti_fallback_secret_2024');
    req.user = decoded;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Token invalid hai. Dobara login karein.' });
  }
}

function adminOnly(req, res, next) {
  if (req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Sirf admin yeh kar sakta hai.' });
  }
  next();
}

function requirePermission(permissionKey) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Login zaroori hai.' });
    }
    if (req.user.role === 'admin') {
      return next();
    }
    try {
      const dbUser = db.prepare('SELECT id, name, role, status, permissions FROM users WHERE id = ?').get(req.user.id);
      if (!dbUser || dbUser.status !== 'active') {
        return res.status(403).json({ error: 'Aapka account active nahi hai.' });
      }
      if (dbUser.role === 'admin') {
        return next();
      }
      const perms = parsePermissions(dbUser.permissions);
      if (perms[permissionKey]) {
        req.user.name = dbUser.name;
        req.userPermissions = perms;
        return next();
      }
      return res.status(403).json({ error: 'Aapko is kaam ki permission nahi di gayi hai. Sirf Main Admin ya authorized Helper kar sakta hai.' });
    } catch (err) {
      return res.status(500).json({ error: 'Permission check error.' });
    }
  };
}

module.exports = {
  authMiddleware,
  adminOnly,
  requirePermission,
  parsePermissions,
  PERMISSION_KEYS
};
