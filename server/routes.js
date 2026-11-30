import { Router } from 'express';
import { q, one, tx } from './db.js';
import {
  requireAuth, requireAdmin, setSession, clearSession, verifyPassword, hashPassword,
  loginLimiter, resetLimiter,
} from './auth.js';

const api = Router();

// ---------- helpers ----------
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const bad = msg => { throw new HttpError(400, msg); };
const notFound = (msg = 'Не найдено') => { throw new HttpError(404, msg); };
const r2 = n => Math.round(Number(n) * 100) / 100;
const isDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
const str = (v, max = 500) => String(v ?? '').trim().slice(0, max);
const int = v => { const n = Number.parseInt(v, 10); return Number.isFinite(n) ? n : null; };
const today = () => new Date().toISOString().slice(0, 10);
const METHODS = { cash: 'Наличные', card: 'Карта', transfer: 'Перевод' };

function money(v, field = 'Сумма') {
  const n = Number(String(v ?? '').replace(/\s/g, '').replace(',', '.'));
  if (!Number.isFinite(n) || n < 0) bad(`${field}: некорректное значение`);
  if (n > 1e12) bad(`${field}: слишком большое значение`);
  return r2(n);
}

function period(query) {
  const from = isDate(query.from) ? query.from : '1900-01-01';
  const to = isDate(query.to) ? query.to : '2999-12-31';
  return { from, to };
}

async function audit(db, req, action, entity, entityId, details = '') {
  await db.query(
    'INSERT INTO audit_log(user_id, user_name, action, entity, entity_id, details) VALUES ($1,$2,$3,$4,$5,$6)',
    [req.user?.id ?? null, req.user?.name || req.user?.login || '', action, entity, entityId ?? null, String(details).slice(0, 1000)],
  );
}

async function settingsMap() {
  const rows = await q("SELECT key, value FROM settings WHERE key <> 'session_secret'");
  return Object.fromEntries(rows.map(r => [r.key, r.value]));
}

// ---------- auth ----------
api.post('/login', loginLimiter, async (req, res) => {
  const login = str(req.body?.login, 100).toLowerCase();
  const password = String(req.body?.password ?? '');
  const u = await one('SELECT * FROM users WHERE lower(login)=$1 AND active', [login]);
  if (!u || !verifyPassword(password, u.pass_hash)) {
    return res.status(401).json({ error: 'Неверный логин или пароль' });
  }
  resetLimiter(req);
  setSession(res, u.id);
  req.user = u;
  await audit({ query: q }, req, 'Вход', 'user', u.id);
  res.json({ id: u.id, login: u.login, name: u.name, role: u.role });
});

api.post('/logout', (req, res) => { clearSession(res); res.json({ ok: true }); });

api.get('/me', requireAuth, async (req, res) => {
  res.json({ user: req.user, settings: await settingsMap() });
});

api.post('/me/password', requireAuth, async (req, res) => {
  const u = await one('SELECT pass_hash FROM users WHERE id=$1', [req.user.id]);
  if (!verifyPassword(String(req.body?.current ?? ''), u.pass_hash)) bad('Текущий пароль неверен');
  const next = String(req.body?.next ?? '');
  if (next.length < 6) bad('Новый пароль — минимум 6 символов');
  await q('UPDATE users SET pass_hash=$1 WHERE id=$2', [hashPassword(next), req.user.id]);
  await audit({ query: q }, req, 'Смена пароля', 'user', req.user.id);
  res.json({ ok: true });
});

api.use(requireAuth);

// ---------- settings ----------
api.put('/settings', requireAdmin, async (req, res) => {
  const allowed = ['company_name', 'currency', 'company_phone', 'company_address'];
  for (const k of allowed) {
    if (k in (req.body || {})) {
      await q('INSERT INTO settings(key,value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value', [k, str(req.body[k], 200)]);
    }
  }
  await audit({ query: q }, req, 'Изменение настроек', 'settings', null);
  res.json(await settingsMap());
});

// ---------- dashboard ----------
api.get('/dashboard', async (req, res) => {
  const d = isDate(req.query.today) ? req.query.today : today();
  const monthStart = d.slice(0, 8) + '01';
  const k = await one(`
    SELECT
      (SELECT COALESCE(SUM(total),0) FROM sales)                                  AS total_sales,
      (SELECT COALESCE(SUM(amount),0) FROM payments)                              AS total_paid,
      (SELECT COUNT(*) FROM stores WHERE active)                                  AS stores,
      (SELECT COUNT(*) FROM products WHERE active)                                AS products,
      (SELECT COALESCE(SUM(total),0) FROM sales WHERE sale_date = $1::date)       AS today_sales,
      (SELECT COUNT(*) FROM sales WHERE sale_date = $1::date)                     AS today_count,
      (SELECT COALESCE(SUM(amount),0) FROM payments WHERE pay_date = $1::date)    AS today_paid,
      (SELECT COALESCE(SUM(total),0) FROM sales WHERE sale_date >= $2::date AND sale_date <= $1::date) AS month_sales,
      (SELECT COUNT(*) FROM sales WHERE sale_date >= $2::date AND sale_date <= $1::date)               AS month_count,
      (SELECT COALESCE(SUM(amount),0) FROM payments WHERE pay_date >= $2::date AND pay_date <= $1::date) AS month_paid
  `, [d, monthStart]);
  k.debt = r2(k.total_sales - k.total_paid);

  const chart = await q(`
    SELECT to_char(g.day, 'YYYY-MM-DD') AS day,
           COALESCE((SELECT SUM(total) FROM sales WHERE sale_date = g.day), 0)   AS sales,
           COALESCE((SELECT SUM(amount) FROM payments WHERE pay_date = g.day), 0) AS paid
    FROM generate_series($1::date - 13, $1::date, interval '1 day') AS g(day)
    ORDER BY g.day`, [d]);

  const debtors = await q(`
    SELECT st.id, st.name, st.phone, SUM(b.debt) AS debt, COUNT(*) FILTER (WHERE b.debt > 0) AS unpaid
    FROM sale_balances b JOIN stores st ON st.id = b.store_id
    GROUP BY st.id HAVING SUM(b.debt) > 0
    ORDER BY SUM(b.debt) DESC LIMIT 5`);

  const recent = await q(`
    SELECT b.id, b.sale_date, b.total, b.paid, b.debt, st.name AS store_name
    FROM sale_balances b JOIN stores st ON st.id = b.store_id
    ORDER BY b.created_at DESC LIMIT 6`);

  res.json({ kpi: k, chart, debtors, recent });
});

// ---------- products ----------
api.get('/products', async (req, res) => {
  const search = str(req.query.q, 100);
  const all = req.query.all === '1';
  const rows = await q(`
    SELECT p.*,
      COALESCE((SELECT SUM(qty) FROM sale_items si WHERE si.product_id = p.id), 0) AS sold_qty
    FROM products p
    WHERE ($1 = '' OR p.name ILIKE '%' || $1 || '%') AND ($2 OR p.active)
    ORDER BY p.active DESC, p.name`, [search, all]);
  res.json(rows);
});

api.post('/products', requireAdmin, async (req, res) => {
  const name = str(req.body?.name, 120);
  if (!name) bad('Укажите название товара');
  const price = money(req.body?.price, 'Цена');
  const unit = str(req.body?.unit, 20) || 'шт';
  const row = await tx(async db => {
    const [p] = await db.query('INSERT INTO products(name, price, unit) VALUES ($1,$2,$3) RETURNING *', [name, price, unit]);
    await db.query('INSERT INTO price_history(product_id, old_price, new_price, changed_by) VALUES ($1,NULL,$2,$3)', [p.id, price, req.user.id]);
    await audit(db, req, 'Добавлен товар', 'product', p.id, `${name} — ${price}`);
    return p;
  });
  res.status(201).json(row);
});

api.put('/products/:id', requireAdmin, async (req, res) => {
  const id = int(req.params.id);
  const row = await tx(async db => {
    const [cur] = await db.query('SELECT * FROM products WHERE id=$1 FOR UPDATE', [id]);
    if (!cur) notFound('Товар не найден');
    const name = 'name' in req.body ? str(req.body.name, 120) : cur.name;
    if (!name) bad('Укажите название товара');
    const price = 'price' in req.body ? money(req.body.price, 'Цена') : cur.price;
    const unit = 'unit' in req.body ? (str(req.body.unit, 20) || 'шт') : cur.unit;
    const active = 'active' in req.body ? Boolean(req.body.active) : cur.active;
    const [p] = await db.query(
      'UPDATE products SET name=$1, price=$2, unit=$3, active=$4, updated_at=now() WHERE id=$5 RETURNING *',
      [name, price, unit, active, id]);
    if (r2(cur.price) !== r2(price)) {
      await db.query('INSERT INTO price_history(product_id, old_price, new_price, changed_by) VALUES ($1,$2,$3,$4)', [id, cur.price, price, req.user.id]);
      await audit(db, req, 'Изменена цена', 'product', id, `${name}: ${cur.price} → ${price}`);
    } else {
      await audit(db, req, 'Изменён товар', 'product', id, name);
    }
    return p;
  });
  res.json(row);
});

api.get('/products/:id/prices', async (req, res) => {
  res.json(await q(`
    SELECT h.*, u.name AS user_name FROM price_history h LEFT JOIN users u ON u.id = h.changed_by
    WHERE h.product_id=$1 ORDER BY h.changed_at DESC`, [int(req.params.id)]));
});

// ---------- stores ----------
const STORE_SELECT = `
  SELECT st.*, COALESCE(b.sold,0) AS sold, COALESCE(b.paid,0) AS paid, COALESCE(b.debt,0) AS debt,
         b.last_sale, COALESCE(b.sales_count,0) AS sales_count, COALESCE(b.unpaid_count,0) AS unpaid_count
  FROM stores st
  LEFT JOIN (
    SELECT store_id, SUM(total) AS sold, SUM(paid) AS paid, SUM(debt) AS debt, MAX(sale_date) AS last_sale,
           COUNT(*) AS sales_count, COUNT(*) FILTER (WHERE debt > 0) AS unpaid_count
    FROM sale_balances GROUP BY store_id
  ) b ON b.store_id = st.id`;

api.get('/stores', async (req, res) => {
  const search = str(req.query.q, 100);
  const onlyDebt = req.query.debt === '1';
  const all = req.query.all === '1';
  const order = req.query.sort === 'debt' || onlyDebt ? 'COALESCE(b.debt,0) DESC, st.name' : 'st.name';
  const rows = await q(`${STORE_SELECT}
    WHERE ($1 = '' OR st.name ILIKE '%'||$1||'%' OR st.contact ILIKE '%'||$1||'%' OR st.phone ILIKE '%'||$1||'%' OR st.address ILIKE '%'||$1||'%')
      AND ($2 = false OR COALESCE(b.debt,0) > 0)
      AND ($3 OR st.active)
    ORDER BY ${order}`, [search, onlyDebt, all]);
  res.json(rows);
});

api.get('/stores/:id', async (req, res) => {
  const id = int(req.params.id);
  const store = await one(`${STORE_SELECT} WHERE st.id=$1`, [id]);
  if (!store) notFound('Магазин не найден');
  const sales = await q(`
    SELECT b.*, (SELECT string_agg(product_name || ' × ' || qty, ', ' ORDER BY id) FROM sale_items WHERE sale_id=b.id) AS items_text
    FROM sale_balances b WHERE b.store_id=$1 ORDER BY b.sale_date DESC, b.id DESC LIMIT 200`, [id]);
  const payments = await q('SELECT * FROM payments WHERE store_id=$1 ORDER BY pay_date DESC, id DESC LIMIT 200', [id]);
  res.json({ store, sales, payments });
});

function storeFields(body, cur = {}) {
  const pick = (k, max) => (k in body ? str(body[k], max) : (cur[k] ?? ''));
  const f = {
    name: pick('name', 150), contact: pick('contact', 150), phone: pick('phone', 50),
    address: pick('address', 300), notes: pick('notes', 1000),
  };
  if (!f.name) bad('Укажите название магазина');
  return f;
}

// Магазин может добавить любой сотрудник (при первой продаже), редактировать — только администратор.
api.post('/stores', async (req, res) => {
  const f = storeFields(req.body || {});
  const dup = await one('SELECT id FROM stores WHERE lower(name)=lower($1) AND active', [f.name]);
  if (dup) bad('Магазин с таким названием уже есть');
  const row = await tx(async db => {
    const [s] = await db.query(
      'INSERT INTO stores(name, contact, phone, address, notes) VALUES ($1,$2,$3,$4,$5) RETURNING *',
      [f.name, f.contact, f.phone, f.address, f.notes]);
    await audit(db, req, 'Добавлен магазин', 'store', s.id, f.name);
    return s;
  });
  res.status(201).json(row);
});

api.put('/stores/:id', requireAdmin, async (req, res) => {
  const id = int(req.params.id);
  const cur = await one('SELECT * FROM stores WHERE id=$1', [id]);
  if (!cur) notFound('Магазин не найден');
  const f = storeFields(req.body || {}, cur);
  const active = 'active' in (req.body || {}) ? Boolean(req.body.active) : cur.active;
  const row = await tx(async db => {
    const [s] = await db.query(
      'UPDATE stores SET name=$1, contact=$2, phone=$3, address=$4, notes=$5, active=$6 WHERE id=$7 RETURNING *',
      [f.name, f.contact, f.phone, f.address, f.notes, active, id]);
    await audit(db, req, active ? 'Изменён магазин' : 'Магазин в архиве', 'store', id, f.name);
    return s;
  });
  res.json(row);
});

// Оплата долга магазина: сумма распределяется по неоплаченным продажам, начиная с самой старой.
api.post('/stores/:id/pay', async (req, res) => {
  const id = int(req.params.id);
  const payDate = isDate(req.body?.pay_date) ? req.body.pay_date : today();
  const method = METHODS[req.body?.method] ? req.body.method : 'cash';
  const note = str(req.body?.note, 300);
  const result = await tx(async db => {
    const [store] = await db.query('SELECT * FROM stores WHERE id=$1 FOR UPDATE', [id]);
    if (!store) notFound('Магазин не найден');
    const open = await db.query(
      'SELECT id, debt FROM sale_balances WHERE store_id=$1 AND debt > 0 ORDER BY sale_date, id', [id]);
    const totalDebt = r2(open.reduce((s, r) => s + r.debt, 0));
    if (totalDebt <= 0) bad('У магазина нет задолженности');
    let amount = req.body?.full ? totalDebt : money(req.body?.amount);
    if (amount <= 0) bad('Укажите сумму оплаты');
    if (amount > totalDebt) bad(`Сумма больше долга (${totalDebt})`);
    const created = [];
    for (const s of open) {
      if (amount <= 0) break;
      const part = r2(Math.min(amount, s.debt));
      const [p] = await db.query(
        'INSERT INTO payments(sale_id, store_id, amount, pay_date, method, note, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *',
        [s.id, id, part, payDate, method, note, req.user.id]);
      created.push(p);
      amount = r2(amount - part);
    }
    const paid = r2(created.reduce((s, p) => s + p.amount, 0));
    await audit(db, req, 'Оплата долга', 'store', id, `${store.name}: ${paid} (продаж: ${created.length})`);
    return { paid, payments: created, debt_left: r2(totalDebt - paid) };
  });
  res.status(201).json(result);
});

// ---------- sales ----------
api.get('/sales', async (req, res) => {
  const { from, to } = period(req.query);
  const storeId = int(req.query.store_id);
  const status = req.query.status; // debt | paid
  const search = str(req.query.q, 100);
  const limit = Math.min(int(req.query.limit) || 50, 500);
  const offset = Math.max(int(req.query.offset) || 0, 0);
  const where = `
    b.sale_date BETWEEN $1::date AND $2::date
    AND ($3::int IS NULL OR b.store_id = $3)
    AND ($4 = '' OR ($4 = 'debt' AND b.debt > 0) OR ($4 = 'paid' AND b.debt <= 0))
    AND ($5 = '' OR st.name ILIKE '%'||$5||'%' OR b.id::text = $5)`;
  const params = [from, to, storeId, status === 'debt' || status === 'paid' ? status : '', search];
  const rows = await q(`
    SELECT b.*, st.name AS store_name,
      (SELECT string_agg(product_name || ' × ' || qty, ', ' ORDER BY id) FROM sale_items WHERE sale_id=b.id) AS items_text,
      (SELECT SUM(qty) FROM sale_items WHERE sale_id=b.id) AS items_qty
    FROM sale_balances b JOIN stores st ON st.id=b.store_id
    WHERE ${where}
    ORDER BY b.sale_date DESC, b.id DESC
    LIMIT ${limit} OFFSET ${offset}`, params);
  const sum = await one(`
    SELECT COUNT(*) AS count, COALESCE(SUM(b.total),0) AS total, COALESCE(SUM(b.paid),0) AS paid, COALESCE(SUM(b.debt),0) AS debt
    FROM sale_balances b JOIN stores st ON st.id=b.store_id WHERE ${where}`, params);
  res.json({ rows, summary: sum });
});

async function loadSale(id) {
  const sale = await one(`
    SELECT b.*, st.name AS store_name, st.contact AS store_contact, st.phone AS store_phone, st.address AS store_address,
           u.name AS created_by_name
    FROM sale_balances b JOIN stores st ON st.id=b.store_id LEFT JOIN users u ON u.id=b.created_by
    WHERE b.id=$1`, [id]);
  if (!sale) notFound('Продажа не найдена');
  sale.items = await q('SELECT * FROM sale_items WHERE sale_id=$1 ORDER BY id', [id]);
  sale.payments = await q(`
    SELECT p.*, u.name AS created_by_name FROM payments p LEFT JOIN users u ON u.id=p.created_by
    WHERE p.sale_id=$1 ORDER BY p.pay_date, p.id`, [id]);
  return sale;
}

api.get('/sales/:id', async (req, res) => res.json(await loadSale(int(req.params.id))));

api.post('/sales', async (req, res) => {
  const b = req.body || {};
  const storeId = int(b.store_id);
  const saleDate = isDate(b.sale_date) ? b.sale_date : today();
  const items = Array.isArray(b.items) ? b.items : [];
  // объединяем повторяющиеся товары
  const qtyById = new Map();
  for (const it of items) {
    const pid = int(it.product_id);
    const qty = int(it.qty);
    if (!pid || !qty || qty <= 0) continue;
    if (qty > 100000) bad('Слишком большое количество');
    qtyById.set(pid, (qtyById.get(pid) || 0) + qty);
  }
  if (!storeId) bad('Выберите магазин');
  if (!qtyById.size) bad('Добавьте хотя бы один товар');
  const method = METHODS[b.method] ? b.method : 'cash';

  const id = await tx(async db => {
    const [store] = await db.query('SELECT id, name FROM stores WHERE id=$1', [storeId]);
    if (!store) bad('Магазин не найден');
    const lines = [];
    for (const [pid, qty] of qtyById) {
      const [p] = await db.query('SELECT * FROM products WHERE id=$1', [pid]);
      if (!p) bad('Товар не найден');
      if (!p.active) bad(`Товар «${p.name}» снят с продажи`);
      lines.push({ p, qty, amount: r2(p.price * qty) });
    }
    const total = r2(lines.reduce((s, l) => s + l.amount, 0));
    let paidNow = 0;
    if (b.payment === 'full') paidNow = total;
    else if (b.payment === 'partial') {
      paidNow = money(b.paid_amount, 'Сумма оплаты');
      if (paidNow <= 0) bad('Укажите сумму частичной оплаты');
      if (paidNow > total) bad('Оплата больше суммы продажи');
    }
    const [sale] = await db.query(
      'INSERT INTO sales(store_id, sale_date, total, note, created_by) VALUES ($1,$2,$3,$4,$5) RETURNING id',
      [storeId, saleDate, total, str(b.note, 500), req.user.id]);
    for (const l of lines) {
      await db.query(
        'INSERT INTO sale_items(sale_id, product_id, product_name, unit, price, qty, amount) VALUES ($1,$2,$3,$4,$5,$6,$7)',
        [sale.id, l.p.id, l.p.name, l.p.unit, l.p.price, l.qty, l.amount]);
    }
    if (paidNow > 0) {
      await db.query(
        'INSERT INTO payments(sale_id, store_id, amount, pay_date, method, created_by) VALUES ($1,$2,$3,$4,$5,$6)',
        [sale.id, storeId, paidNow, saleDate, method, req.user.id]);
    }
    await audit(db, req, 'Новая продажа', 'sale', sale.id, `${store.name}: ${total}, оплачено ${paidNow}`);
    return sale.id;
  });
  res.status(201).json(await loadSale(id));
});

api.delete('/sales/:id', requireAdmin, async (req, res) => {
  const id = int(req.params.id);
  await tx(async db => {
    const [s] = await db.query('SELECT s.*, st.name AS store_name FROM sales s JOIN stores st ON st.id=s.store_id WHERE s.id=$1', [id]);
    if (!s) notFound('Продажа не найдена');
    await db.query('DELETE FROM sales WHERE id=$1', [id]);
    await audit(db, req, 'Удалена продажа', 'sale', id, `№${id}, ${s.store_name}, ${s.sale_date}, ${s.total}`);
  });
  res.json({ ok: true });
});

// ---------- payments ----------
api.get('/payments', async (req, res) => {
  const { from, to } = period(req.query);
  const storeId = int(req.query.store_id);
  const limit = Math.min(int(req.query.limit) || 100, 1000);
  const rows = await q(`
    SELECT p.*, st.name AS store_name, u.name AS created_by_name
    FROM payments p JOIN stores st ON st.id=p.store_id LEFT JOIN users u ON u.id=p.created_by
    WHERE p.pay_date BETWEEN $1::date AND $2::date AND ($3::int IS NULL OR p.store_id=$3)
    ORDER BY p.pay_date DESC, p.id DESC LIMIT ${limit}`, [from, to, storeId]);
  const sum = await one(`
    SELECT COUNT(*) AS count, COALESCE(SUM(amount),0) AS total FROM payments p
    WHERE p.pay_date BETWEEN $1::date AND $2::date AND ($3::int IS NULL OR p.store_id=$3)`, [from, to, storeId]);
  res.json({ rows, summary: sum });
});

api.post('/payments', async (req, res) => {
  const saleId = int(req.body?.sale_id);
  const payDate = isDate(req.body?.pay_date) ? req.body.pay_date : today();
  const method = METHODS[req.body?.method] ? req.body.method : 'cash';
  const row = await tx(async db => {
    const [s] = await db.query('SELECT id, store_id FROM sales WHERE id=$1 FOR UPDATE', [saleId]);
    if (!s) notFound('Продажа не найдена');
    const [bal] = await db.query('SELECT debt FROM sale_balances WHERE id=$1', [saleId]);
    if (bal.debt <= 0) bad('Продажа уже полностью оплачена');
    const amount = req.body?.full ? bal.debt : money(req.body?.amount);
    if (amount <= 0) bad('Укажите сумму оплаты');
    if (amount > bal.debt) bad(`Сумма больше остатка долга (${bal.debt})`);
    const [p] = await db.query(
      'INSERT INTO payments(sale_id, store_id, amount, pay_date, method, note, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *',
      [saleId, s.store_id, amount, payDate, method, str(req.body?.note, 300), req.user.id]);
    await audit(db, req, 'Оплата', 'sale', saleId, `${amount}`);
    return p;
  });
  res.status(201).json(row);
});

api.delete('/payments/:id', requireAdmin, async (req, res) => {
  const id = int(req.params.id);
  await tx(async db => {
    const [p] = await db.query('DELETE FROM payments WHERE id=$1 RETURNING *', [id]);
    if (!p) notFound('Оплата не найдена');
    await audit(db, req, 'Удалена оплата', 'sale', p.sale_id, `${p.amount} от ${p.pay_date}`);
  });
  res.json({ ok: true });
});

// ---------- reports ----------
async function buildReport(from, to) {
  const summary = await one(`
    SELECT
      (SELECT COUNT(*) FROM sales WHERE sale_date BETWEEN $1::date AND $2::date)                 AS sales_count,
      (SELECT COALESCE(SUM(total),0) FROM sales WHERE sale_date BETWEEN $1::date AND $2::date)   AS sales_total,
      (SELECT COALESCE(SUM(amount),0) FROM payments WHERE pay_date BETWEEN $1::date AND $2::date) AS paid_total,
      (SELECT COALESCE(SUM(qty),0) FROM sale_items si JOIN sales s ON s.id=si.sale_id
         WHERE s.sale_date BETWEEN $1::date AND $2::date)                                         AS units,
      (SELECT COALESCE(SUM(debt),0) FROM sale_balances WHERE sale_date BETWEEN $1::date AND $2::date) AS period_debt,
      (SELECT COALESCE(SUM(debt),0) FROM sale_balances)                                           AS total_debt`, [from, to]);
  summary.avg_check = summary.sales_count ? r2(summary.sales_total / summary.sales_count) : 0;

  const byStore = await q(`
    SELECT st.id, st.name, COUNT(*) AS count, SUM(b.total) AS total, SUM(b.paid) AS paid, SUM(b.debt) AS debt
    FROM sale_balances b JOIN stores st ON st.id=b.store_id
    WHERE b.sale_date BETWEEN $1::date AND $2::date
    GROUP BY st.id ORDER BY SUM(b.total) DESC`, [from, to]);

  const byProduct = await q(`
    SELECT COALESCE(p.id, 0) AS id, COALESCE(p.name, MAX(si.product_name)) AS name, MAX(si.unit) AS unit,
           SUM(si.qty) AS qty, SUM(si.amount) AS amount,
           ROUND(SUM(si.amount) / NULLIF(SUM(si.qty),0), 2) AS avg_price
    FROM sale_items si JOIN sales s ON s.id=si.sale_id LEFT JOIN products p ON p.id=si.product_id
    WHERE s.sale_date BETWEEN $1::date AND $2::date
    GROUP BY p.id, p.name ORDER BY SUM(si.amount) DESC`, [from, to]);

  const debts = await q(`
    SELECT st.id, st.name, st.contact, st.phone, SUM(b.debt) AS debt,
           COUNT(*) FILTER (WHERE b.debt > 0) AS unpaid_count,
           MIN(b.sale_date) FILTER (WHERE b.debt > 0) AS oldest
    FROM sale_balances b JOIN stores st ON st.id=b.store_id
    GROUP BY st.id HAVING SUM(b.debt) > 0 ORDER BY SUM(b.debt) DESC`);

  const daily = await q(`
    SELECT to_char(sale_date,'YYYY-MM-DD') AS day, SUM(total) AS total, COUNT(*) AS count
    FROM sales WHERE sale_date BETWEEN $1::date AND $2::date GROUP BY sale_date ORDER BY sale_date`, [from, to]);

  return { from, to, summary, byStore, byProduct, debts, daily };
}

api.get('/reports', async (req, res) => {
  const { from, to } = period(req.query);
  res.json(await buildReport(from, to));
});

// ---------- export (CSV для Excel: UTF-8 BOM + «;») ----------
function csv(columns, rows) {
  const cell = v => {
    if (v === null || v === undefined) return '';
    if (typeof v === 'number') return String(v).replace('.', ',');
    const s = String(v);
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [columns.map(c => cell(c[1])).join(';')];
  for (const r of rows) lines.push(columns.map(c => cell(r[c[0]])).join(';'));
  return '﻿' + lines.join('\r\n');
}

api.get('/export/:kind', async (req, res) => {
  const { from, to } = period(req.query);
  let name, body;
  switch (req.params.kind) {
    case 'sales': {
      const rows = await q(`
        SELECT b.id, to_char(b.sale_date,'DD.MM.YYYY') AS date, st.name AS store,
          (SELECT string_agg(product_name || ' × ' || qty || ' по ' || price::float8, '; ' ORDER BY id) FROM sale_items WHERE sale_id=b.id) AS items,
          b.total, b.paid, b.debt
        FROM sale_balances b JOIN stores st ON st.id=b.store_id
        WHERE b.sale_date BETWEEN $1::date AND $2::date ORDER BY b.sale_date, b.id`, [from, to]);
      name = 'prodazhi';
      body = csv([['id', '№'], ['date', 'Дата'], ['store', 'Магазин'], ['items', 'Товары'], ['total', 'Сумма'], ['paid', 'Оплачено'], ['debt', 'Долг']], rows);
      break;
    }
    case 'payments': {
      const rows = await q(`
        SELECT p.id, to_char(p.pay_date,'DD.MM.YYYY') AS date, st.name AS store, p.sale_id, p.amount, p.method, p.note
        FROM payments p JOIN stores st ON st.id=p.store_id
        WHERE p.pay_date BETWEEN $1::date AND $2::date ORDER BY p.pay_date, p.id`, [from, to]);
      rows.forEach(r => { r.method = METHODS[r.method] || r.method; });
      name = 'oplaty';
      body = csv([['id', '№'], ['date', 'Дата'], ['store', 'Магазин'], ['sale_id', 'Продажа №'], ['amount', 'Сумма'], ['method', 'Способ'], ['note', 'Комментарий']], rows);
      break;
    }
    case 'debts': {
      const { debts } = await buildReport(from, to);
      name = 'dolgi';
      body = csv([['name', 'Магазин'], ['contact', 'Контакт'], ['phone', 'Телефон'], ['unpaid_count', 'Неоплаченных продаж'], ['oldest', 'Самая старая'], ['debt', 'Долг']], debts);
      break;
    }
    case 'products': {
      const { byProduct } = await buildReport(from, to);
      name = 'tovary';
      body = csv([['name', 'Товар'], ['unit', 'Ед.'], ['qty', 'Продано'], ['avg_price', 'Средняя цена'], ['amount', 'Сумма']], byProduct);
      break;
    }
    case 'stores': {
      const { byStore } = await buildReport(from, to);
      name = 'magaziny';
      body = csv([['name', 'Магазин'], ['count', 'Продаж'], ['total', 'Сумма'], ['paid', 'Оплачено'], ['debt', 'Долг']], byStore);
      break;
    }
    default: notFound();
  }
  const suffix = from === '1900-01-01' ? 'vse' : `${from}_${to}`;
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${name}_${suffix}.csv"`);
  res.send(body);
});

// ---------- users (admin) ----------
api.get('/users', requireAdmin, async (_req, res) => {
  res.json(await q('SELECT id, login, name, role, active, created_at FROM users ORDER BY id'));
});

api.post('/users', requireAdmin, async (req, res) => {
  const login = str(req.body?.login, 50).toLowerCase();
  if (!/^[a-z0-9._-]{3,50}$/.test(login)) bad('Логин: 3–50 символов, латиница, цифры, . _ -');
  const password = String(req.body?.password ?? '');
  if (password.length < 6) bad('Пароль — минимум 6 символов');
  const role = req.body?.role === 'admin' ? 'admin' : 'seller';
  if (await one('SELECT id FROM users WHERE lower(login)=$1', [login])) bad('Такой логин уже есть');
  const [u] = await q(
    'INSERT INTO users(login, name, role, pass_hash) VALUES ($1,$2,$3,$4) RETURNING id, login, name, role, active',
    [login, str(req.body?.name, 100), role, hashPassword(password)]);
  await audit({ query: q }, req, 'Добавлен пользователь', 'user', u.id, `${login} (${role})`);
  res.status(201).json(u);
});

api.put('/users/:id', requireAdmin, async (req, res) => {
  const id = int(req.params.id);
  const cur = await one('SELECT * FROM users WHERE id=$1', [id]);
  if (!cur) notFound('Пользователь не найден');
  const b = req.body || {};
  const role = 'role' in b ? (b.role === 'admin' ? 'admin' : 'seller') : cur.role;
  const active = 'active' in b ? Boolean(b.active) : cur.active;
  if (id === req.user.id && (role !== 'admin' || !active)) bad('Нельзя снять права или отключить самого себя');
  const name = 'name' in b ? str(b.name, 100) : cur.name;
  let hash = cur.pass_hash;
  if (b.password) {
    if (String(b.password).length < 6) bad('Пароль — минимум 6 символов');
    hash = hashPassword(String(b.password));
  }
  const [u] = await q(
    'UPDATE users SET name=$1, role=$2, active=$3, pass_hash=$4 WHERE id=$5 RETURNING id, login, name, role, active',
    [name, role, active, hash, id]);
  await audit({ query: q }, req, 'Изменён пользователь', 'user', id, `${cur.login}${b.password ? ' (новый пароль)' : ''}`);
  res.json(u);
});

// ---------- audit log (admin) ----------
api.get('/audit', requireAdmin, async (req, res) => {
  const limit = Math.min(int(req.query.limit) || 100, 500);
  const offset = Math.max(int(req.query.offset) || 0, 0);
  res.json(await q(`SELECT * FROM audit_log ORDER BY id DESC LIMIT ${limit} OFFSET ${offset}`));
});

// ---------- backup / restore (admin) ----------
const BACKUP_TABLES = ['settings', 'products', 'price_history', 'stores', 'sales', 'sale_items', 'payments', 'audit_log'];

api.get('/backup', requireAdmin, async (req, res) => {
  const data = { app: 'konditer-uchet', version: 1, created_at: new Date().toISOString(), tables: {} };
  for (const t of BACKUP_TABLES) {
    data.tables[t] = await q(t === 'settings' ? "SELECT * FROM settings WHERE key <> 'session_secret'" : `SELECT * FROM ${t} ORDER BY 1`);
  }
  await audit({ query: q }, req, 'Резервная копия', 'backup', null);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="backup_${today()}.json"`);
  res.send(JSON.stringify(data));
});

api.post('/restore', requireAdmin, async (req, res) => {
  const data = req.body;
  if (data?.app !== 'konditer-uchet' || !data.tables) bad('Это не файл резервной копии');
  const counts = await tx(async db => {
    const [secret] = await db.query("SELECT value FROM settings WHERE key='session_secret'");
    await db.query(`TRUNCATE ${[...BACKUP_TABLES].reverse().join(', ')} RESTART IDENTITY CASCADE`);
    const counts = {};
    for (const t of BACKUP_TABLES) {
      const rows = Array.isArray(data.tables[t]) ? data.tables[t] : [];
      const cols = (await db.query(
        `SELECT column_name FROM information_schema.columns WHERE table_name=$1 AND table_schema=current_schema()`, [t])).map(c => c.column_name);
      for (const r of rows) {
        if (t === 'settings' && r.key === 'session_secret') continue;
        const keys = Object.keys(r).filter(k => cols.includes(k));
        await db.query(
          `INSERT INTO ${t}(${keys.join(',')}) VALUES (${keys.map((_, i) => '$' + (i + 1)).join(',')})`,
          keys.map(k => r[k]));
      }
      if (t !== 'settings') {
        await db.query(`SELECT setval(pg_get_serial_sequence('${t}','id'), COALESCE((SELECT MAX(id) FROM ${t}),0) + 1, false)`);
      }
      counts[t] = rows.length;
    }
    if (secret) await db.query("INSERT INTO settings(key,value) VALUES ('session_secret',$1) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value", [secret.value]);
    await audit(db, req, 'Восстановление из копии', 'backup', null, JSON.stringify(counts));
    return counts;
  });
  res.json({ ok: true, counts });
});

// ---------- errors ----------
api.use((err, _req, res, _next) => {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'Файл слишком большой' });
  console.error(err);
  res.status(500).json({ error: 'Ошибка сервера' });
});

export default api;
