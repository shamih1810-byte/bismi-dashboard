import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import multer from 'multer';
import { loadConfig } from './config.js';
import { createDb, runMigrations } from './db.js';
import { createAuthHelpers, SESSION_COOKIE } from './auth.js';
import {
  HttpError,
  adjustProductStock,
  createOrUpdateParty,
  createOrUpdateProduct,
  deleteOrArchiveProduct,
  deleteTransaction,
  exportBackup,
  generateUniqueBarcode,
  getInvoiceData,
  getStoreState,
  lookupBarcode,
  recordTransaction,
  restoreBackup,
  restoreProduct,
  updateSettings,
  updateTransaction,
} from './store-service.js';
import {
  createOrUpdateSerializedUnit,
  createWarrantyClaim,
  getClaimReceiptData,
  getWarrantyCertificateData,
  getWarrantyDashboardData,
  listSerializedUnits,
  updateWarrantyClaim,
  updateWarrantyRecord,
} from './warranty-service.js';
import { generateAdvancedReports } from './reports-service.js';
import {
  MAX_IMPORT_BYTES,
  analyzeInventoryImport,
  executeInventoryImport,
  generateImportTemplateBuffer,
  parseSpreadsheetUpload,
} from './import-service.js';
import { generateInvoicePdfBuffer, sanitizeInvoiceFilename } from './pdf-invoice.js';
import {
  generateBusinessReportPdfBuffer,
  generateClaimReceiptPdfBuffer,
  generateWarrantyCertificatePdfBuffer,
  sanitizeSlugFilename,
} from './pdf-documents.js';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '..', 'public');
const NODE_MODULES_DIR = path.resolve(__dirname, '..', 'node_modules');

export function createApp({ db, config }) {
  const app = express();
  const auth = createAuthHelpers(db, config);
  const uploadSpreadsheet = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_IMPORT_BYTES, files: 1 },
  });
  const maybeMultipartFile = (req, res, next) => {
    if (!req.is('multipart/form-data')) return next();
    uploadSpreadsheet.single('file')(req, res, next);
  };

  app.set('trust proxy', 1);
  app.use(express.json({ limit: '15mb' }));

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

  app.delete('/api/products/:id', async (req, res, next) => {
    try {
      const result = await deleteOrArchiveProduct(db, req.params.id);
      const state = await getStoreState(db);
      res.json({ ...result, state });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/products/:id/restore', async (req, res, next) => {
    try {
      const result = await restoreProduct(db, req.params.id);
      const state = await getStoreState(db);
      res.json({ ...result, state });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/products/import/template', async (_req, res, next) => {
    try {
      const buf = await generateImportTemplateBuffer();
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="Bismillah-Mobiles-Item-Import-Template.xlsx"'
      );
      res.setHeader('Cache-Control', 'no-store');
      res.send(buf);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/products/import/parse', maybeMultipartFile, async (req, res, next) => {
    try {
      const payload = req.file
        ? {
            fileName: req.file.originalname,
            fileBuffer: req.file.buffer,
            mimeType: req.file.mimetype || '',
            sheetName: String(req.body?.sheetName || ''),
          }
        : req.body || {};
      const parsed = parseSpreadsheetUpload(payload);
      res.json(parsed);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/products/import/preview', async (req, res, next) => {
    try {
      const body = req.body || {};
      let rows = body.rows;
      let mapping = body.mapping;
      if (!Array.isArray(rows) && body.fileBase64) {
        const parsed = parseSpreadsheetUpload(body);
        rows = parsed.rows;
        if (!mapping) mapping = parsed.detectedMapping;
      }
      const preview = await analyzeInventoryImport(db, {
        rows,
        mapping,
        mode: body.mode || 'skip',
      });
      res.json(preview);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/products/import/commit', async (req, res, next) => {
    try {
      const body = req.body || {};
      let rows = body.rows;
      let mapping = body.mapping;
      if (!Array.isArray(rows) && body.fileBase64) {
        const parsed = parseSpreadsheetUpload(body);
        rows = parsed.rows;
        if (!mapping) mapping = parsed.detectedMapping;
      }
      const result = await executeInventoryImport(db, {
        rows,
        mapping,
        mode: body.mode || 'skip',
        confirmOverwrite: Boolean(body.confirmOverwrite),
        fileName: String(body.fileName || 'inventory-import'),
        actor: config.ownerUsername || 'owner',
      });
      const state = await getStoreState(db);
      res.status(201).json({ ...result, state });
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

  app.get('/api/barcode/lookup', async (req, res, next) => {
    try {
      const result = await lookupBarcode(db, req.query.code || '');
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/barcode/generate', async (_req, res, next) => {
    try {
      const barcode = await generateUniqueBarcode(db);
      res.json({ barcode });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/serialized', async (req, res, next) => {
    try {
      const units = await listSerializedUnits(db, {
        productId: req.query.productId || '',
        status: req.query.status || '',
        search: req.query.search || '',
      });
      res.json({ units });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/serialized', async (req, res, next) => {
    try {
      const unit = await createOrUpdateSerializedUnit(db, req.body || {}, null, HttpError);
      const state = await getStoreState(db);
      res.status(201).json({ unit, state });
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/serialized/:id', async (req, res, next) => {
    try {
      const unit = await createOrUpdateSerializedUnit(db, req.body || {}, req.params.id, HttpError);
      const state = await getStoreState(db);
      res.json({ unit, state });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/warranties', async (req, res, next) => {
    try {
      const data = await getWarrantyDashboardData(db, {
        search: req.query.search || '',
        status: req.query.status || 'all',
      });
      res.json(data);
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/warranties/:id', async (req, res, next) => {
    try {
      const warranty = await updateWarrantyRecord(db, req.params.id, req.body || {}, HttpError);
      const state = await getStoreState(db);
      res.json({ warranty, state });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/warranties/:id/pdf', async (req, res, next) => {
    try {
      const st = await getStoreState(db);
      const data = await getWarrantyCertificateData(db, req.params.id, st, HttpError);
      const pdfBuffer = await generateWarrantyCertificatePdfBuffer(data);
      const filename = sanitizeSlugFilename(
        'Warranty',
        data.warranty.certificateNo || data.warranty.id.slice(0, 8)
      );
      const disposition = req.query.download === '1' ? 'attachment' : 'inline';
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `${disposition}; filename="${filename}"`);
      res.setHeader('Content-Length', String(pdfBuffer.length));
      res.send(pdfBuffer);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/warranty-claims', async (req, res, next) => {
    try {
      const claim = await createWarrantyClaim(db, req.body || {}, HttpError);
      const dashboard = await getWarrantyDashboardData(db);
      const state = await getStoreState(db);
      res.status(201).json({ claim, dashboard, state });
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/warranty-claims/:id', async (req, res, next) => {
    try {
      const claim = await updateWarrantyClaim(db, req.params.id, req.body || {}, HttpError);
      const dashboard = await getWarrantyDashboardData(db);
      const state = await getStoreState(db);
      res.json({ claim, dashboard, state });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/warranty-claims/:id/pdf', async (req, res, next) => {
    try {
      const st = await getStoreState(db);
      const data = await getClaimReceiptData(db, req.params.id, st, HttpError);
      const pdfBuffer = await generateClaimReceiptPdfBuffer(data);
      const filename = sanitizeSlugFilename(
        'Claim',
        data.claim.claimNo || data.claim.id.slice(0, 8)
      );
      const disposition = req.query.download === '1' ? 'attachment' : 'inline';
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `${disposition}; filename="${filename}"`);
      res.setHeader('Content-Length', String(pdfBuffer.length));
      res.send(pdfBuffer);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/reports/advanced', async (req, res, next) => {
    try {
      const st = await getStoreState(db);
      const report = await generateAdvancedReports(db, st, {
        preset: req.query.preset || 'this_month',
        from: req.query.from || '',
        to: req.query.to || '',
      });
      res.json(report);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/reports/pdf', async (req, res, next) => {
    try {
      const st = await getStoreState(db);
      const body = req.body || {};
      const pdfBuffer = await generateBusinessReportPdfBuffer({
        reportName: String(body.reportName || 'Business Report'),
        rangeLabel: String(body.rangeLabel || 'Selected Period'),
        generatedAtIst:
          String(body.generatedAtIst || '') ||
          new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }),
        summaryRows: Array.isArray(body.summaryRows) ? body.summaryRows : [],
        columns: Array.isArray(body.columns) ? body.columns : [],
        rows: Array.isArray(body.rows) ? body.rows : [],
        shopSettings: st,
      });
      const filename = sanitizeSlugFilename('Report', body.slug || body.reportName || 'summary');
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Content-Length', String(pdfBuffer.length));
      res.send(pdfBuffer);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/audit-logs', async (_req, res, next) => {
    try {
      const r = await db.query(
        'SELECT id, entity_type, entity_id, action, actor, details_json, created_at FROM audit_logs ORDER BY id DESC LIMIT 100'
      );
      res.json({ logs: r.rows });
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

  app.get('/vendor/zxing.min.js', (_req, res) => {
    res.sendFile(path.join(NODE_MODULES_DIR, '@zxing', 'library', 'umd', 'index.min.js'));
  });
  app.get('/vendor/jsbarcode.min.js', (_req, res) => {
    res.sendFile(path.join(NODE_MODULES_DIR, 'jsbarcode', 'dist', 'JsBarcode.all.min.js'));
  });
  app.get('/vendor/write-excel-file.min.js', (_req, res) => {
    res.sendFile(path.join(NODE_MODULES_DIR, 'write-excel-file', 'bundle', 'write-excel-file.min.js'));
  });

  app.use(
    express.static(PUBLIC_DIR, {
      setHeaders(res, filePath) {
        if (filePath.endsWith('.webmanifest')) {
          res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
          res.setHeader('Cache-Control', 'no-cache, must-revalidate');
        } else if (filePath.endsWith('index.html') || filePath.endsWith('sw.js')) {
          res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
        } else if (filePath.endsWith('.js')) {
          res.setHeader('Cache-Control', 'no-cache, must-revalidate');
        }
      },
    })
  );

  app.use((err, _req, res, _next) => {
    if (err instanceof HttpError) {
      return res.status(err.status).json({ error: err.message });
    }
    if (err instanceof multer.MulterError) {
      const msg =
        err.code === 'LIMIT_FILE_SIZE'
          ? 'Import file exceeds the 8 MB limit.'
          : err.message || 'Invalid file upload.';
      return res.status(400).json({ error: msg });
    }
    if (err?.type === 'entity.too.large') {
      return res.status(413).json({ error: 'Uploaded file or request exceeds the size limit.' });
    }
    if (err instanceof SyntaxError && err.status === 400) {
      return res.status(400).json({ error: 'Invalid JSON request format.' });
    }
    console.error('Unhandled server error:', err?.message || 'Unexpected error');
    return res
      .status(500)
      .json({ error: 'Could not process the request. Verify the file format and try again.' });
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
