import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initDb } from './db.js';
import { loadUser, ensureAdmin, initSecret } from './auth.js';
import api from './routes.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const pub = path.join(here, '..', 'public');
const app = express();

app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  next();
});
app.use(express.json({ limit: '25mb' }));

app.get('/healthz', (_req, res) => res.json({ ok: true }));
app.use('/api', loadUser, api);
app.use('/api', (_req, res) => res.status(404).json({ error: 'Не найдено' }));

app.use(express.static(pub, {
  setHeaders: (res, file) => {
    if (/\.(html|js|css|webmanifest)$/.test(file) || file.endsWith('sw.js')) res.setHeader('Cache-Control', 'no-cache');
  },
}));
app.get('/{*splat}', (_req, res) => res.sendFile(path.join(pub, 'index.html')));

const port = Number(process.env.PORT) || 3000;
const kind = await initDb();
if (kind === 'pglite' && process.env.NODE_ENV === 'production') {
  console.warn('ВНИМАНИЕ: DATABASE_URL не задан — данные хранятся во временной локальной БД и пропадут при перезапуске!');
}
await initSecret();
await ensureAdmin();
app.listen(port, () => console.log(`Учёт продаж запущен: http://localhost:${port} (БД: ${kind})`));
