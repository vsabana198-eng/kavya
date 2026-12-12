// CivicLadder Express server: serves the API and the built frontend on one port.

import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import db, { initDb, flushNow } from './db.js';
import { runEscalations } from './escalation.js';
import apiRouter from './routes/api.js';
import { seedIfEmpty } from './seed.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = parseInt(process.env.PORT || '3000', 10);
const DB_PATH = process.env.DB_PATH || './data/civicladder.db';
const VERSION = '1.1.0';
const QUIET = process.env.LOG === '0';

const startedAt = Date.now();

process.on('unhandledRejection', (reason) => {
  console.error('[civicladder] unhandledRejection:', reason);
});
process.on('uncaughtException', (err) => {
  console.error('[civicladder] uncaughtException:', err);
  flushNow();
  process.exit(1);
});

async function main() {
  await initDb(DB_PATH);
  const seeded = seedIfEmpty();
  if (seeded) console.log(`[civicladder] seeded ${seeded} sample complaints (is_demo=1)`);

  const app = express();
  // Behind Render/Railway/Fly the socket IP is the proxy; trust X-Forwarded-For so each
  // visitor is rate-limited separately instead of the whole venue sharing one bucket.
  app.set('trust proxy', 1);
  // Malformed JSON bodies -> 400 BAD_JSON instead of a 500.
  app.use(express.json({ limit: '100kb' }));
  app.use((err, _req, res, next) => {
    if (err && (err.type === 'entity.parse.failed' || err instanceof SyntaxError)) {
      return res.status(400).json({ error: 'BAD_JSON' });
    }
    next(err);
  });

  // One JSON log line per request, with an x-request-id echoed back. LOG=0 silences.
  app.use((req, res, next) => {
    const rid = req.get('x-request-id') || crypto.randomUUID();
    res.setHeader('x-request-id', rid);
    if (!QUIET) {
      const t0 = Date.now();
      res.on('finish', () => {
        console.log(JSON.stringify({ t: new Date().toISOString(), rid, method: req.method, path: req.originalUrl, status: res.statusCode, ms: Date.now() - t0 }));
      });
    }
    next();
  });

  // Per-IP rate limit. Generous (a whole venue may share one Wi-Fi IP); health checks are never counted.
  const LIMIT = parseInt(process.env.RATE_LIMIT_PER_MIN || '600', 10);
  const hits = new Map();
  setInterval(() => {
    const cutoff = Date.now() - 60_000;
    for (const [k, arr] of hits) { const keep = arr.filter((t) => t > cutoff); keep.length ? hits.set(k, keep) : hits.delete(k); }
  }, 60_000).unref();
  app.use('/api', (req, res, next) => {
    if (req.path === '/health') return next();
    const key = req.ip || 'anon';
    const now = Date.now();
    const arr = (hits.get(key) || []).filter((t) => t > now - 60_000);
    arr.push(now);
    hits.set(key, arr);
    if (arr.length > LIMIT) return res.status(429).json({ error: 'TOO_MANY_REQUESTS' });
    next();
  });

  // Deep health check: used by Render health checks and by the client's connection manager.
  app.get('/api/health', (_req, res) => {
    let dbOk = true;
    let complaints = 0;
    try { complaints = db.countComplaints(); } catch { dbOk = false; }
    res.json({
      ok: dbOk,
      service: 'civicladder',
      version: VERSION,
      uptimeSec: Math.round((Date.now() - startedAt) / 1000),
      time: new Date().toISOString(),
      db: { ok: dbOk, complaints },
    });
  });

  app.use('/api', apiRouter);

  // 404 for unknown API paths, JSON not HTML.
  app.use('/api', (_req, res) => res.status(404).json({ error: 'NOT_FOUND' }));

  // Frontend: in dev, mount Vite middleware inside Express so ONE port serves
  // everything (this is what the Bolt preview expects). In production, serve
  // the built dist/ with an SPA fallback.
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, '../dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => res.sendFile(path.join(distDir, 'index.html')));
    }
  }

  // Central error handler: JSON, never a crash.
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    console.error('[civicladder] error:', err.message);
    res.status(500).json({ error: 'INTERNAL_ERROR' });
  });

  const server = app.listen(PORT, () => {
    console.log(`[civicladder] listening on http://localhost:${PORT}`);
  });

  // Graceful shutdown: stop accepting, flush the DB, exit 0. Nothing is lost on restart.
  let shuttingDown = false;
  const shutdown = (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[civicladder] ${signal} received; shutting down`);
    server.close(() => {
      try { flushNow(); } catch (e) { console.error('[civicladder] flush failed:', e.message); }
      process.exit(0);
    });
    // Force exit if connections refuse to drain.
    setTimeout(() => {
      try { flushNow(); } catch { /* ignore */ }
      process.exit(0);
    }, 5000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  // Escalation tick every 30 seconds.
  const tick = () => {
    try {
      runEscalations(Date.now() + db.getClockOffset());
    } catch (e) {
      console.error('[civicladder] escalation tick failed:', e.message);
    }
  };
  setInterval(tick, 30_000);
  tick();
}

main().catch((e) => {
  console.error('[civicladder] fatal startup error:', e);
  process.exit(1);
});
