import crypto from 'node:crypto';

export const SESSION_COOKIE = 'bm_session';

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password, storedHash) {
  const parts = String(storedHash || '').split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  const expected = Buffer.from(expectedHex, 'hex');
  const actual = crypto.scryptSync(String(password), salt, expected.length);
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

function safeEqualText(a, b) {
  const bufA = Buffer.from(String(a ?? ''), 'utf8');
  const bufB = Buffer.from(String(b ?? ''), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function hashSessionToken(token, secret) {
  return crypto.createHmac('sha256', secret).update(token).digest('hex');
}

export function parseCookies(headerValue) {
  const cookies = {};
  if (!headerValue) return cookies;
  for (const part of headerValue.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      cookies[key] = decodeURIComponent(val);
    } catch {
      cookies[key] = val;
    }
  }
  return cookies;
}

export function createAuthHelpers(db, config) {
  const expectedPasswordHash = config.ownerPasswordHash || hashPassword(config.ownerPassword);
  const attempts = new Map();
  const MAX_ATTEMPTS = 12;
  const WINDOW_MS = 15 * 60 * 1000;

  function checkRateLimit(ip) {
    const now = Date.now();
    const record = attempts.get(ip);
    if (!record || now > record.resetAt) {
      return { blocked: false };
    }
    if (record.count >= MAX_ATTEMPTS) {
      return {
        blocked: true,
        retryAfterSec: Math.ceil((record.resetAt - now) / 1000),
      };
    }
    return { blocked: false };
  }

  function recordFailedAttempt(ip) {
    const now = Date.now();
    const record = attempts.get(ip);
    if (!record || now > record.resetAt) {
      attempts.set(ip, { count: 1, resetAt: now + WINDOW_MS });
    } else {
      record.count += 1;
    }
  }

  function clearAttempts(ip) {
    attempts.delete(ip);
  }

  function validateCredentials(username, password) {
    const userOk = safeEqualText(String(username ?? '').trim(), config.ownerUsername);
    const passOk = verifyPassword(String(password ?? ''), expectedPasswordHash);
    return userOk && passOk;
  }

  async function createSession(username) {
    const token = crypto.randomBytes(32).toString('hex');
    const tokenHash = hashSessionToken(token, config.sessionSecret);
    const expiresAt = new Date(Date.now() + config.sessionDays * 86400 * 1000);
    await db.query('DELETE FROM sessions WHERE expires_at < NOW()');
    await db.query(
      'INSERT INTO sessions (token_hash, username, expires_at) VALUES ($1, $2, $3)',
      [tokenHash, username, expiresAt.toISOString()]
    );
    return { token, expiresAt };
  }

  async function getSessionFromRequest(req) {
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies[SESSION_COOKIE];
    if (!token) return null;
    const tokenHash = hashSessionToken(token, config.sessionSecret);
    const res = await db.query(
      'SELECT token_hash, username, expires_at FROM sessions WHERE token_hash = $1 AND expires_at > NOW()',
      [tokenHash]
    );
    return res.rows[0] || null;
  }

  async function destroySession(req) {
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies[SESSION_COOKIE];
    if (!token) return;
    const tokenHash = hashSessionToken(token, config.sessionSecret);
    await db.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash]);
  }

  function cookieOptions(req, maxAgeMs) {
    const isSecure = config.isProd && (req.secure || req.headers['x-forwarded-proto'] === 'https');
    return {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      secure: Boolean(isSecure),
      maxAge: maxAgeMs,
    };
  }

  async function requireAuth(req, res, next) {
    try {
      const session = await getSessionFromRequest(req);
      if (!session) {
        return res.status(401).json({ error: 'Authentication required.' });
      }
      req.user = { username: session.username };
      return next();
    } catch (err) {
      return next(err);
    }
  }

  return {
    checkRateLimit,
    recordFailedAttempt,
    clearAttempts,
    validateCredentials,
    createSession,
    getSessionFromRequest,
    destroySession,
    cookieOptions,
    requireAuth,
  };
}
