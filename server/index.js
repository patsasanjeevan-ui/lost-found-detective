import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import fs from 'node:fs';
import path from 'node:path';
import { CONFIG } from './config.js';
import apiRouter from './routes/api.js';
import { store } from './store.js';

export async function createApp(options = {}) {
  await store.init(options.databaseUrl || CONFIG.databaseUrl);

  const app = express();
  app.disable('x-powered-by');

  // Trust proxy in production environments (Render/Railway/Vercel/Nginx)
  if (CONFIG.nodeEnv === 'production') {
    app.set('trust proxy', 1);
  }

  // Strict CORS restricted to configured CORS_ORIGIN list (plus same-origin requests without Origin header)
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) return callback(null, true);
        if (CONFIG.corsOrigins.includes(origin)) return callback(null, true);
        return callback(new Error('CORS_ORIGIN_FORBIDDEN'));
      },
      methods: ['GET', 'POST', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'x-claim-tokens', 'x-staff-token'],
    })
  );

  // Security headers
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  // Global API rate limiter
  app.use(
    '/api',
    rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 300,
      standardHeaders: true,
      legacyHeaders: false,
      message: { error: 'Rate limit exceeded. Please wait before retrying.' },
    })
  );

  app.use(express.json({ limit: '512kb' }));

  // Top-level health check for cloud platform probes (Render/Railway/Docker)
  app.get('/health', (_req, res) => {
    res.json({ ok: true, service: 'lost-found-detective', env: CONFIG.nodeEnv });
  });

  // Serve validated user uploads safely
  app.use(
    '/uploads',
    express.static(CONFIG.uploadsDir, {
      fallthrough: false,
      setHeaders: (res) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'public, max-age=86400');
      },
    })
  );

  app.use('/api', apiRouter);

  // Serve built React client in production if present
  const clientDist = path.join(CONFIG.rootDir, 'client', 'dist');
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/uploads')) return next();
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  // Global error handler — never leak internal stack traces to client
  app.use((err, _req, res, _next) => {
    if (err?.message === 'CORS_ORIGIN_FORBIDDEN') {
      return res.status(403).json({ error: 'Origin not permitted by CORS policy.' });
    }
    if (err?.status === 404 || err?.code === 'ENOENT') {
      return res.status(404).json({ error: 'Requested resource not found.' });
    }
    console.error('[Server Error]', err?.message || err);
    return res.status(500).json({ error: 'An unexpected server error occurred.' });
  });

  return app;
}

const isMainModule =
  process.argv[1] &&
  path.resolve(process.argv[1]) ===
    path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));

if (isMainModule) {
  const app = await createApp();
  const server = app.listen(CONFIG.port, () => {
    console.log(
      `[Lost & Found Detective] Running on port ${CONFIG.port} (${CONFIG.campusName}) | DB: ${
        /^postgres/i.test(CONFIG.databaseUrl) ? 'PostgreSQL' : 'SQLite'
      }`
    );
  });

  const shutdown = async () => {
    server.close(async () => {
      await store.close();
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
