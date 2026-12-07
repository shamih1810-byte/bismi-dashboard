import crypto from 'node:crypto';

export function loadConfig(env = process.env) {
  const nodeEnv = env.NODE_ENV || 'development';
  const isProd = nodeEnv === 'production';
  const port = Number(env.PORT || 3000);
  const ownerUsername = (env.OWNER_USERNAME || '').trim();
  const ownerPassword = env.OWNER_PASSWORD || '';
  const ownerPasswordHash = (env.OWNER_PASSWORD_HASH || '').trim();
  const sessionSecret =
    env.SESSION_SECRET ||
    (isProd ? '' : crypto.createHash('sha256').update('dev-local-session-secret').digest('hex'));
  const sessionDays = Math.max(1, Number(env.SESSION_DAYS || 30));

  if (!ownerUsername) {
    throw new Error('OWNER_USERNAME is required. Set it in .env or environment variables.');
  }
  if (!ownerPassword && !ownerPasswordHash) {
    throw new Error(
      'Either OWNER_PASSWORD or OWNER_PASSWORD_HASH must be set in .env or environment variables.'
    );
  }
  if (isProd && !env.SESSION_SECRET) {
    throw new Error('SESSION_SECRET is required in production.');
  }
  if (isProd && !env.DATABASE_URL) {
    throw new Error('DATABASE_URL is required in production.');
  }

  return {
    nodeEnv,
    isProd,
    port,
    ownerUsername,
    ownerPassword,
    ownerPasswordHash,
    sessionSecret,
    sessionDays,
  };
}
