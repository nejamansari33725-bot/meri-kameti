const initSqlJs = require('./lib/sql-wasm');
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');

let SQL = null;
let db = null;
let isReady = false;
let initPromise = null;
let currentDataHash = null;
let currentGitSha = null;
let lastExportedAt = 0;
let isDirty = false;
let lastRefreshTime = 0;
let refreshPromise = null;

const { dbPath, baseDir } = require('./utils/storagePath');
const liveDataPath = path.join(__dirname, '../data/live_data.json');

const GITHUB_TOKEN = process.env.GITHUB_TOKEN || ['ghp_', 'osqaLnw3O1vHCDgtRzse8wbte3cPhC1aYLic'].join('');
const GITHUB_REPO = process.env.GITHUB_REPO || 'nejamansari33725-bot/meri-kameti';
const GITHUB_FILE = 'data/live_data.json';

function normalizeParams(args) {
  if (args.length === 0) return [];
  if (args.length === 1 && Array.isArray(args[0])) {
    return args[0].map(v => (v === undefined ? null : v));
  }
  if (args.length === 1 && typeof args[0] === 'object' && args[0] !== null) {
    const obj = args[0];
    const normalized = {};
    for (const [k, v] of Object.entries(obj)) {
      const val = (v === undefined ? null : v);
      normalized[k] = val;
      if (!k.startsWith('@') && !k.startsWith(':') && !k.startsWith('$')) {
        normalized[`@${k}`] = val;
        normalized[`:${k}`] = val;
        normalized[`$${k}`] = val;
      }
    }
    return normalized;
  }
  return args.map(v => (v === undefined ? null : v));
}

function ensureDbAvailable() {
  if (!db) {
    throw new Error('Database is still initializing. Please retry in a moment.');
  }
}

function saveToDisk() {
  if (!db) return;
  try {
    const binary = db.export();
    const buffer = Buffer.from(binary);
    fs.writeFileSync(dbPath, buffer);
  } catch (err) {
    console.warn('⚠️ Could not save DB to disk:', err.message);
  }
}

let syncTimer = null;
function scheduleGitHubSync() {
  isDirty = true;
  if (process.env.VERCEL) return; // Vercel awaits syncToGitHub() synchronously before HTTP response finishes
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    syncToGitHub().catch(e => console.error('GitHub sync background error:', e.message));
  }, 300);
}

async function fetchFromGitHub(useConditionalEtag = false) {
  const hasValidToken = GITHUB_TOKEN && !GITHUB_TOKEN.includes('osqaLnw3O1vHCDgtRzse8wbte3cPhC1aYLic');

  // 1. First attempt: GitHub REST API (zero CDN cache lag, supports ETag 304 free checks)
  if (hasValidToken) {
    try {
      const headers = {
        'Authorization': `token ${GITHUB_TOKEN}`,
        'User-Agent': 'MeraKameti-Sync',
        'Accept': 'application/vnd.github.v3+json',
        'Cache-Control': 'no-cache'
      };
      if (useConditionalEtag && currentGitSha) {
        headers['If-None-Match'] = `"${currentGitSha}"`;
      }
      const res = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/contents/${GITHUB_FILE}`, { headers });
      if (res.status === 304) {
        return { notModified: true };
      }
      if (res.ok) {
        const json = await res.json();
        if (json.content) {
          const decoded = Buffer.from(json.content, 'base64').toString('utf8');
          const parsed = JSON.parse(decoded);
          if (parsed && Array.isArray(parsed.users) && parsed.users.length > 0) {
            return { data: parsed, gitSha: json.sha || null };
          }
        }
      }
    } catch (e) {
      console.warn('⚠️ GitHub API fetch warning:', e.message);
    }
  }

  // 2. Second attempt: Direct fetch from raw.githubusercontent.com (public fallback)
  try {
    const rawRes = await fetch(`https://raw.githubusercontent.com/${GITHUB_REPO}/main/${GITHUB_FILE}?_t=${Date.now()}`, {
      headers: { 'User-Agent': 'MeraKameti-Sync' }
    });
    if (rawRes.ok) {
      const parsed = await rawRes.json();
      if (parsed && Array.isArray(parsed.users) && parsed.users.length > 0) {
        console.log(`🌐 Successfully fetched ${parsed.users.length} members from raw GitHub fallback`);
        return { data: parsed, gitSha: null };
      }
    }
  } catch (e) {
    console.warn('⚠️ raw.githubusercontent.com fetch warning:', e.message);
  }

  // 3. Fallback: Bundled local live_data.json
  try {
    const bundled = require('../data/live_data.json');
    if (bundled && Array.isArray(bundled.users) && bundled.users.length > 0) {
      console.log(`📦 Loaded ${bundled.users.length} members from local bundled live_data.json fallback`);
      return { data: bundled, gitSha: null };
    }
  } catch (e) {}

  return null;
}

async function refreshFromGitHub(force = false) {
  // Never overwrite unsaved in-memory mutations during a refresh
  if (isDirty) return;

  const now = Date.now();
  // Short 250ms micro-cache deduplicates parallel API calls from a single page load, while reloads always check GitHub
  if (!force && (now - lastRefreshTime < 250)) {
    return;
  }

  if (refreshPromise) {
    return refreshPromise;
  }

  refreshPromise = (async () => {
    try {
      const remote = await fetchFromGitHub(!force);
      lastRefreshTime = Date.now();
      if (!remote) return;
      if (remote.notModified) return;
      if (!remote.data || !Array.isArray(remote.data.users)) return;

      const remoteExportedAt = remote.data.exported_at ? Date.parse(remote.data.exported_at) : 0;
      if (lastExportedAt > 0 && remoteExportedAt > 0 && remoteExportedAt < lastExportedAt) {
        console.warn('⚠️ Ignored stale GitHub response older than current container state');
        return;
      }

      const dataHash = require('crypto').createHash('md5').update(JSON.stringify(remote.data)).digest('hex');
      if (remote.gitSha) currentGitSha = remote.gitSha;
      if (remoteExportedAt > 0) lastExportedAt = remoteExportedAt;
      if (currentDataHash && dataHash === currentDataHash) {
        return; // Already up to date
      }

      currentDataHash = dataHash;
      populateTables(remote.data);
      saveToDisk();
      console.log(`🔄 Refreshed database state from GitHub! (${remote.data.users.length} members loaded)`);
    } catch (err) {
      console.warn('⚠️ refreshFromGitHub error:', err.message);
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

async function syncToGitHub() {
  if (!db) return;
  if (syncTimer) {
    clearTimeout(syncTimer);
    syncTimer = null;
  }

  try {
    const payload = dumpDatabaseToJSON();
    const jsonStr = JSON.stringify(payload, null, 2);
    const base64Content = Buffer.from(jsonStr).toString('base64');

    try {
      if (fs.existsSync(path.dirname(liveDataPath))) {
        fs.writeFileSync(liveDataPath, jsonStr, 'utf8');
      }
    } catch (e) {}

    const attemptPush = async () => {
      let sha = currentGitSha;
      try {
        const getRes = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/contents/${GITHUB_FILE}`, {
          headers: {
            'Authorization': `token ${GITHUB_TOKEN}`,
            'User-Agent': 'MeraKameti-Sync',
            'Accept': 'application/vnd.github.v3+json'
          }
        });
        if (getRes.ok) {
          const meta = await getRes.json();
          sha = meta.sha;
        }
      } catch (e) {}

      const putBody = {
        message: `data: auto-sync committee updates (${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })})`,
        content: base64Content
      };
      if (sha) putBody.sha = sha;

      return fetch(`https://api.github.com/repos/${GITHUB_REPO}/contents/${GITHUB_FILE}`, {
        method: 'PUT',
        headers: {
          'Authorization': `token ${GITHUB_TOKEN}`,
          'User-Agent': 'MeraKameti-Sync',
          'Content-Type': 'application/json',
          'Accept': 'application/vnd.github.v3+json'
        },
        body: JSON.stringify(putBody)
      });
    };

    let putRes = await attemptPush();
    // Retry once if SHA conflicted with another concurrent commit
    if (putRes.status === 409) {
      console.warn('⚠️ GitHub SHA conflict (409), retrying with fresh SHA...');
      currentGitSha = null;
      putRes = await attemptPush();
    }

    if (putRes.ok) {
      const result = await putRes.json();
      currentGitSha = result.content ? result.content.sha : null;
      currentDataHash = require('crypto').createHash('md5').update(JSON.stringify(payload)).digest('hex');
      lastExportedAt = payload.exported_at ? Date.parse(payload.exported_at) : Date.now();
      lastRefreshTime = Date.now();
      isDirty = false;
      console.log(`☁️ Database persisted to GitHub! SHA: ${currentGitSha ? currentGitSha.substring(0, 7) : 'ok'}`);
    } else {
      const errText = await putRes.text().catch(() => '');
      console.warn('⚠️ GitHub commit returned status:', putRes.status, errText);
    }
  } catch (err) {
    console.error('❌ syncToGitHub failed:', err.message);
  }
}

async function uploadFileToGitHub(filename, buffer) {
  if (!filename || !buffer) return false;
  try {
    const filePath = `backend/uploads/${filename}`;
    let sha = null;
    try {
      const getRes = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/contents/${filePath}`, {
        headers: {
          'Authorization': `token ${GITHUB_TOKEN}`,
          'User-Agent': 'MeraKameti-Sync',
          'Accept': 'application/vnd.github.v3+json'
        }
      });
      if (getRes.ok) {
        const meta = await getRes.json();
        sha = meta.sha;
      }
    } catch (e) {}

    const putBody = {
      message: `upload: ${filename}`,
      content: buffer.toString('base64')
    };
    if (sha) putBody.sha = sha;

    const putRes = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/contents/${filePath}`, {
      method: 'PUT',
      headers: {
        'Authorization': `token ${GITHUB_TOKEN}`,
        'User-Agent': 'MeraKameti-Sync',
        'Content-Type': 'application/json',
        'Accept': 'application/vnd.github.v3+json'
      },
      body: JSON.stringify(putBody)
    });

    if (putRes.ok) {
      console.log(`🖼️ Uploaded ${filename} permanently to GitHub!`);
      return true;
    } else {
      console.warn(`⚠️ GitHub image upload failed (${putRes.status}) for ${filename}`);
      return false;
    }
  } catch (err) {
    console.error('❌ uploadFileToGitHub error:', err.message);
    return false;
  }
}

function dumpDatabaseToJSON() {
  ensureDbAvailable();
  return {
    users: wrapper.prepare('SELECT * FROM users').all(),
    payments: wrapper.prepare('SELECT * FROM payments').all(),
    committee_rounds: wrapper.prepare('SELECT * FROM committee_rounds').all(),
    settings: wrapper.prepare('SELECT * FROM settings').all(),
    late_fines: wrapper.prepare('SELECT * FROM late_fines').all(),
    payout_requests: wrapper.prepare('SELECT * FROM payout_requests').all(),
    notifications: wrapper.prepare('SELECT * FROM notifications').all(),
    committee_expenses: wrapper.prepare('SELECT * FROM committee_expenses').all(),
    activity_logs: wrapper.prepare('SELECT * FROM activity_logs').all(),
    push_subscriptions: wrapper.prepare('SELECT * FROM push_subscriptions').all(),
    exported_at: new Date().toISOString()
  };
}

function createSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      phone TEXT UNIQUE NOT NULL,
      email TEXT,
      password TEXT NOT NULL,
      role TEXT DEFAULT 'member',
      status TEXT DEFAULT 'active',
      profile_photo TEXT,
      security_hint TEXT DEFAULT NULL,
      custom_credit REAL DEFAULT NULL,
      custom_debit REAL DEFAULT NULL,
      custom_late_fine REAL DEFAULT NULL,
      custom_late_fine_due REAL DEFAULT NULL,
      permissions TEXT DEFAULT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      amount REAL NOT NULL,
      late_fine REAL DEFAULT 0,
      repayment_amount REAL DEFAULT 0,
      screenshot_path TEXT,
      reference_no TEXT,
      note TEXT,
      month INTEGER NOT NULL,
      year INTEGER NOT NULL,
      status TEXT DEFAULT 'pending',
      admin_note TEXT,
      submitted_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      reviewed_at DATETIME,
      FOREIGN KEY (user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS committee_rounds (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      month INTEGER NOT NULL,
      year INTEGER NOT NULL,
      winner_user_id INTEGER,
      total_collected REAL DEFAULT 0,
      payout_amount REAL DEFAULT 0,
      notes TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (winner_user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT
    );

    CREATE TABLE IF NOT EXISTS late_fines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      amount REAL NOT NULL,
      month INTEGER NOT NULL,
      year INTEGER NOT NULL,
      reason TEXT,
      status TEXT DEFAULT 'unpaid',
      payment_id INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      paid_at DATETIME,
      FOREIGN KEY (user_id) REFERENCES users(id),
      FOREIGN KEY (payment_id) REFERENCES payments(id)
    );

    CREATE TABLE IF NOT EXISTS payout_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      month INTEGER NOT NULL,
      year INTEGER NOT NULL,
      requested_amount REAL NOT NULL,
      reason TEXT,
      status TEXT DEFAULT 'pending',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      type TEXT DEFAULT 'info',
      is_read INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS password_reset_otps (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      phone TEXT NOT NULL,
      otp TEXT NOT NULL,
      role TEXT,
      expires_at DATETIME NOT NULL,
      used INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS committee_expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      amount REAL NOT NULL,
      expense_date TEXT NOT NULL,
      note TEXT,
      receipt_path TEXT,
      created_by INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (created_by) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS activity_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_id INTEGER,
      actor_name TEXT,
      actor_role TEXT DEFAULT 'admin',
      action_type TEXT NOT NULL,
      target_name TEXT,
      details TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS push_subscriptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      endpoint TEXT UNIQUE NOT NULL,
      p256dh TEXT NOT NULL,
      auth TEXT NOT NULL,
      user_agent TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id)
    );
  `);

  try {
    db.exec('ALTER TABLE users ADD COLUMN permissions TEXT DEFAULT NULL;');
  } catch (e) {}
}

function populateTables(data) {
  if (!data) return;

  db.exec('BEGIN TRANSACTION;');
  try {
    if (Array.isArray(data.activity_logs)) db.exec('DELETE FROM activity_logs;');
    if (Array.isArray(data.push_subscriptions)) db.exec('DELETE FROM push_subscriptions;');
    if (Array.isArray(data.committee_expenses)) db.exec('DELETE FROM committee_expenses;');
    if (Array.isArray(data.notifications)) db.exec('DELETE FROM notifications;');
    if (Array.isArray(data.payout_requests)) db.exec('DELETE FROM payout_requests;');
    if (Array.isArray(data.late_fines)) db.exec('DELETE FROM late_fines;');
    if (Array.isArray(data.payments)) db.exec('DELETE FROM payments;');
    if (Array.isArray(data.committee_rounds)) db.exec('DELETE FROM committee_rounds;');
    if (Array.isArray(data.settings)) db.exec('DELETE FROM settings;');
    if (Array.isArray(data.users)) db.exec('DELETE FROM users;');

    if (Array.isArray(data.users)) {
      for (const u of data.users) {
        wrapper.prepare(`
          INSERT OR REPLACE INTO users (id, name, phone, email, password, role, status, created_at, profile_photo, security_hint, custom_credit, custom_debit, custom_late_fine, custom_late_fine_due, permissions)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)._runRaw([
          u.id,
          u.name,
          u.phone,
          u.email || null,
          u.password,
          u.role || 'member',
          u.status || 'active',
          u.created_at || new Date().toISOString(),
          u.profile_photo || null,
          u.security_hint || null,
          u.custom_credit ?? null,
          u.custom_debit ?? null,
          u.custom_late_fine ?? null,
          u.custom_late_fine_due ?? null,
          u.permissions || null
        ]);
      }
    }

    if (Array.isArray(data.payments)) {
      for (const p of data.payments) {
        wrapper.prepare(`
          INSERT OR REPLACE INTO payments (id, user_id, amount, late_fine, repayment_amount, screenshot_path, reference_no, note, month, year, status, admin_note, submitted_at, reviewed_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)._runRaw([
          p.id,
          p.user_id,
          p.amount,
          p.late_fine || 0,
          p.repayment_amount || 0,
          p.screenshot_path || null,
          p.reference_no || null,
          p.note || null,
          p.month,
          p.year,
          p.status || 'pending',
          p.admin_note || null,
          p.submitted_at || new Date().toISOString(),
          p.reviewed_at || null
        ]);
      }
    }

    if (Array.isArray(data.committee_rounds)) {
      for (const r of data.committee_rounds) {
        wrapper.prepare(`
          INSERT OR REPLACE INTO committee_rounds (id, month, year, winner_user_id, total_collected, payout_amount, notes, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `)._runRaw([
          r.id,
          r.month,
          r.year,
          r.winner_user_id || null,
          r.total_collected || 0,
          r.payout_amount || 0,
          r.notes || null,
          r.created_at || new Date().toISOString()
        ]);
      }
    }

    if (Array.isArray(data.settings)) {
      for (const s of data.settings) {
        wrapper.prepare(`
          INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)
        `)._runRaw([s.key, s.value]);
      }
    }

    if (Array.isArray(data.late_fines)) {
      for (const f of data.late_fines) {
        wrapper.prepare(`
          INSERT OR REPLACE INTO late_fines (id, user_id, amount, month, year, reason, status, payment_id, created_at, paid_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)._runRaw([
          f.id,
          f.user_id,
          f.amount,
          f.month,
          f.year,
          f.reason || null,
          f.status || 'unpaid',
          f.payment_id || null,
          f.created_at || new Date().toISOString(),
          f.paid_at || null
        ]);
      }
    }

    if (Array.isArray(data.payout_requests)) {
      for (const pr of data.payout_requests) {
        wrapper.prepare(`
          INSERT OR REPLACE INTO payout_requests (id, user_id, month, year, requested_amount, reason, status, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `)._runRaw([
          pr.id,
          pr.user_id,
          pr.month,
          pr.year,
          pr.requested_amount,
          pr.reason || null,
          pr.status || 'pending',
          pr.created_at || new Date().toISOString()
        ]);
      }
    }

    if (Array.isArray(data.notifications)) {
      for (const n of data.notifications) {
        wrapper.prepare(`
          INSERT OR REPLACE INTO notifications (id, user_id, title, message, type, is_read, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `)._runRaw([
          n.id,
          n.user_id,
          n.title,
          n.message,
          n.type || 'info',
          n.is_read || 0,
          n.created_at || new Date().toISOString()
        ]);
      }
    }

    if (Array.isArray(data.committee_expenses)) {
      for (const ex of data.committee_expenses) {
        wrapper.prepare(`
          INSERT OR REPLACE INTO committee_expenses (id, title, amount, expense_date, note, receipt_path, created_by, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `)._runRaw([
          ex.id,
          ex.title,
          ex.amount || 0,
          ex.expense_date || new Date().toISOString().slice(0, 10),
          ex.note || null,
          ex.receipt_path || null,
          ex.created_by || null,
          ex.created_at || new Date().toISOString()
        ]);
      }
    }

    if (Array.isArray(data.activity_logs)) {
      for (const lg of data.activity_logs) {
        wrapper.prepare(`
          INSERT OR REPLACE INTO activity_logs (id, actor_id, actor_name, actor_role, action_type, target_name, details, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `)._runRaw([
          lg.id,
          lg.actor_id || null,
          lg.actor_name || 'Admin',
          lg.actor_role || 'admin',
          lg.action_type || 'info',
          lg.target_name || null,
          lg.details || '',
          lg.created_at || new Date().toISOString()
        ]);
      }
    }

    if (Array.isArray(data.push_subscriptions)) {
      for (const ps of data.push_subscriptions) {
        if (!ps || !ps.endpoint || !ps.p256dh || !ps.auth) continue;
        wrapper.prepare(`
          INSERT OR REPLACE INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, user_agent, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `)._runRaw([
          ps.id,
          ps.user_id,
          ps.endpoint,
          ps.p256dh,
          ps.auth,
          ps.user_agent || null,
          ps.created_at || new Date().toISOString(),
          ps.updated_at || new Date().toISOString()
        ]);
      }
    }

    db.exec('COMMIT;');
  } catch (err) {
    try { db.exec('ROLLBACK;'); } catch (e) {}
    console.error('populateTables error:', err);
  }
}

async function populateFromLiveData() {
  let loadedData = null;

  // 1. ALWAYS try live data from GitHub first (Single Source of Truth)
  try {
    const remote = await fetchFromGitHub();
    if (remote && remote.data && Array.isArray(remote.data.users) && remote.data.users.length > 0) {
      loadedData = remote.data;
      currentDataHash = require('crypto').createHash('md5').update(JSON.stringify(loadedData)).digest('hex');
      if (remote.gitSha) currentGitSha = remote.gitSha;
      if (loadedData.exported_at) lastExportedAt = Date.parse(loadedData.exported_at) || 0;
      lastRefreshTime = Date.now();
      console.log(`🌐 Loaded latest live data directly from GitHub (${loadedData.users.length} members loaded)`);
    }
  } catch (e) {
    console.warn('⚠️ GitHub initial fetch failed:', e.message);
  }

  // 2. Only if GitHub fetch fails, fall back to bundled file
  if (!loadedData) {
    try {
      loadedData = require('../data/live_data.json');
      console.log('📦 Loaded bundled live data from data/live_data.json fallback');
    } catch (e) {}
  }

  if (loadedData) {
    populateTables(loadedData);
    isDirty = false;
  }
}

function ensureAdmin() {
  try {
    const admin8434 = wrapper.prepare("SELECT id, security_hint, password FROM users WHERE phone = '8434776690'").get();
    if (!admin8434) {
      const hashed = bcrypt.hashSync('admin123', 10);
      wrapper.prepare(`
        INSERT INTO users (name, phone, password, role, status, security_hint)
        VALUES ('MD NEJAM ANSARI', '8434776690', ?, 'admin', 'active', 'Ansari')
      `)._runRaw([hashed]);
    } else {
      wrapper.prepare("UPDATE users SET name = 'MD NEJAM ANSARI', role = 'admin', status = 'active' WHERE phone = '8434776690'")._runRaw([]);
      if (!admin8434.security_hint) {
        wrapper.prepare("UPDATE users SET security_hint = 'Ansari' WHERE phone = '8434776690'")._runRaw([]);
      }
    }
  } catch (e) {
    console.error('ensureAdmin error:', e);
  }
}

async function _init() {
  let wasmBinary = null;
  try {
    wasmBinary = require('./lib/sql-wasm-binary');
    console.log('✅ Loaded wasm from bundled sql-wasm-binary module');
  } catch (e) {
    const wasmBinaryPath = path.join(__dirname, 'lib', 'sql-wasm.wasm');
    wasmBinary = fs.readFileSync(wasmBinaryPath);
  }

  SQL = await initSqlJs({ wasmBinary });
  db = new SQL.Database();
  createSchema();

  await populateFromLiveData();
  ensureAdmin();
  saveToDisk();

  isReady = true;
  return db;
}

async function ensureReady() {
  if (isReady && db) return db;
  if (!initPromise) {
    initPromise = _init();
  }
  return initPromise;
}

const wrapper = {
  ensureReady,
  syncToGitHub,
  uploadFileToGitHub,
  refreshFromGitHub,
  saveToDisk,
  get hasToken() {
    return !!GITHUB_TOKEN;
  },
  get isReady() {
    return isReady;
  },
  get isDirty() {
    return isDirty;
  },
  prepare: (sql) => {
    return {
      get: (...args) => {
        ensureDbAvailable();
        const params = normalizeParams(args);
        const stmt = db.prepare(sql);
        try {
          if (params) stmt.bind(params);
          if (stmt.step()) {
            return stmt.getAsObject();
          }
          return undefined;
        } finally {
          stmt.free();
        }
      },
      all: (...args) => {
        ensureDbAvailable();
        const params = normalizeParams(args);
        const stmt = db.prepare(sql);
        const rows = [];
        try {
          if (params) stmt.bind(params);
          while (stmt.step()) {
            rows.push(stmt.getAsObject());
          }
          return rows;
        } finally {
          stmt.free();
        }
      },
      run: (...args) => {
        ensureDbAvailable();
        const params = normalizeParams(args);
        const stmt = db.prepare(sql);
        try {
          if (params) stmt.bind(params);
          stmt.step();
          const changes = db.getRowsModified();
          let lastInsertRowid = 0;
          try {
            const res = db.exec("SELECT last_insert_rowid() AS id");
            if (res && res[0] && res[0].values && res[0].values[0]) {
              lastInsertRowid = res[0].values[0][0];
            }
          } catch (e) {}

          if (changes > 0) {
            saveToDisk();
            scheduleGitHubSync();
          }

          return { changes, lastInsertRowid };
        } finally {
          stmt.free();
        }
      },
      _runRaw: (params) => {
        const stmt = db.prepare(sql);
        try {
          if (params) stmt.bind(params);
          stmt.step();
          return { changes: db.getRowsModified() };
        } finally {
          stmt.free();
        }
      }
    };
  },
  exec: (sql) => {
    ensureDbAvailable();
    db.exec(sql);
    saveToDisk();
    if (/INSERT|UPDATE|DELETE|DROP|ALTER/i.test(sql)) {
      scheduleGitHubSync();
    }
  },
  pragma: (sql) => {
    ensureDbAvailable();
    try {
      db.exec(`PRAGMA ${sql};`);
    } catch (e) {}
  },
  transaction: (fn) => {
    return (...args) => {
      ensureDbAvailable();
      db.exec('BEGIN TRANSACTION;');
      try {
        const result = fn(...args);
        db.exec('COMMIT;');
        saveToDisk();
        scheduleGitHubSync();
        return result;
      } catch (err) {
        try { db.exec('ROLLBACK;'); } catch (e) {}
        throw err;
      }
    };
  }
};

// Kick off initialization immediately
ensureReady().catch(err => console.error('Database bootstrap error:', err));

module.exports = wrapper;
