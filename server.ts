import 'dotenv/config';
import express from 'express';
import path from 'path';
import fs from 'fs';
import { createServer as createViteServer } from 'vite';
import { createApiRouter } from './server/routes.ts';
import { isApiKeyConfigured } from './server/gemini.ts';
import { privatePilot } from './server/privatePilot.ts';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';
const pilot = privatePilot(process.env, isProduction);

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  if (pilot) app.use(pilot.gate);
  app.use(express.json({ limit: '5mb' }));
  app.use(express.urlencoded({ extended: true, limit: '5mb' }));

  app.get('/api/session', (_req, res) => {
    res.set('Cache-Control', 'private, no-store').json({
      role: pilot ? 'admin' : 'public',
      cloudVoice: Boolean(pilot && isApiKeyConfigured()),
    });
  });
  // Shared history/projects, all provider calls and audio export belong to the
  // separately protected owner service; public synthesis runs in the browser.
  if (pilot) app.use('/api', createApiRouter());
  else app.use('/api', (_req, res) => {
    res.set('Cache-Control', 'no-store').status(403).json({ errorFa: 'این عملیات برای حساب عمومی فعال نیست.' });
  });
  app.use('/api', (_req, res) => { res.status(404).json({ errorFa: 'مسیر API استودیو آوا پیدا نشد.' }); });

  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir, { setHeaders(res, file) {
      if (file.endsWith('.wasm')) res.setHeader('Content-Type', 'application/wasm');
      if (file.endsWith('.onnx')) res.setHeader('Content-Type', 'application/octet-stream');
    } }));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  const host = pilot ? '127.0.0.1' : (process.env.AVA_LISTEN_HOST || '127.0.0.1');
  app.listen(PORT, host, () => {
    console.log(`AVA STUDIO server listening on http://${host}:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start AVA STUDIO server:', err);
  process.exit(1);
});
