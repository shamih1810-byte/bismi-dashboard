import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { loadConfig } from './config.js';
import { createDb, runMigrations } from './db.js';
import { createAuthHelpers, SESSION_COOKIE } from './auth.js';
import {
  HttpError,
  adjustProductStock,
  createOrUpdateParty,
  createOrUpdateProduct,
  deleteTransaction,
  exportBackup,
  getInvoiceData,
  getStoreState,
  recordTransaction,
  restoreBackup,
  updateSettings,
  updateTransaction,
} from './store-service.js';
import { generateInvoicePdfBuffer, sanitizeInvoiceFilename } from './pdf-invoice.js';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '..', 'public');

export function createApp({ db, config }) {
  const app = express();
  const auth = createAuthHelpers(db, config);

  app.set('trust proxy', 1);
  app.use(express.json({ limit: '10mb' }));

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'same-origin');
    if (req.path.startsWith('/api/') || req.path === '/' || req.path === '/index.html') {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      res.setHeader('Pragma', 'no-cache');
    }
    next();
  });

  app.get('/api/health', async (_req, res) => {
    try {
      await db.query('SELECT 1');
      res.json({ ok: true, driver: db.driver });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  app.get('/api/auth/me', async (req, res, next) => {
    try {
      const session = await auth.getSessionFromRequest(req);
      if (!session) {
        return res.json({ authenticated: false });
      }
      return res.json({ authenticated: true, username: session.username });
    } catch (err) {
      return next(err);
    }
  });

  app.post('/api/auth/login', async (req, res, next) => {
    try {
      const ip = req.ip || 'unknown';
      const limit = auth.checkRateLimit(ip);
      if (limit.blocked) {
        return res
          .status(429)
          .json({ error: `Too many login attempts. Try again in ${limit.retryAfterSec}s.` });
      }

      const { username, password } = req.body || {};
      if (!auth.validateCredentials(username, password)) {
        auth.recordFailedAttempt(ip);
        return res.status(401).json({ error: 'Invalid username or password.' });
      }

      auth.clearAttempts(ip);
      const { token } = await auth.createSession(config.ownerUsername);
      res.cookie(
        SESSION_COOKIE,
        token,
        auth.cookieOptions(req, config.sessionDays * 86400 * 1000)
      );
      return res.json({ authenticated: true, username: config.ownerUsername });
    } catch (err) {
      return next(err);
    }
  });

  app.post('/api/auth/logout', async (req, res, next) => {
    try {
      await auth.destroySession(req);
      res.clearCookie(SESSION_COOKIE, auth.cookieOptions(req, 0));
      return res.json({ ok: true });
    } catch (err) {
      return next(err);
    }
  });

  app.use('/api', auth.requireAuth);

  app.get('/api/state', async (_req, res, next) => {
    try {
      res.json(await getStoreState(db));
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/settings', async (req, res, next) => {
    try {
      const state = await updateSettings(db, req.body || {});
      res.json(state);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/products', async (req, res, next) => {
    try {
      const product = await createOrUpdateProduct(db, req.body || {});
      const state = await getStoreState(db);
      res.status(201).json({ product, state });
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/products/:id', async (req, res, next) => {
    try {
      const product = await createOrUpdateProduct(db, req.body || {}, req.params.id);
      const state = await getStoreState(db);
      res.json({ product, state });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/products/:id/adjust', async (req, res, next) => {
    try {
      const product = await adjustProductStock(db, req.params.id, req.body || {});
      const state = await getStoreState(db);
      res.json({ product, state });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/parties', async (req, res, next) => {
    try {
      const party = await createOrUpdateParty(db, req.body || {});
      const state = await getStoreState(db);
      res.status(201).json({ party, state });
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/parties/:id', async (req, res, next) => {
    try {
      const party = await createOrUpdateParty(db, req.body || {}, req.params.id);
      const state = await getStoreState(db);
      res.json({ party, state });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/transactions', async (req, res, next) => {
    try {
      const entry = await recordTransaction(db, req.body || {});
      const state = await getStoreState(db);
      res.status(201).json({ entry, state });
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/transactions/:id', async (req, res, next) => {
    try {
      const entry = await updateTransaction(db, req.params.id, req.body || {});
      const state = await getStoreState(db);
      res.json({ entry, state });
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/transactions/:id', async (req, res, next) => {
    try {
      const result = await deleteTransaction(db, req.params.id);
      const state = await getStoreState(db);
      res.json({ ...result, state });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/invoices/:id', async (req, res, next) => {
    try {
      const data = await getInvoiceData(db, req.params.id);
      res.json(data);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/invoices/:id/pdf', async (req, res, next) => {
    try {
      const data = await getInvoiceData(db, req.params.id);
      const pdfBuffer = await generateInvoicePdfBuffer(data);
      const filename = sanitizeInvoiceFilename(data.entry);
      const disposition = req.query.download === '1' ? 'attachment' : 'inline';
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `${disposition}; filename="${filename}"`);
      res.setHeader('Content-Length', String(pdfBuffer.length));
      res.send(pdfBuffer);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/backup', async (_req, res, next) => {
    try {
      const backup = await exportBackup(db);
      res.setHeader('Content-Disposition', 'attachment; filename="store-backup.json"');
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.send(JSON.stringify(backup, null, 2));
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/restore', async (req, res, next) => {
    try {
      const state = await restoreBackup(db, req.body);
      res.json({ ok: true, state });
    } catch (err) {
      next(err);
    }
  });

  app.use(
    express.static(PUBLIC_DIR, {
      setHeaders(res, filePath) {
        if (filePath.endsWith('.webmanifest')) {
          res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
        } else if (filePath.endsWith('index.html')) {
          res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
        }
      },
    })
  );

  app.use((err, _req, res, _next) => {
    if (err instanceof HttpError) {
      return res.status(err.status).json({ error: err.message });
    }
    if (err?.type === 'entity.too.large') {
      return res.status(413).json({ error: 'Payload too large.' });
    }
    console.error(err);
    return res.status(500).json({ error: 'Internal server error.' });
  });

  return app;
}

const isMain =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  const start = async () => {
    const config = loadConfig();
    const db = await createDb();
    await runMigrations(db);
    const app = createApp({ db, config });
    const server = app.listen(config.port, () => {
      console.log(
        `Bismillah Mobiles Store running on http://localhost:${config.port} (DB: ${db.driver})`
      );
    });

    const shutdown = async () => {
      server.close(async () => {
        await db.close();
        process.exit(0);
      });
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  };

  start().catch((err) => {
    console.error('Failed to start server:', err.message);
    process.exit(1);
  });
}
