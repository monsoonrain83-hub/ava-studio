import { createHash, timingSafeEqual } from 'node:crypto';
import { closeSync, constants, fstatSync, openSync, readFileSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import type { RequestHandler } from 'express';

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
const MAX_GENERAL = 240;
const MAX_PROVIDER = 8;
const MINUTE = 60_000;
const encode = (s: string) => createHash('sha256').update(s).digest();

// Private, single-account pilot only. A dedicated TLS proxy owns the public origin.
export function privatePilot(env: NodeJS.ProcessEnv, production: boolean): { dataDir: string; gate: RequestHandler } | null {
  if (env.AVA_PRIVATE_PILOT === undefined) return null;
  if (env.AVA_PRIVATE_PILOT !== '1' || !production) throw new Error('Invalid private pilot mode.');
  const external = new URL(env.AVA_PRIVATE_ORIGIN || 'invalid');
  const loopback = external.protocol === 'http:' && external.hostname === '127.0.0.1' && env.AVA_LOCAL_TEST === '1';
  if ((!loopback && external.protocol !== 'https:') || external.href !== external.origin + '/') {
    throw new Error('Private pilot requires an exact dedicated HTTPS origin.');
  }
  const dataDir = env.AVA_DATA_DIR || '';
  if (!path.isAbsolute(dataDir) || realpathSync(dataDir) !== dataDir) throw new Error('Private pilot requires an exact private data directory.');
  const cwd = realpathSync(process.cwd());
  if (dataDir === cwd || dataDir.startsWith(cwd + path.sep)) throw new Error('Private pilot data must be outside the application directory.');
  const dataInfo = statSync(dataDir);
  if (!dataInfo.isDirectory() || (dataInfo.mode & 0o077) !== 0 || (process.getuid && dataInfo.uid !== process.getuid())) {
    throw new Error('Private pilot storage must be owned by the service account and inaccessible to others.');
  }
  const secretPath = env.AVA_PRIVATE_PASSWORD_FILE || '';
  if (!path.isAbsolute(secretPath)) throw new Error('Private pilot requires a private password file.');
  const fd = openSync(secretPath, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  let password: string;
  try {
    const st = fstatSync(fd);
    if (!st.isFile() || st.size < 32 || st.size > 129 || (st.mode & 0o077)
      || (process.getuid && st.uid !== process.getuid())) throw new Error('Private pilot password file is not private.');
    password = readFileSync(fd, 'utf8').trim();
  } finally { closeSync(fd); }
  if (!/^[A-Za-z0-9_-]{32,128}$/.test(password)) throw new Error('Private pilot password must be a strong provisioned token.');
  const expected = encode('ava:' + password);
  password = '';
  let bucketStart = Date.now(), general = 0, provider = 0;
  const gate: RequestHandler = (req, res, next) => {
    res.set({ 'Cache-Control': 'private, no-store', 'Content-Security-Policy': "frame-ancestors 'none'",
      'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
    if (req.headers.host?.toLowerCase() !== external.host.toLowerCase()) { res.status(400).json({ error: 'Invalid studio host.' }); return; }
    const auth = req.headers.authorization || '';
    const match = /^Basic ([A-Za-z0-9+/]{1,182}={0,2})$/i.exec(auth);
    const actual = match ? encode(Buffer.from(match[1], 'base64').toString('utf8')) : encode('');
    if (!timingSafeEqual(expected, actual)) {
      res.set('WWW-Authenticate', 'Basic realm="AVA Private", charset="UTF-8"').status(401).json({ error: 'Private studio authentication required.' });
      return;
    }
    if (!['GET','HEAD','POST','PUT','DELETE'].includes(req.method)) { res.status(405).json({ error: 'Method not allowed.' }); return; }
    const route = req.path.replace(/\/+$/, '').toLowerCase();
    const mutation = !['GET','HEAD'].includes(req.method);
    const modelRead = route === '/api/models';
    if ((mutation && req.headers.origin !== external.origin)
      || (modelRead && (req.headers['sec-fetch-site'] === 'cross-site' || !/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')))
      || (req.headers.origin && req.headers.origin !== external.origin)) {
      res.status(403).json({ error: 'Request must come from the private studio.' }); return;
    }
    if (Number(req.headers['content-length'] || '0') > MAX_UPLOAD_BYTES) { res.status(413).json({ error: 'File is larger than the pilot limit.' }); return; }
    // Existing Express limits cover JSON/form and multer covers chunked document uploads.
    if (req.headers['transfer-encoding'] && !mutation) { res.status(400).json({ error: 'Unexpected request body.' }); return; }
    if (Date.now() - bucketStart >= MINUTE) { bucketStart = Date.now(); general = 0; provider = 0; }
    const isApi = route === '/api' || route.startsWith('/api/');
    const canSpend = modelRead || route.startsWith('/api/tts/') || route.startsWith('/api/linguistic/')
      || (mutation && (route === '/api/jobs' || route.startsWith('/api/jobs/')));
    if (isApi && (++general > MAX_GENERAL || (canSpend && ++provider > MAX_PROVIDER))) {
      res.set('Retry-After', String(Math.max(1, Math.ceil((bucketStart + MINUTE - Date.now()) / 1000)))).status(429).json({ error: 'Private pilot request limit reached.' });
      return;
    }
    delete req.headers.authorization;
    next();
  };
  return { dataDir, gate };
}
