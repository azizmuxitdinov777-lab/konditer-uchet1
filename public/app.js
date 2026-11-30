// Учёт продаж — клиентское приложение (SPA без сборки).
'use strict';

// ================= utils =================
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const state = { me: null, settings: {}, installPrompt: null };
const isAdmin = () => state.me?.role === 'admin';
const nf = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
const num = n => nf.format(Number(n) || 0);
const money = n => `${num(n)}${state.settings.currency ? ' ' + esc(state.settings.currency) : ''}`;
const parseMoney = s => { const n = Number(String(s ?? '').replace(/[\s ]/g, '').replace(',', '.')); return Number.isFinite(n) ? n : NaN; };
const r2 = n => Math.round(n * 100) / 100;
const pad = n => String(n).padStart(2, '0');
const localISO = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const toDate = iso => new Date(String(iso).slice(0, 10) + 'T00:00:00');
const fmtDate = iso => (iso ? toDate(iso).toLocaleDateString('ru-RU') : '');
function fmtDay(iso) {
  if (!iso) return '';
  const t = localISO(), y = localISO(new Date(Date.now() - 864e5));
  const s = String(iso).slice(0, 10);
  if (s === t) return 'сегодня';
  if (s === y) return 'вчера';
  const d = toDate(s);
  return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) });
}
const fmtDateTime = ts => new Date(ts).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
const initials = name => esc(String(name || '?').replace(/[«»"']/g, '').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?');
const plural = (n, a, b, c) => { n = Math.abs(n) % 100; const n1 = n % 10; return n > 10 && n < 20 ? c : n1 > 1 && n1 < 5 ? b : n1 === 1 ? a : c; };
const debounce = (fn, ms = 250) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const METHODS = { cash: 'Наличные', card: 'Карта', transfer: 'Перевод' };

const ICONS = {
  home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
  receipt: '<path d="M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  wallet: '<path d="M3 7a2 2 0 0 1 2-2h13v4"/><path d="M3 7v11a2 2 0 0 0 2 2h15V9H5a2 2 0 0 1-2-2z"/><circle cx="16" cy="14.5" r="1.2"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  store: '<path d="M4 9 5.5 4h13L20 9"/><path d="M4 9v11h16V9"/><path d="M4 9a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0 2.7 2.7 0 0 0 5.3 0"/><path d="M10 20v-5h4v5"/>',
  cake: '<path d="M4 21h16"/><path d="M5 21v-7a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v7"/><path d="M5 16c1.5 1 3 1 4.5 0s3-1 4.5 0 3 1 4.5 0"/><path d="M12 12V8"/><path d="M12 5.5c.8-.8.8-2 0-2.5-.8.5-.8 1.7 0 2.5z"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.5 3.4-5.5 6.5-5.5s5.7 2 6.5 5.5"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18.5 14.8c1.7.8 2.7 2.6 3 5.2"/>',
  download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
  upload: '<path d="M12 16V5M7 10l5-5 5 5M5 20h14"/>',
  printer: '<path d="M7 9V3h10v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M7 14h10v7H7z"/>',
  phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  right: '<path d="m9 6 6 6-6 6"/>',
  left: '<path d="m15 6-6 6 6 6"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  check: '<path d="m5 12 5 5 9-10"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m14 6 4 4"/>',
  logout: '<path d="M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 16l-4-4 4-4M6 12h11"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1 7 17M17 7l2.1-2.1"/>',
  pin: '<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  cash: '<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 12h.01M18 12h.01"/>',
  history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="m10.8 12.2 9.2-9.2M17 6l3 3M14 9l2 2"/>',
  shield: '<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4.2-6 8-6s7 2 8 6"/>',
  smartphone: '<rect x="6" y="2" width="12" height="20" rx="3"/><path d="M11 18h2"/>',
  database: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
};
const icon = (n, cls = '') => `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n] || ''}</svg>`;

// ================= API =================
async function api(path, { method = 'GET', body } = {}) {
  const opts = { method, credentials: 'same-origin', headers: {} };
  if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
  let res;
  try { res = await fetch('/api' + path, opts); } catch { throw new Error('Нет соединения с сервером'); }
  let data = null;
  try { data = await res.json(); } catch { /* пусто */ }
  if (res.status === 401 && path !== '/login') { state.me = null; renderLogin(); throw new Error(data?.error || 'Требуется вход'); }
  if (!res.ok) throw new Error(data?.error || `Ошибка ${res.status}`);
  return data;
}

// ================= UI primitives =================
function toast(msg, type = 'ok') {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.innerHTML = `${type === 'ok' ? icon('check', 'sm') : ''}<span>${esc(msg)}</span>`;
  $('#toasts').appendChild(el);
  setTimeout(() => { el.style.transition = 'opacity .3s'; el.style.opacity = '0'; setTimeout(() => el.remove(), 300); }, type === 'err' ? 4200 : 2600);
}

function sheet(title, html, onMount) {
  const bd = document.createElement('div');
  bd.className = 'backdrop';
  bd.innerHTML = `<div class="sheet" role="dialog" aria-modal="true"><div class="grab"></div>
    <h2><span>${title}</span><button class="icon-btn" data-close aria-label="Закрыть">${icon('x')}</button></h2>
    <div class="sheet-body">${html}</div></div>`;
  document.body.appendChild(bd);
  requestAnimationFrame(() => bd.classList.add('in'));
  const onKey = e => { if (e.key === 'Escape') close(); };
  function close() {
    bd.classList.remove('in');
    document.removeEventListener('keydown', onKey);
    setTimeout(() => bd.remove(), 260);
  }
  document.addEventListener('keydown', onKey);
  bd.addEventListener('click', e => { if (e.target === bd || e.target.closest('[data-close]')) close(); });
  const s = { el: $('.sheet', bd), close };
  onMount?.(s);
  const first = $('input:not([type=hidden]):not([type=checkbox]), textarea', s.el);
  if (first && matchMedia('(pointer:fine)').matches) setTimeout(() => first.focus(), 120);
  return s;
}

function confirmBox(text, { ok = 'Подтвердить', danger = false, sub = '' } = {}) {
  return new Promise(resolve => {
    let done = false;
    const s = sheet('Подтверждение', `
      <p style="margin:0 0 6px;font-size:16px;font-weight:600">${esc(text)}</p>
      ${sub ? `<p class="muted small" style="margin:0 0 18px">${esc(sub)}</p>` : '<div style="height:12px"></div>'}
      <div class="btn-row"><button class="btn ghost" data-no>Отмена</button><button class="btn ${danger ? 'danger' : 'primary'}" data-yes>${esc(ok)}</button></div>`,
    s => {
      $('[data-no]', s.el).onclick = () => { done = true; resolve(false); s.close(); };
      $('[data-yes]', s.el).onclick = () => { done = true; resolve(true); s.close(); };
    });
    const obs = new MutationObserver(() => { if (!document.body.contains(s.el)) { obs.disconnect(); if (!done) resolve(false); } });
    obs.observe(document.body, { childList: true });
  });
}

async function busy(btn, fn) {
  if (btn?.disabled) return;
  const old = btn?.innerHTML;
  if (btn) { btn.disabled = true; btn.innerHTML = 'Подождите…'; }
  try { return await fn(); } catch (e) { toast(e.message, 'err'); } finally { if (btn && document.body.contains(btn)) { btn.disabled = false; btn.innerHTML = old; } }
}

const formData = form => Object.fromEntries(new FormData(form).entries());
const emptyState = (ic, text, extra = '') => `<div class="empty">${icon(ic)}<div>${esc(text)}</div>${extra}</div>`;
const skeleton = (n = 4) => Array.from({ length: n }, () => '<div class="skel"></div>').join('');
const kpi = (label, value, hint = '', cls = '', href = '') =>
  `<${href ? `a href="${href}"` : 'div'} class="kpi"><div class="lbl">${label}</div><div class="val num ${cls}">${value}</div>${hint ? `<div class="hint">${hint}</div>` : ''}</${href ? 'a' : 'div'}>`;

function statusBadge(s) {
  if (s.debt <= 0) return '<span class="badge ok">Оплачено</span>';
  if (s.paid > 0) return '<span class="badge warn">Частично</span>';
  return '<span class="badge danger">Не оплачено</span>';
}

function saleRow(s, { showStore = true } = {}) {
  return `<li class="row" data-href="#/sale/${s.id}">
    <div class="avatar ${s.debt <= 0 ? 'ok' : 'warn'}">${showStore ? initials(s.store_name) : icon('receipt', 'sm')}</div>
    <div class="main">
      <div class="title">${showStore ? esc(s.store_name) : `Продажа №${s.id}`}</div>
      <div class="meta">${showStore ? `№${s.id} · ` : ''}${fmtDay(s.sale_date)}${s.items_text ? ' · ' + esc(s.items_text) : ''}</div>
    </div>
    <div class="end"><div class="num bold">${money(s.total)}</div>
      ${s.debt > 0 ? `<div class="xs danger num">долг ${money(s.debt)}</div>` : '<div class="xs ok">оплачено</div>'}</div>
  </li>`;
}

function bars(data, { valueKey = 'sales', labelKey = 'day', today = localISO() } = {}) {
  const max = Math.max(...data.map(d => Number(d[valueKey]) || 0), 1);
  return `<div class="chart">${data.map(d => {
    const v = Number(d[valueKey]) || 0;
    const h = v ? Math.max(4, Math.round((v / max) * 100)) : 3;
    const dt = toDate(d[labelKey]);
    return `<div class="col ${d[labelKey] === today ? 'today' : ''}" title="${fmtDate(d[labelKey])}: ${num(v)}">
      <div class="bar ${v ? '' : 'zero'}" style="height:${h}%"></div><div class="d">${dt.getDate()}</div></div>`;
  }).join('')}</div>`;
}

// ================= periods =================
const PERIODS = [['today', 'Сегодня'], ['week', '7 дней'], ['month', 'Этот месяц'], ['prev', 'Прошлый месяц'], ['year', 'Год'], ['all', 'Всё время']];
function periodRange(key) {
  const t = new Date();
  switch (key) {
    case 'today': return { from: localISO(t), to: localISO(t) };
    case 'week': return { from: localISO(new Date(t.getFullYear(), t.getMonth(), t.getDate() - 6)), to: localISO(t) };
    case 'month': return { from: localISO(new Date(t.getFullYear(), t.getMonth(), 1)), to: localISO(t) };
    case 'prev': return { from: localISO(new Date(t.getFullYear(), t.getMonth() - 1, 1)), to: localISO(new Date(t.getFullYear(), t.getMonth(), 0)) };
    case 'year': return { from: localISO(new Date(t.getFullYear(), 0, 1)), to: localISO(t) };
    default: return { from: '', to: '' };
  }
}
const periodChips = (cur, list = PERIODS) => `<div class="chips" data-periods>${list.map(([k, l]) => `<button class="chip ${k === cur ? 'on' : ''}" data-p="${k}">${l}</button>`).join('')}</div>`;
const qs = o => Object.entries(o).filter(([, v]) => v !== '' && v !== null && v !== undefined).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');

// ================= shell / router =================
const root = $('#root');
let navSeq = 0;

function renderShell() {
  const links = [
    ['#/', 'home', 'Главная', ''],
    ['#/sales', 'receipt', 'Продажи', ''],
    ['#/debts', 'wallet', 'Долги', ''],
    ['#/stores', 'store', 'Магазины', 'desk'],
    ['#/products', 'cake', 'Товары', 'desk'],
    ['#/payments', 'cash', 'Оплаты', 'desk'],
    ['#/reports', 'chart', 'Отчёты', 'desk'],
    ['#/more', 'menu', 'Ещё', ''],
  ];
  const link = ([h, ic, l, c]) => `<a href="${h}" class="${c}" data-nav="${h}">${icon(ic)}<span>${l}</span></a>`;
  root.innerHTML = `
    <nav class="nav">
      <div class="brand"><img src="/icon.svg" alt=""><span>${esc(state.settings.company_name || 'Учёт продаж')}</span></div>
      ${link(links[0])}${link(links[1])}
      <div class="fab-wrap"><a href="#/sales/new" class="fab" aria-label="Новая продажа" data-nav="#/sales/new">${icon('plus')}</a></div>
      ${links.slice(2).map(link).join('')}
    </nav>
    <header class="topbar" id="topbar"></header>
    <main class="view" id="view"></main>`;
}

function setTop({ title, sub = '', back = false, actions = '' }) {
  $('#topbar').innerHTML = `
    ${back ? `<button class="icon-btn" data-back aria-label="Назад">${icon('left')}</button>` : ''}
    <h1>${esc(title)}${sub ? `<span class="sub">${sub}</span>` : ''}</h1>${actions}`;
  const b = $('[data-back]');
  if (b) b.onclick = () => (history.length > 1 ? history.back() : (location.hash = typeof back === 'string' ? back : '#/'));
  document.title = `${title} · Учёт продаж`;
}

const routes = [
  [/^\/$/, viewDashboard],
  [/^\/sales$/, viewSales],
  [/^\/sales\/new$/, viewNewSale],
  [/^\/sale\/(\d+)$/, viewSale],
  [/^\/sale\/(\d+)\/print$/, viewInvoice],
  [/^\/debts$/, viewDebts],
  [/^\/stores$/, viewStores],
  [/^\/store\/(\d+)$/, viewStore],
  [/^\/products$/, viewProducts],
  [/^\/payments$/, viewPayments],
  [/^\/reports$/, viewReports],
  [/^\/more$/, viewMore],
  [/^\/users$/, viewUsers],
  [/^\/audit$/, viewAudit],
  [/^\/settings$/, viewSettings],
];

async function route() {
  if (!state.me) return;
  $$('.backdrop').forEach(b => b.remove());
  const [path, query = ''] = (location.hash.slice(1) || '/').split('?');
  const params = Object.fromEntries(new URLSearchParams(query));
  const my = ++navSeq;
  const view = $('#view');
  const ctx = {
    params,
    alive: () => my === navSeq,
    paint: html => { if (my !== navSeq) return false; view.innerHTML = html; return true; },
  };
  $$('.nav [data-nav]').forEach(a => {
    const h = a.dataset.nav.slice(1);
    const on = h === '/' ? path === '/' : path === h || (path.startsWith(h + '/') && h !== '/sales') || (h === '/sales' && (path === '/sales' || path.startsWith('/sale/')));
    a.classList.toggle('active', on && !(h === '/sales' && path === '/sales/new'));
  });
  view.innerHTML = skeleton();
  window.scrollTo(0, 0);
  for (const [re, fn] of routes) {
    const m = path.match(re);
    if (m) {
      try { await fn(ctx, ...m.slice(1)); } catch (e) {
        if (ctx.alive() && state.me) ctx.paint(`<div class="card">${emptyState('shield', e.message)}<button class="btn block" onclick="location.reload()">Обновить</button></div>`);
      }
      return;
    }
  }
  ctx.paint(emptyState('search', 'Страница не найдена'));
}

document.addEventListener('click', e => {
  const el = e.target.closest('[data-href]');
  if (el && !e.target.closest('a,button,input,select,textarea')) location.hash = el.dataset.href;
});
window.addEventListener('hashchange', route);
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); state.installPrompt = e; });

// ================= login =================
function renderLogin() {
  root.innerHTML = `
    <div class="login"><form class="login-box" id="loginForm" autocomplete="on">
      <img class="logo" src="/icon.svg" alt="">
      <h1>Учёт продаж</h1>
      <p>Продажи, оплаты и долги магазинов — в одном месте</p>
      <label class="field"><span>Логин</span><input class="input" name="login" autocomplete="username" autocapitalize="none" required></label>
      <label class="field"><span>Пароль</span><input class="input" name="password" type="password" autocomplete="current-password" required></label>
      <button class="btn primary block" type="submit">Войти</button>
    </form></div>`;
  const f = $('#loginForm');
  f.onsubmit = e => {
    e.preventDefault();
    busy($('button', f), async () => {
      await api('/login', { method: 'POST', body: formData(f) });
      await boot();
    });
  };
}

async function boot() {
  try {
    const me = await api('/me');
    state.me = me.user;
    state.settings = me.settings;
  } catch { return; }
  renderShell();
  route();
}

// ================= Dashboard =================
async function viewDashboard(ctx) {
  const h = new Date().getHours();
  const hello = h < 5 ? 'Доброй ночи' : h < 12 ? 'Доброе утро' : h < 18 ? 'Добрый день' : 'Добрый вечер';
  setTop({ title: `${hello}${state.me.name ? ', ' + state.me.name.split(' ')[0] : ''}`, sub: new Date().toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' }) });
  const d = await api('/dashboard?today=' + localISO());
  const k = d.kpi;
  ctx.paint(`
    <div class="hero">
      <div class="lbl">Текущая задолженность магазинов</div>
      <div class="big num">${money(k.debt)}</div>
      <div class="split">
        <div><span class="lbl">Продано всего</span><b class="num">${money(k.total_sales)}</b></div>
        <div><span class="lbl">Получено оплат</span><b class="num">${money(k.total_paid)}</b></div>
      </div>
    </div>
    <div class="kpis">
      ${kpi('Продажи сегодня', money(k.today_sales), `${k.today_count} ${plural(k.today_count, 'продажа', 'продажи', 'продаж')} · оплат ${money(k.today_paid)}`, '', '#/sales')}
      ${kpi('За этот месяц', money(k.month_sales), `${k.month_count} ${plural(k.month_count, 'продажа', 'продажи', 'продаж')} · оплат ${money(k.month_paid)}`, '', '#/reports')}
      ${kpi('Магазины', k.stores, 'в базе', '', '#/stores')}
      ${kpi('Товары', k.products, 'в ассортименте', '', '#/products')}
    </div>
    <div class="grid-2-lg">
      <div class="card"><div class="card-title">Продажи за 14 дней <a href="#/reports">Отчёты</a></div>${bars(d.chart)}</div>
      <div class="card flush">
        <div class="card-title" style="padding:16px 16px 4px">Крупные должники <a href="#/debts">Все</a></div>
        ${d.debtors.length ? `<ul class="list">${d.debtors.map(s => `
          <li class="row" data-href="#/store/${s.id}"><div class="avatar warn">${initials(s.name)}</div>
            <div class="main"><div class="title">${esc(s.name)}</div><div class="meta">${s.unpaid} ${plural(s.unpaid, 'неоплаченная продажа', 'неоплаченные продажи', 'неоплаченных продаж')}</div></div>
            <div class="end num bold danger">${money(s.debt)}</div></li>`).join('')}</ul>`
          : emptyState('check', 'Долгов нет — все магазины рассчитались')}
      </div>
    </div>
    <div class="card flush">
      <div class="card-title" style="padding:16px 16px 4px">Последние продажи <a href="#/sales">Все</a></div>
      ${d.recent.length ? `<ul class="list">${d.recent.map(s => saleRow(s)).join('')}</ul>`
        : emptyState('receipt', 'Продаж пока нет', '<a class="btn primary" style="margin-top:14px" href="#/sales/new">Оформить первую продажу</a>')}
    </div>`);
}

// ================= Sales list =================
const salesFilter = { p: 'month', status: '', q: '' };
async function viewSales(ctx) {
  setTop({ title: 'Продажи', actions: `<a class="icon-btn" href="#/sales/new" aria-label="Новая продажа">${icon('plus')}</a>` });
  ctx.paint(`
    <div class="search">${icon('search', 'sm')}<input class="input" id="q" placeholder="Магазин или № продажи" value="${esc(salesFilter.q)}"></div>
    ${periodChips(salesFilter.p)}
    <div class="seg" id="st">
      <button data-s="" class="${!salesFilter.status ? 'on' : ''}">Все</button>
      <button data-s="debt" class="${salesFilter.status === 'debt' ? 'on' : ''}">С долгом</button>
      <button data-s="paid" class="${salesFilter.status === 'paid' ? 'on' : ''}">Оплачено</button>
    </div>
    <div id="sum"></div>
    <div class="card flush"><ul class="list" id="list">${skeleton(3)}</ul></div>
    <div id="more"></div>`);
  let offset = 0;
  const load = async (append = false) => {
    const { from, to } = periodRange(salesFilter.p);
    if (!append) offset = 0;
    const d = await api('/sales?' + qs({ from, to, status: salesFilter.status, q: salesFilter.q, limit: 50, offset }));
    if (!ctx.alive()) return;
    const s = d.summary;
    $('#sum').innerHTML = `<div class="kpis" style="grid-template-columns:repeat(3,1fr)">
      ${kpi('Продаж', s.count)}${kpi('На сумму', money(s.total))}${kpi('Долг', money(s.debt), '', s.debt > 0 ? 'danger' : '')}</div>`;
    const html = d.rows.map(r => saleRow(r)).join('');
    if (append) $('#list').insertAdjacentHTML('beforeend', html);
    else $('#list').innerHTML = html || `<li>${emptyState('receipt', 'Продаж не найдено')}</li>`;
    offset += d.rows.length;
    $('#more').innerHTML = offset < s.count ? '<button class="btn ghost block" id="moreBtn">Показать ещё</button>' : '';
    const mb = $('#moreBtn');
    if (mb) mb.onclick = () => busy(mb, () => load(true));
  };
  $('[data-periods]').onclick = e => {
    const b = e.target.closest('[data-p]'); if (!b) return;
    salesFilter.p = b.dataset.p; $$('[data-p]').forEach(x => x.classList.toggle('on', x === b)); load();
  };
  $('#st').onclick = e => {
    const b = e.target.closest('[data-s]'); if (!b) return;
    salesFilter.status = b.dataset.s; $$('#st button').forEach(x => x.classList.toggle('on', x === b)); load();
  };
  $('#q').oninput = debounce(e => { salesFilter.q = e.target.value.trim(); load(); });
  await load();
}

// ================= New sale =================
let draft = null;
const newDraft = () => ({ store: null, qty: new Map(), date: localISO(), note: '', search: '' });

async function viewNewSale(ctx) {
  if (!draft) draft = newDraft();
  setTop({ title: 'Новая продажа', back: '#/sales', actions: `<button class="icon-btn" id="clr" aria-label="Очистить" title="Очистить">${icon('trash')}</button>` });
  if (ctx.params.store) {
    const st = await api('/stores/' + ctx.params.store).catch(() => null);
    if (st) draft.store = st.store;
  }
  const products = await api('/products');
  if (!ctx.alive()) return;
  const byId = new Map(products.map(p => [p.id, p]));
  for (const id of draft.qty.keys()) if (!byId.has(id)) draft.qty.delete(id);

  ctx.paint(`
    <div class="pick-store" id="pick"></div>
    <div class="grid-2-lg" style="margin-bottom:6px">
      <label class="field"><span>Дата продажи</span><input class="input" type="date" id="date" value="${draft.date}" max="${localISO()}"></label>
      <label class="field"><span>Поиск товара</span><input class="input" id="ps" placeholder="Название…" value="${esc(draft.search)}"></label>
    </div>
    ${products.length ? '<div class="products-grid" id="grid"></div>'
      : `<div class="card">${emptyState('cake', 'Нет товаров', isAdmin() ? '<a class="btn primary" style="margin-top:14px" href="#/products">Добавить товары</a>' : '<div class="small">Попросите администратора добавить товары</div>')}</div>`}
    <label class="field" style="margin-top:14px"><span>Комментарий (необязательно)</span><textarea class="input" id="note" rows="2" placeholder="Например: доставка к 9:00">${esc(draft.note)}</textarea></label>
    <div style="height:84px"></div>
    <div class="checkout off" id="co"><div class="t"><small id="coCount"></small><b class="num" id="coTotal"></b></div><button class="btn primary" id="coBtn">Оформить ${icon('right', 'sm')}</button></div>`);

  const paintStore = () => {
    const s = draft.store;
    $('#pick').className = 'pick-store' + (s ? '' : ' empty-pick');
    $('#pick').innerHTML = s
      ? `<div class="avatar">${initials(s.name)}</div><div class="main" style="flex:1;min-width:0"><div class="bold">${esc(s.name)}</div>
         <div class="small muted">${esc([s.contact, s.phone].filter(Boolean).join(' · ') || 'Магазин выбран')}${s.debt > 0 ? ` · <span class="danger">долг ${money(s.debt)}</span>` : ''}</div></div><span class="small" style="color:var(--primary);font-weight:650">Сменить</span>`
      : `<div class="avatar">${icon('store', 'sm')}</div><div style="flex:1"><div class="bold">Выберите магазин</div><div class="small muted">Из списка или добавьте новый</div></div>${icon('right', 'sm')}`;
  };
  const card = p => {
    const q = draft.qty.get(p.id) || 0;
    return `<div class="p-card ${q ? 'on' : ''}" data-id="${p.id}">
      <div class="info" data-add><div class="name">${esc(p.name)}</div>
        <div class="price num">${money(p.price)} / ${esc(p.unit)}</div>
        <div class="sum num">${q ? money(r2(q * p.price)) : '&nbsp;'}</div></div>
      <div class="stepper"><button data-dec aria-label="Меньше">−</button>
        <input type="number" inputmode="numeric" min="0" value="${q || ''}" placeholder="0" aria-label="Количество">
        <button data-inc aria-label="Больше">+</button></div></div>`;
  };
  const paintGrid = () => {
    const g = $('#grid'); if (!g) return;
    const s = draft.search.toLowerCase();
    const list = products.filter(p => !s || p.name.toLowerCase().includes(s));
    g.innerHTML = list.map(card).join('') || `<div class="card">${emptyState('search', 'Ничего не найдено')}</div>`;
  };
  const totals = () => {
    let total = 0, units = 0, lines = 0;
    for (const [id, q] of draft.qty) { const p = byId.get(id); if (p && q > 0) { total += q * p.price; units += q; lines++; } }
    return { total: r2(total), units, lines };
  };
  const paintTotals = () => {
    const t = totals();
    $('#co').classList.toggle('off', !t.lines);
    $('#coCount').textContent = `${t.lines} ${plural(t.lines, 'позиция', 'позиции', 'позиций')} · ${t.units} шт`;
    $('#coTotal').innerHTML = money(t.total);
  };
  const setQty = (id, q, cardEl) => {
    q = Math.max(0, Math.min(99999, Math.floor(Number(q) || 0)));
    if (q) draft.qty.set(id, q); else draft.qty.delete(id);
    if (cardEl) {
      const p = byId.get(id);
      cardEl.classList.toggle('on', q > 0);
      $('.sum', cardEl).innerHTML = q ? money(r2(q * p.price)) : '&nbsp;';
      const inp = $('input', cardEl); if (document.activeElement !== inp) inp.value = q || '';
    }
    paintTotals();
  };

  paintStore(); paintGrid(); paintTotals();
  $('#pick').onclick = () => storePicker(s => { draft.store = s; paintStore(); });
  $('#date').onchange = e => { draft.date = e.target.value || localISO(); };
  $('#note').oninput = e => { draft.note = e.target.value; };
  $('#ps').oninput = e => { draft.search = e.target.value; paintGrid(); };
  $('#clr').onclick = async () => {
    if (!draft.qty.size && !draft.store) return;
    if (await confirmBox('Очистить форму продажи?', { ok: 'Очистить', danger: true })) { draft = null; route(); }
  };
  const grid = $('#grid');
  if (grid) {
    grid.addEventListener('click', e => {
      const c = e.target.closest('.p-card'); if (!c) return;
      const id = Number(c.dataset.id), cur = draft.qty.get(id) || 0;
      if (e.target.closest('[data-inc]') || e.target.closest('[data-add]')) setQty(id, cur + 1, c);
      else if (e.target.closest('[data-dec]')) setQty(id, cur - 1, c);
    });
    grid.addEventListener('input', e => {
      const c = e.target.closest('.p-card'); if (c && e.target.matches('input')) setQty(Number(c.dataset.id), e.target.value, c);
    });
    grid.addEventListener('focusout', e => { if (e.target.matches('input')) e.target.value = draft.qty.get(Number(e.target.closest('.p-card').dataset.id)) || ''; });
  }
  $('#coBtn').onclick = () => {
    if (!draft.store) { toast('Сначала выберите магазин', 'err'); storePicker(s => { draft.store = s; paintStore(); }); return; }
    checkoutSheet(byId, totals());
  };
}

function checkoutSheet(byId, t) {
  const lines = [...draft.qty].filter(([id]) => byId.has(id)).map(([id, q]) => ({ p: byId.get(id), q }));
  sheet('Оформление продажи', `
    <div class="small muted" style="margin-bottom:10px">${esc(draft.store.name)} · ${fmtDate(draft.date)}</div>
    <div class="card" style="background:var(--surface-2);box-shadow:none;padding:12px 14px">
      <div class="totals">
        ${lines.map(l => `<div class="small"><span>${esc(l.p.name)} <span class="muted">× ${l.q}</span></span><span class="num">${money(r2(l.q * l.p.price))}</span></div>`).join('')}
        <div class="grand"><span>Итого</span><span class="num">${money(t.total)}</span></div>
      </div>
    </div>
    <div class="field"><span>Оплата</span></div>
    <div class="seg" id="pm">
      <button data-m="full" class="on">Полностью</button><button data-m="partial">Частично</button><button data-m="none">В долг</button>
    </div>
    <div id="partial" class="hidden">
      <label class="field"><span>Сумма оплаты</span><input class="input big num" id="amt" inputmode="decimal" placeholder="0"></label>
      <div class="small muted" id="rest" style="margin:-6px 2px 14px"></div>
    </div>
    <div id="methodBox"><div class="field"><span>Способ оплаты</span></div>
      <div class="chips" id="meth">${Object.entries(METHODS).map(([k, v], i) => `<button class="chip ${i ? '' : 'on'}" data-v="${k}">${v}</button>`).join('')}</div></div>
    <div id="debtNote" class="hidden small" style="background:var(--warn-soft);color:var(--warn);padding:10px 12px;border-radius:12px;margin-bottom:14px">
      Вся сумма ${money(t.total)} будет записана в долг магазина.</div>
    <button class="btn primary block" id="save">${icon('check', 'sm')} Сохранить продажу</button>`,
  s => {
    let mode = 'full', method = 'cash';
    const upd = () => {
      $('#partial', s.el).classList.toggle('hidden', mode !== 'partial');
      $('#methodBox', s.el).classList.toggle('hidden', mode === 'none');
      $('#debtNote', s.el).classList.toggle('hidden', mode !== 'none');
      const a = parseMoney($('#amt', s.el).value);
      $('#rest', s.el).innerHTML = mode === 'partial' && a > 0 ? (a > t.total ? '<span class="danger">Больше суммы продажи</span>' : `Останется долг: <b class="num">${money(r2(t.total - a))}</b>`) : '';
    };
    $('#pm', s.el).onclick = e => { const b = e.target.closest('[data-m]'); if (!b) return; mode = b.dataset.m; $$('#pm button', s.el).forEach(x => x.classList.toggle('on', x === b)); upd(); if (mode === 'partial') $('#amt', s.el).focus(); };
    $('#meth', s.el).onclick = e => { const b = e.target.closest('[data-v]'); if (!b) return; method = b.dataset.v; $$('#meth .chip', s.el).forEach(x => x.classList.toggle('on', x === b)); };
    $('#amt', s.el).oninput = upd;
    $('#save', s.el).onclick = e => busy(e.currentTarget, async () => {
      const body = {
        store_id: draft.store.id, sale_date: draft.date, note: draft.note, payment: mode, method,
        items: lines.map(l => ({ product_id: l.p.id, qty: l.q })),
      };
      if (mode === 'partial') {
        const a = parseMoney($('#amt', s.el).value);
        if (!(a > 0)) throw new Error('Введите сумму оплаты');
        if (a > t.total) throw new Error('Оплата больше суммы продажи');
        if (a === t.total) body.payment = 'full'; else body.paid_amount = a;
      }
      const sale = await api('/sales', { method: 'POST', body });
      draft = null;
      s.close();
      toast(`Продажа №${sale.id} сохранена`);
      location.hash = `#/sale/${sale.id}`;
    });
  });
}

function storePicker(onPick) {
  sheet('Магазин', `
    <div class="search">${icon('search', 'sm')}<input class="input" id="sq" placeholder="Название, телефон, контакт"></div>
    <button class="btn ghost block" id="addNew" style="margin-bottom:12px">${icon('plus', 'sm')} Новый магазин</button>
    <ul class="list" id="sl">${skeleton(3)}</ul>`,
  s => {
    const load = async q => {
      const rows = await api('/stores?' + qs({ q }));
      $('#sl', s.el).innerHTML = rows.map(r => `
        <li class="row" data-id="${r.id}" style="padding-left:4px;padding-right:4px"><div class="avatar">${initials(r.name)}</div>
          <div class="main"><div class="title">${esc(r.name)}</div><div class="meta">${esc([r.contact, r.phone].filter(Boolean).join(' · ') || r.address || '—')}</div></div>
          ${r.debt > 0 ? `<div class="end xs danger num">долг<br>${money(r.debt)}</div>` : ''}</li>`).join('')
        || `<li>${emptyState('store', q ? 'Не найдено' : 'Магазинов пока нет')}</li>`;
      s.rows = rows;
    };
    $('#sq', s.el).oninput = debounce(e => load(e.target.value.trim()));
    $('#sl', s.el).onclick = e => {
      const li = e.target.closest('[data-id]'); if (!li) return;
      onPick(s.rows.find(r => r.id === Number(li.dataset.id))); s.close();
    };
    $('#addNew', s.el).onclick = () => { s.close(); storeForm(null, st => onPick({ ...st, debt: 0 }), $('#sq', s.el).value.trim()); };
    load('');
  });
}

// ================= Sale detail =================
async function viewSale(ctx, id) {
  setTop({ title: `Продажа №${id}`, back: '#/sales', actions: `<a class="icon-btn" href="#/sale/${id}/print" aria-label="Накладная" title="Накладная">${icon('printer')}</a>` });
  const s = await api('/sales/' + id);
  ctx.paint(`
    <div class="card">
      <div class="store-head" style="margin-bottom:10px;cursor:pointer" data-href="#/store/${s.store_id}">
        <div class="avatar">${initials(s.store_name)}</div>
        <div style="flex:1;min-width:0"><h2>${esc(s.store_name)}</h2>
          <div class="small muted">${fmtDate(s.sale_date)}${s.created_by_name ? ' · оформил(а) ' + esc(s.created_by_name) : ''}</div></div>
        ${statusBadge(s)}
      </div>
      ${s.store_phone ? `<a class="btn ghost sm" href="tel:${esc(s.store_phone.replace(/[^\d+]/g, ''))}">${icon('phone', 'sm')} ${esc(s.store_phone)}</a>` : ''}
      ${s.note ? `<div class="small" style="margin-top:12px;background:var(--surface-2);padding:10px 12px;border-radius:12px">${esc(s.note)}</div>` : ''}
    </div>
    <div class="card flush"><div class="scroll-x"><table class="tbl">
      <thead><tr><th>Товар</th><th class="r">Кол-во</th><th class="r">Цена</th><th class="r">Сумма</th></tr></thead>
      <tbody>${s.items.map(i => `<tr><td>${esc(i.product_name)}</td><td class="r num">${num(i.qty)} ${esc(i.unit)}</td><td class="r num">${num(i.price)}</td><td class="r num">${num(i.amount)}</td></tr>`).join('')}</tbody>
      <tfoot><tr><td colspan="3">Итого</td><td class="r num">${money(s.total)}</td></tr></tfoot>
    </table></div></div>
    <div class="card"><div class="totals">
      <div><span class="muted">Сумма продажи</span><span class="num bold">${money(s.total)}</span></div>
      <div><span class="muted">Оплачено</span><span class="num ok bold">${money(s.paid)}</span></div>
      <div class="grand"><span>Остаток долга</span><span class="num ${s.debt > 0 ? 'danger' : 'ok'}">${money(s.debt)}</span></div>
    </div></div>
    <div class="btn-row" style="margin-bottom:14px">
      ${s.debt > 0 ? `<button class="btn primary" id="pay">${icon('cash', 'sm')} Принять оплату</button>` : ''}
      <a class="btn ghost" href="#/sale/${s.id}/print">${icon('printer', 'sm')} Накладная</a>
    </div>
    <div class="section-title">История оплат</div>
    <div class="card flush"><ul class="list">${s.payments.length ? s.payments.map(p => `
      <li class="row" style="cursor:default"><div class="avatar ok">${icon('cash', 'sm')}</div>
        <div class="main"><div class="title num">${money(p.amount)}</div><div class="meta">${fmtDate(p.pay_date)} · ${METHODS[p.method] || esc(p.method)}${p.created_by_name ? ' · ' + esc(p.created_by_name) : ''}${p.note ? ' · ' + esc(p.note) : ''}</div></div>
        ${isAdmin() ? `<button class="icon-btn" data-delpay="${p.id}" aria-label="Удалить оплату">${icon('trash', 'sm')}</button>` : ''}</li>`).join('')
      : `<li>${emptyState('cash', 'Оплат по этой продаже ещё не было')}</li>`}</ul></div>
    ${isAdmin() ? `<button class="btn danger block" id="del" style="margin-top:8px">${icon('trash', 'sm')} Удалить продажу</button>` : ''}`);

  const pay = $('#pay');
  if (pay) pay.onclick = () => paySheet({
    title: `Оплата по продаже №${s.id}`, sub: esc(s.store_name), max: s.debt, fullLabel: 'Весь остаток',
    submit: body => api('/payments', { method: 'POST', body: { ...body, sale_id: s.id } }),
  });
  $$('[data-delpay]').forEach(b => b.onclick = async () => {
    if (!await confirmBox('Удалить эту оплату?', { ok: 'Удалить', danger: true, sub: 'Долг по продаже увеличится на сумму оплаты.' })) return;
    busy(b, async () => { await api('/payments/' + b.dataset.delpay, { method: 'DELETE' }); toast('Оплата удалена'); route(); });
  });
  const del = $('#del');
  if (del) del.onclick = async () => {
    if (!await confirmBox(`Удалить продажу №${s.id}?`, { ok: 'Удалить', danger: true, sub: 'Будут удалены все позиции и оплаты этой продажи. Действие записывается в журнал.' })) return;
    busy(del, async () => { await api('/sales/' + s.id, { method: 'DELETE' }); toast('Продажа удалена'); location.hash = '#/sales'; });
  };
}

function paySheet({ title, sub = '', max, fullLabel = 'Всю сумму', submit }) {
  sheet(title, `
    ${sub ? `<div class="small muted" style="margin:-8px 0 12px">${sub}</div>` : ''}
    <div class="card" style="background:var(--warn-soft);box-shadow:none;padding:12px 14px;display:flex;justify-content:space-between;align-items:center">
      <span class="warn bold">Долг</span><b class="num warn" style="font-size:18px">${money(max)}</b></div>
    <label class="field"><span>Сумма оплаты</span><input class="input big num" id="amt" inputmode="decimal" placeholder="0"></label>
    <div class="chips"><button class="chip" data-full>${fullLabel} · ${money(max)}</button>${max >= 2 ? `<button class="chip" data-half>Половину</button>` : ''}</div>
    <div class="small muted" id="rest" style="margin:-4px 2px 14px"></div>
    <div class="grid-2-lg">
      <label class="field"><span>Дата оплаты</span><input class="input" type="date" id="pd" value="${localISO()}" max="${localISO()}"></label>
      <label class="field"><span>Комментарий</span><input class="input" id="pn" placeholder="Необязательно"></label>
    </div>
    <div class="chips" id="meth">${Object.entries(METHODS).map(([k, v], i) => `<button class="chip ${i ? '' : 'on'}" data-v="${k}">${v}</button>`).join('')}</div>
    <button class="btn primary block" id="ok">${icon('check', 'sm')} Принять оплату</button>`,
  s => {
    let method = 'cash';
    const amt = $('#amt', s.el);
    const upd = () => {
      const a = parseMoney(amt.value);
      $('#rest', s.el).innerHTML = a > 0 ? (a > max ? '<span class="danger">Сумма больше долга</span>' : a === max ? '<span class="ok">Долг будет полностью закрыт</span>' : `Останется долг: <b class="num">${money(r2(max - a))}</b>`) : '';
    };
    amt.oninput = upd;
    $('[data-full]', s.el).onclick = () => { amt.value = String(max); upd(); };
    const half = $('[data-half]', s.el); if (half) half.onclick = () => { amt.value = String(r2(max / 2)); upd(); };
    $('#meth', s.el).onclick = e => { const b = e.target.closest('[data-v]'); if (!b) return; method = b.dataset.v; $$('#meth .chip', s.el).forEach(x => x.classList.toggle('on', x === b)); };
    $('#ok', s.el).onclick = e => busy(e.currentTarget, async () => {
      const a = parseMoney(amt.value);
      if (!(a > 0)) throw new Error('Введите сумму');
      if (a > max) throw new Error('Сумма больше долга');
      await submit({ amount: a, pay_date: $('#pd', s.el).value, method, note: $('#pn', s.el).value });
      s.close();
      toast(a === max ? 'Долг закрыт' : 'Оплата принята');
      route();
    });
  });
}

// ================= Invoice =================
async function viewInvoice(ctx, id) {
  setTop({ title: `Накладная №${id}`, back: `#/sale/${id}`, actions: `<button class="icon-btn" onclick="print()" aria-label="Печать">${icon('printer')}</button>` });
  const s = await api('/sales/' + id);
  const st = state.settings;
  ctx.paint(`
    <div class="no-print btn-row" style="margin-bottom:14px"><button class="btn primary" onclick="print()">${icon('printer', 'sm')} Печать / сохранить PDF</button></div>
    <div class="invoice">
      <div class="head">
        <div><h2>Накладная № ${s.id}</h2><div>от ${fmtDate(s.sale_date)}</div></div>
        <div style="text-align:right"><b>${esc(st.company_name)}</b>${st.company_phone ? `<div>${esc(st.company_phone)}</div>` : ''}${st.company_address ? `<div>${esc(st.company_address)}</div>` : ''}</div>
      </div>
      <div class="parties">
        <div><small>Поставщик</small><b>${esc(st.company_name)}</b>${st.company_phone ? `<div>${esc(st.company_phone)}</div>` : ''}</div>
        <div><small>Получатель</small><b>${esc(s.store_name)}</b>
          ${s.store_contact ? `<div>${esc(s.store_contact)}</div>` : ''}${s.store_phone ? `<div>${esc(s.store_phone)}</div>` : ''}${s.store_address ? `<div>${esc(s.store_address)}</div>` : ''}</div>
      </div>
      <table><thead><tr><th style="width:36px">№</th><th>Наименование</th><th>Ед.</th><th class="r">Кол-во</th><th class="r">Цена</th><th class="r">Сумма</th></tr></thead>
        <tbody>${s.items.map((i, n) => `<tr><td>${n + 1}</td><td>${esc(i.product_name)}</td><td>${esc(i.unit)}</td><td class="r">${num(i.qty)}</td><td class="r">${num(i.price)}</td><td class="r">${num(i.amount)}</td></tr>`).join('')}</tbody></table>
      <div class="sum">
        <div><span>Итого:</span><b>${money(s.total)}</b></div>
        <div><span>Оплачено:</span><span>${money(s.paid)}</span></div>
        <div class="g"><span>К оплате:</span><span>${money(s.debt)}</span></div>
      </div>
      <div style="margin-top:10px;font-size:13px">Всего наименований ${s.items.length}, единиц ${num(s.items.reduce((a, i) => a + i.qty, 0))}, на сумму ${money(s.total)}.</div>
      ${s.note ? `<div style="margin-top:8px;font-size:13px">Примечание: ${esc(s.note)}</div>` : ''}
      <div class="sign"><div>Отпустил (подпись, ФИО)</div><div>Получил (подпись, ФИО)</div></div>
    </div>`);
}

// ================= Debts =================
async function viewDebts(ctx) {
  setTop({ title: 'Задолженности', actions: `<a class="icon-btn" href="/api/export/debts" download aria-label="Скачать Excel" title="Скачать в Excel">${icon('download')}</a>` });
  const rows = await api('/stores?debt=1');
  const total = r2(rows.reduce((a, r) => a + r.debt, 0));
  ctx.paint(`
    <div class="hero">
      <div class="lbl">Общий долг магазинов</div>
      <div class="big num">${money(total)}</div>
      <div class="split">
        <div><span class="lbl">Должников</span><b>${rows.length}</b></div>
        <div><span class="lbl">Неоплаченных продаж</span><b>${rows.reduce((a, r) => a + r.unpaid_count, 0)}</b></div>
      </div>
    </div>
    <div class="search">${icon('search', 'sm')}<input class="input" id="q" placeholder="Поиск магазина"></div>
    <div class="card flush"><ul class="list" id="list"></ul></div>`);
  const paint = q => {
    const f = rows.filter(r => !q || r.name.toLowerCase().includes(q) || r.phone.includes(q) || r.contact.toLowerCase().includes(q));
    $('#list').innerHTML = f.map(r => `
      <li class="row" data-href="#/store/${r.id}"><div class="avatar warn">${initials(r.name)}</div>
        <div class="main"><div class="title">${esc(r.name)}</div>
          <div class="meta">${r.unpaid_count} ${plural(r.unpaid_count, 'продажа', 'продажи', 'продаж')}${r.last_sale ? ' · последняя ' + fmtDay(r.last_sale) : ''}${r.phone ? ' · ' + esc(r.phone) : ''}</div></div>
        <div class="end"><div class="num bold danger">${money(r.debt)}</div><div class="xs muted">из ${money(r.sold)}</div></div></li>`).join('')
      || `<li>${emptyState('check', rows.length ? 'Не найдено' : 'Задолженностей нет')}</li>`;
  };
  paint('');
  $('#q').oninput = e => paint(e.target.value.trim().toLowerCase());
}

// ================= Stores =================
async function viewStores(ctx) {
  setTop({ title: 'Магазины', actions: `<button class="icon-btn" id="add" aria-label="Добавить магазин">${icon('plus')}</button>` });
  ctx.paint(`
    <div class="search">${icon('search', 'sm')}<input class="input" id="q" placeholder="Название, телефон, адрес, контакт"></div>
    ${isAdmin() ? '<label class="check small muted"><input type="checkbox" id="arch"> Показать архивные</label>' : ''}
    <div class="card flush"><ul class="list" id="list">${skeleton(3)}</ul></div>`);
  const load = async () => {
    const rows = await api('/stores?' + qs({ q: $('#q').value.trim(), all: $('#arch')?.checked ? 1 : '' }));
    if (!ctx.alive()) return;
    $('#list').innerHTML = rows.map(r => `
      <li class="row" data-href="#/store/${r.id}"><div class="avatar ${r.debt > 0 ? 'warn' : ''}">${initials(r.name)}</div>
        <div class="main"><div class="title">${esc(r.name)} ${r.active ? '' : '<span class="badge muted">архив</span>'}</div>
          <div class="meta">${esc([r.contact, r.phone, r.address].filter(Boolean).join(' · ') || 'Нет контактов')}</div></div>
        <div class="end">${r.debt > 0 ? `<div class="num bold danger">${money(r.debt)}</div><div class="xs muted">долг</div>` : `<div class="xs ok">без долга</div>`}</div></li>`).join('')
      || `<li>${emptyState('store', 'Магазинов не найдено')}</li>`;
  };
  $('#q').oninput = debounce(load);
  if ($('#arch')) $('#arch').onchange = load;
  $('#add').onclick = () => storeForm(null, st => { location.hash = '#/store/' + st.id; });
  await load();
}

function storeForm(store, onSaved, presetName = '') {
  const s = store || {};
  sheet(store ? 'Редактировать магазин' : 'Новый магазин', `
    <form id="sf">
      <label class="field"><span>Название магазина *</span><input class="input" name="name" required maxlength="150" value="${esc(s.name || presetName)}"></label>
      <label class="field"><span>ФИО продавца / ответственного</span><input class="input" name="contact" maxlength="150" value="${esc(s.contact)}"></label>
      <label class="field"><span>Телефон</span><input class="input" name="phone" type="tel" inputmode="tel" maxlength="50" placeholder="+998 __ ___ __ __" value="${esc(s.phone)}"></label>
      <label class="field"><span>Адрес</span><input class="input" name="address" maxlength="300" value="${esc(s.address)}"></label>
      <label class="field"><span>Дополнительно</span><textarea class="input" name="notes" rows="2" maxlength="1000" placeholder="Ориентир, график приёмки, особенности…">${esc(s.notes)}</textarea></label>
      ${store ? `<label class="check"><input type="checkbox" name="active" ${s.active ? 'checked' : ''}> Активный (снимите, чтобы убрать в архив)</label>` : ''}
      <button class="btn primary block" type="submit">${icon('check', 'sm')} ${store ? 'Сохранить' : 'Добавить магазин'}</button>
    </form>`,
  sh => {
    const f = $('#sf', sh.el);
    f.onsubmit = e => {
      e.preventDefault();
      busy($('button[type=submit]', f), async () => {
        const body = formData(f);
        if (store) body.active = !!f.active.checked;
        const saved = store
          ? await api('/stores/' + store.id, { method: 'PUT', body })
          : await api('/stores', { method: 'POST', body });
        sh.close();
        toast(store ? 'Магазин сохранён' : 'Магазин добавлен');
        onSaved?.(saved);
      });
    };
  });
}

async function viewStore(ctx, id) {
  const d = await api('/stores/' + id);
  const s = d.store;
  setTop({ title: s.name, back: '#/stores', actions: isAdmin() ? `<button class="icon-btn" id="edit" aria-label="Редактировать">${icon('edit')}</button>` : '' });
  const tel = s.phone.replace(/[^\d+]/g, '');
  ctx.paint(`
    <div class="card">
      <div class="store-head"><div class="avatar ${s.debt > 0 ? 'warn' : ''}">${initials(s.name)}</div>
        <div style="min-width:0"><h2>${esc(s.name)} ${s.active ? '' : '<span class="badge muted">архив</span>'}</h2>
          ${s.contact ? `<div class="contact-line">${icon('user', 'sm')} ${esc(s.contact)}</div>` : ''}
          ${s.phone ? `<div class="contact-line">${icon('phone', 'sm')} <a href="tel:${esc(tel)}" style="color:var(--primary);font-weight:600">${esc(s.phone)}</a></div>` : ''}
          ${s.address ? `<div class="contact-line">${icon('pin', 'sm')} ${esc(s.address)}</div>` : ''}
        </div></div>
      ${s.notes ? `<div class="small" style="background:var(--surface-2);padding:10px 12px;border-radius:12px;margin-bottom:12px">${esc(s.notes)}</div>` : ''}
      <div class="stat3">
        <div><small>Продано</small><b class="num">${money(s.sold)}</b></div>
        <div><small>Оплачено</small><b class="num ok">${money(s.paid)}</b></div>
        <div><small>Долг</small><b class="num ${s.debt > 0 ? 'danger' : ''}">${money(s.debt)}</b></div>
      </div>
    </div>
    <div class="btn-row" style="margin-bottom:10px">
      ${s.debt > 0 ? `<button class="btn primary" id="pay">${icon('cash', 'sm')} Принять оплату</button>` : ''}
      <a class="btn ${s.debt > 0 ? 'ghost' : 'primary'}" href="#/sales/new?store=${s.id}">${icon('plus', 'sm')} Новая продажа</a>
    </div>
    ${s.debt > 0 ? `<button class="btn ok block" id="close" style="margin-bottom:14px">${icon('check', 'sm')} Закрыть весь долг · ${money(s.debt)}</button>` : ''}
    ${tel ? `<div class="btn-row" style="margin-bottom:14px"><a class="btn ghost" href="tel:${esc(tel)}">${icon('phone', 'sm')} Позвонить</a></div>` : ''}
    <div class="tabs" id="tabs"><button class="on" data-t="sales">Продажи · ${d.sales.length}</button><button data-t="pays">Оплаты · ${d.payments.length}</button></div>
    <div class="card flush"><ul class="list" id="tl"></ul></div>`);
  const tabs = {
    sales: () => d.sales.map(x => saleRow(x, { showStore: false })).join('') || `<li>${emptyState('receipt', 'Продаж ещё не было')}</li>`,
    pays: () => d.payments.map(p => `
      <li class="row" data-href="#/sale/${p.sale_id}"><div class="avatar ok">${icon('cash', 'sm')}</div>
        <div class="main"><div class="title num">${money(p.amount)}</div><div class="meta">${fmtDate(p.pay_date)} · ${METHODS[p.method] || esc(p.method)} · к продаже №${p.sale_id}</div></div>
        <span class="chev">${icon('right', 'sm')}</span></li>`).join('') || `<li>${emptyState('cash', 'Оплат ещё не было')}</li>`,
  };
  $('#tl').innerHTML = tabs.sales();
  $('#tabs').onclick = e => { const b = e.target.closest('[data-t]'); if (!b) return; $$('#tabs button').forEach(x => x.classList.toggle('on', x === b)); $('#tl').innerHTML = tabs[b.dataset.t](); };
  const payStore = body => api(`/stores/${s.id}/pay`, { method: 'POST', body });
  if ($('#pay')) $('#pay').onclick = () => paySheet({
    title: 'Оплата долга', sub: `${esc(s.name)} · сумма распределится по продажам, начиная с самой старой`, max: s.debt, fullLabel: 'Весь долг', submit: payStore,
  });
  if ($('#close')) $('#close').onclick = async () => {
    if (!await confirmBox(`Закрыть долг ${s.name}?`, { ok: 'Закрыть долг', sub: `Будет записана оплата ${num(s.debt)} ${state.settings.currency || ''} сегодняшней датой (наличные).` })) return;
    busy($('#close'), async () => { await payStore({ full: true, pay_date: localISO(), method: 'cash' }); toast('Долг полностью закрыт'); route(); });
  };
  if ($('#edit')) $('#edit').onclick = () => storeForm(s, () => route());
}

// ================= Products =================
async function viewProducts(ctx) {
  setTop({ title: 'Товары', actions: isAdmin() ? `<button class="icon-btn" id="add" aria-label="Добавить товар">${icon('plus')}</button>` : '' });
  ctx.paint(`
    <div class="search">${icon('search', 'sm')}<input class="input" id="q" placeholder="Поиск товара"></div>
    ${isAdmin() ? '<label class="check small muted"><input type="checkbox" id="arch"> Показать снятые с продажи</label>' : ''}
    <div class="card flush"><ul class="list" id="list">${skeleton(3)}</ul></div>
    <p class="small muted" style="margin:4px 4px 0">Изменение цены не влияет на уже оформленные продажи — в них сохраняется цена на момент продажи.</p>`);
  let rows = [];
  const load = async () => {
    rows = await api('/products?' + qs({ q: $('#q').value.trim(), all: $('#arch')?.checked ? 1 : '' }));
    if (!ctx.alive()) return;
    $('#list').innerHTML = rows.map(p => `
      <li class="row" data-id="${p.id}"><div class="avatar">${icon('cake', 'sm')}</div>
        <div class="main"><div class="title">${esc(p.name)} ${p.active ? '' : '<span class="badge muted">снят</span>'}</div>
          <div class="meta">продано ${num(p.sold_qty)} ${esc(p.unit)} · цена с ${fmtDate(p.updated_at)}</div></div>
        <div class="end"><div class="num bold">${money(p.price)}</div><div class="xs muted">за ${esc(p.unit)}</div></div></li>`).join('')
      || `<li>${emptyState('cake', 'Товаров нет', isAdmin() ? '<div class="small">Нажмите «+», чтобы добавить</div>' : '')}</li>`;
  };
  $('#q').oninput = debounce(load);
  if ($('#arch')) $('#arch').onchange = load;
  if ($('#add')) $('#add').onclick = () => productForm(null, load);
  $('#list').onclick = e => {
    const li = e.target.closest('[data-id]'); if (!li) return;
    productForm(rows.find(r => r.id === Number(li.dataset.id)), load);
  };
  await load();
}

function productForm(p, onSaved) {
  const edit = isAdmin();
  sheet(p ? (edit ? 'Товар' : esc(p.name)) : 'Новый товар', `
    ${edit ? `<form id="pf">
      <label class="field"><span>Название *</span><input class="input" name="name" required maxlength="120" value="${esc(p?.name)}"></label>
      <div class="grid-2-lg">
        <label class="field"><span>Цена за единицу *</span><input class="input big num" name="price" inputmode="decimal" required value="${p ? p.price : ''}" placeholder="0"></label>
        <label class="field"><span>Единица</span><input class="input" name="unit" maxlength="20" value="${esc(p?.unit || 'шт')}"></label>
      </div>
      ${p ? `<label class="check"><input type="checkbox" name="active" ${p.active ? 'checked' : ''}> В продаже</label>` : ''}
      <button class="btn primary block" type="submit">${icon('check', 'sm')} ${p ? 'Сохранить' : 'Добавить товар'}</button>
    </form>` : `<div class="kpis" style="grid-template-columns:1fr 1fr">${kpi('Цена', money(p.price))}${kpi('Продано', `${num(p.sold_qty)} ${esc(p.unit)}`)}</div>`}
    ${p ? '<div class="section-title">История цен</div><ul class="list" id="ph"><li class="skel"></li></ul>' : ''}`,
  async sh => {
    const f = $('#pf', sh.el);
    if (f) f.onsubmit = e => {
      e.preventDefault();
      busy($('button[type=submit]', f), async () => {
        const body = formData(f);
        const price = parseMoney(body.price);
        if (!(price >= 0)) throw new Error('Некорректная цена');
        body.price = price;
        if (p) body.active = !!f.active.checked;
        if (p && price !== p.price && !await confirmBox(`Изменить цену: ${num(p.price)} → ${num(price)}?`, { ok: 'Изменить цену', sub: 'Новая цена применится к новым продажам. Прошлые продажи не изменятся.' })) return;
        await api(p ? '/products/' + p.id : '/products', { method: p ? 'PUT' : 'POST', body });
        sh.close();
        toast(p ? 'Товар сохранён' : 'Товар добавлен');
        onSaved?.();
      });
    };
    if (p) {
      const h = await api(`/products/${p.id}/prices`);
      const ul = $('#ph', sh.el); if (!ul) return;
      ul.innerHTML = h.map(x => `<li class="row" style="cursor:default;padding-left:2px;padding-right:2px;min-height:48px">
        <div class="main"><div class="title num">${x.old_price === null ? 'Начальная цена' : `${num(x.old_price)} → `}<b>${money(x.new_price)}</b></div>
        <div class="meta">${fmtDateTime(x.changed_at)}${x.user_name ? ' · ' + esc(x.user_name) : ''}</div></div></li>`).join('') || '<li class="small muted">Нет данных</li>';
    }
  });
}

// ================= Payments =================
const payFilter = { p: 'month' };
async function viewPayments(ctx) {
  setTop({ title: 'Оплаты', back: '#/more', actions: `<a class="icon-btn" id="exp" href="#" download aria-label="Скачать Excel">${icon('download')}</a>` });
  ctx.paint(`${periodChips(payFilter.p)}<div id="sum"></div><div class="card flush"><ul class="list" id="list">${skeleton(3)}</ul></div>`);
  const load = async () => {
    const { from, to } = periodRange(payFilter.p);
    $('#exp').href = '/api/export/payments?' + qs({ from, to });
    const d = await api('/payments?' + qs({ from, to, limit: 500 }));
    if (!ctx.alive()) return;
    $('#sum').innerHTML = `<div class="kpis" style="grid-template-columns:1fr 1fr">${kpi('Оплат', d.summary.count)}${kpi('Получено', money(d.summary.total), '', 'ok')}</div>`;
    $('#list').innerHTML = d.rows.map(p => `
      <li class="row" data-href="#/sale/${p.sale_id}"><div class="avatar ok">${initials(p.store_name)}</div>
        <div class="main"><div class="title">${esc(p.store_name)}</div><div class="meta">${fmtDay(p.pay_date)} · ${METHODS[p.method] || esc(p.method)} · продажа №${p.sale_id}${p.created_by_name ? ' · ' + esc(p.created_by_name) : ''}</div></div>
        <div class="end num bold ok">+${money(p.amount)}</div></li>`).join('') || `<li>${emptyState('cash', 'Оплат за период нет')}</li>`;
  };
  $('[data-periods]').onclick = e => { const b = e.target.closest('[data-p]'); if (!b) return; payFilter.p = b.dataset.p; $$('[data-p]').forEach(x => x.classList.toggle('on', x === b)); load(); };
  await load();
}

// ================= Reports =================
const repFilter = { p: 'month', from: '', to: '', tab: 'stores' };
async function viewReports(ctx) {
  setTop({ title: 'Отчёты', back: '#/more' });
  const list = [...PERIODS, ['custom', 'Свой период']];
  ctx.paint(`
    ${periodChips(repFilter.p, list)}
    <div class="grid-2-lg ${repFilter.p === 'custom' ? '' : 'hidden'}" id="custom">
      <label class="field"><span>С</span><input class="input" type="date" id="from" value="${repFilter.from}"></label>
      <label class="field"><span>По</span><input class="input" type="date" id="to" value="${repFilter.to}"></label>
    </div>
    <div id="rep">${skeleton(4)}</div>`);
  const range = () => (repFilter.p === 'custom' ? { from: repFilter.from, to: repFilter.to } : periodRange(repFilter.p));
  const load = async () => {
    const { from, to } = range();
    const d = await api('/reports?' + qs({ from, to }));
    if (!ctx.alive()) return;
    const s = d.summary;
    const ex = kind => `/api/export/${kind}?${qs({ from, to })}`;
    const tables = {
      stores: `<div class="scroll-x"><table class="tbl"><thead><tr><th>Магазин</th><th class="r">Продаж</th><th class="r">Сумма</th><th class="r">Оплачено</th><th class="r">Долг</th></tr></thead>
        <tbody>${d.byStore.map(r => `<tr data-href="#/store/${r.id}" style="cursor:pointer"><td>${esc(r.name)}</td><td class="r num">${r.count}</td><td class="r num">${num(r.total)}</td><td class="r num">${num(r.paid)}</td><td class="r num ${r.debt > 0 ? 'danger' : ''}">${num(r.debt)}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">Нет продаж за период</td></tr>'}</tbody>
        ${d.byStore.length ? `<tfoot><tr><td>Итого</td><td class="r num">${s.sales_count}</td><td class="r num">${num(s.sales_total)}</td><td class="r num">${num(d.byStore.reduce((a, r) => a + r.paid, 0))}</td><td class="r num">${num(s.period_debt)}</td></tr></tfoot>` : ''}</table></div>
        <div style="padding:12px"><a class="btn ghost sm" href="${ex('stores')}" download>${icon('download', 'sm')} Excel</a></div>`,
      products: `<div class="scroll-x"><table class="tbl"><thead><tr><th>Товар</th><th class="r">Продано</th><th class="r">Ср. цена</th><th class="r">Сумма</th></tr></thead>
        <tbody>${d.byProduct.map(r => `<tr><td>${esc(r.name)}</td><td class="r num">${num(r.qty)} ${esc(r.unit)}</td><td class="r num">${num(r.avg_price)}</td><td class="r num">${num(r.amount)}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">Нет продаж за период</td></tr>'}</tbody>
        ${d.byProduct.length ? `<tfoot><tr><td>Итого</td><td class="r num">${num(s.units)}</td><td></td><td class="r num">${num(s.sales_total)}</td></tr></tfoot>` : ''}</table></div>
        <div style="padding:12px"><a class="btn ghost sm" href="${ex('products')}" download>${icon('download', 'sm')} Excel</a></div>`,
      debts: `<div class="scroll-x"><table class="tbl"><thead><tr><th>Магазин</th><th class="r">Продаж</th><th>С даты</th><th class="r">Долг</th></tr></thead>
        <tbody>${d.debts.map(r => `<tr data-href="#/store/${r.id}" style="cursor:pointer"><td>${esc(r.name)}${r.phone ? `<div class="xs muted">${esc(r.phone)}</div>` : ''}</td><td class="r num">${r.unpaid_count}</td><td class="num">${fmtDate(r.oldest)}</td><td class="r num danger">${num(r.debt)}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">Задолженностей нет</td></tr>'}</tbody>
        ${d.debts.length ? `<tfoot><tr><td>Итого</td><td></td><td></td><td class="r num">${num(s.total_debt)}</td></tr></tfoot>` : ''}</table></div>
        <div style="padding:12px" class="small muted">Текущие долги на сегодня (за всё время). <a class="btn ghost sm" href="${ex('debts')}" download>${icon('download', 'sm')} Excel</a></div>`,
    };
    $('#rep').innerHTML = `
      <div class="kpis">
        ${kpi('Продажи', money(s.sales_total), `${s.sales_count} ${plural(s.sales_count, 'продажа', 'продажи', 'продаж')}`)}
        ${kpi('Получено оплат', money(s.paid_total), 'за период', 'ok')}
        ${kpi('Средний чек', money(s.avg_check), `${num(s.units)} ед. продано`)}
        ${kpi('Общий долг', money(s.total_debt), `за период: ${money(s.period_debt)}`, s.total_debt > 0 ? 'danger' : '')}
      </div>
      ${d.daily.length > 1 ? `<div class="card"><div class="card-title">Продажи по дням</div>${bars(d.daily, { valueKey: 'total' })}</div>` : ''}
      <div class="tabs" id="rt">
        <button data-t="stores" class="${repFilter.tab === 'stores' ? 'on' : ''}">По магазинам</button>
        <button data-t="products" class="${repFilter.tab === 'products' ? 'on' : ''}">По товарам</button>
        <button data-t="debts" class="${repFilter.tab === 'debts' ? 'on' : ''}">Задолженности</button>
      </div>
      <div class="card flush" id="tbl">${tables[repFilter.tab]}</div>
      <div class="btn-row" style="margin-top:4px">
        <a class="btn ghost sm" href="${ex('sales')}" download>${icon('download', 'sm')} Все продажи</a>
        <a class="btn ghost sm" href="${ex('payments')}" download>${icon('download', 'sm')} Все оплаты</a>
      </div>`;
    $('#rt').onclick = e => { const b = e.target.closest('[data-t]'); if (!b) return; repFilter.tab = b.dataset.t; $$('#rt button').forEach(x => x.classList.toggle('on', x === b)); $('#tbl').innerHTML = tables[b.dataset.t]; };
  };
  $('[data-periods]').onclick = e => {
    const b = e.target.closest('[data-p]'); if (!b) return;
    repFilter.p = b.dataset.p; $$('[data-p]').forEach(x => x.classList.toggle('on', x === b));
    $('#custom').classList.toggle('hidden', repFilter.p !== 'custom');
    if (repFilter.p === 'custom' && !repFilter.from) { const m = periodRange('month'); repFilter.from = m.from; repFilter.to = m.to; $('#from').value = m.from; $('#to').value = m.to; }
    load();
  };
  $('#from').onchange = e => { repFilter.from = e.target.value; load(); };
  $('#to').onchange = e => { repFilter.to = e.target.value; load(); };
  await load();
}

// ================= More =================
async function viewMore(ctx) {
  setTop({ title: 'Ещё' });
  const item = (href, ic, title, sub = '', id = '') => `<li class="row" ${href ? `data-href="${href}"` : ''} ${id ? `id="${id}"` : ''}>
    <div class="avatar">${icon(ic, 'sm')}</div><div class="main"><div class="title">${title}</div>${sub ? `<div class="meta">${sub}</div>` : ''}</div><span class="chev">${icon('right', 'sm')}</span></li>`;
  ctx.paint(`
    <div class="card" style="display:flex;gap:14px;align-items:center">
      <div class="avatar" style="width:52px;height:52px;border-radius:16px;font-size:18px">${initials(state.me.name || state.me.login)}</div>
      <div><div class="bold">${esc(state.me.name || state.me.login)}</div><div class="small muted">${esc(state.me.login)} · ${isAdmin() ? 'Администратор' : 'Сотрудник'}</div></div>
    </div>
    <div class="section-title">Справочники</div>
    <div class="card flush"><ul class="list">
      ${item('#/stores', 'store', 'Магазины', 'Покупатели, контакты, долги')}
      ${item('#/products', 'cake', 'Товары и цены', 'Ассортимент и история цен')}
    </ul></div>
    <div class="section-title">Финансы</div>
    <div class="card flush"><ul class="list">
      ${item('#/payments', 'cash', 'История оплат')}
      ${item('#/reports', 'chart', 'Отчёты', 'Продажи, товары, задолженности, Excel')}
    </ul></div>
    ${isAdmin() ? `<div class="section-title">Администрирование</div>
    <div class="card flush"><ul class="list">
      ${item('#/users', 'users', 'Пользователи', 'Сотрудники и права доступа')}
      ${item('#/audit', 'history', 'Журнал действий', 'Кто, что и когда изменил')}
      ${item('#/settings', 'settings', 'Настройки и резервные копии', 'Реквизиты, валюта, бэкап')}
    </ul></div>` : ''}
    <div class="section-title">Аккаунт</div>
    <div class="card flush"><ul class="list">
      ${state.installPrompt ? item('', 'smartphone', 'Установить на телефон', 'Иконка на главном экране', 'inst') : ''}
      ${item('', 'key', 'Сменить пароль', '', 'pw')}
      ${item('', 'logout', 'Выйти', '', 'out')}
    </ul></div>
    <p class="xs faint" style="text-align:center;margin-top:18px">Учёт продаж · v1.0</p>`);
  $('#pw').onclick = passwordSheet;
  $('#out').onclick = async () => {
    if (!await confirmBox('Выйти из аккаунта?', { ok: 'Выйти' })) return;
    await api('/logout', { method: 'POST' }).catch(() => {});
    state.me = null; location.hash = '#/'; renderLogin();
  };
  const inst = $('#inst');
  if (inst) inst.onclick = async () => { state.installPrompt.prompt(); await state.installPrompt.userChoice; state.installPrompt = null; route(); };
}

function passwordSheet() {
  sheet('Смена пароля', `<form id="pwf">
    <label class="field"><span>Текущий пароль</span><input class="input" type="password" name="current" autocomplete="current-password" required></label>
    <label class="field"><span>Новый пароль (мин. 6 символов)</span><input class="input" type="password" name="next" autocomplete="new-password" minlength="6" required></label>
    <button class="btn primary block" type="submit">Сохранить</button></form>`,
  s => {
    const f = $('#pwf', s.el);
    f.onsubmit = e => { e.preventDefault(); busy($('button', f), async () => { await api('/me/password', { method: 'POST', body: formData(f) }); s.close(); toast('Пароль изменён'); }); };
  });
}

// ================= Users (admin) =================
async function viewUsers(ctx) {
  setTop({ title: 'Пользователи', back: '#/more', actions: `<button class="icon-btn" id="add" aria-label="Добавить">${icon('plus')}</button>` });
  const rows = await api('/users');
  ctx.paint(`
    <div class="card flush"><ul class="list">${rows.map(u => `
      <li class="row" data-id="${u.id}"><div class="avatar ${u.role === 'admin' ? '' : 'ok'}">${initials(u.name || u.login)}</div>
        <div class="main"><div class="title">${esc(u.name || u.login)} ${u.active ? '' : '<span class="badge muted">отключён</span>'}</div><div class="meta">${esc(u.login)}</div></div>
        <span class="badge ${u.role === 'admin' ? 'danger' : 'muted'}">${u.role === 'admin' ? 'Админ' : 'Сотрудник'}</span></li>`).join('')}</ul></div>
    <div class="card small muted">
      <b style="color:var(--text)">Права доступа</b><br>
      <b>Сотрудник</b> — оформляет продажи, принимает оплаты, добавляет новые магазины, смотрит отчёты.<br>
      <b>Администратор</b> — дополнительно: товары и цены, редактирование магазинов, удаление продаж и оплат, пользователи, журнал, резервные копии.
    </div>`);
  $('#add').onclick = () => userForm(null);
  $$('[data-id]').forEach(li => li.onclick = () => userForm(rows.find(r => r.id === Number(li.dataset.id))));
}

function userForm(u) {
  sheet(u ? 'Пользователь' : 'Новый пользователь', `<form id="uf">
    ${u ? `<div class="small muted" style="margin-bottom:12px">Логин: <b>${esc(u.login)}</b></div>` : '<label class="field"><span>Логин (латиница)</span><input class="input" name="login" autocapitalize="none" required pattern="[a-zA-Z0-9._-]{3,50}"></label>'}
    <label class="field"><span>Имя</span><input class="input" name="name" value="${esc(u?.name)}"></label>
    <div class="field"><span>Роль</span></div>
    <div class="seg" id="role"><button type="button" data-r="seller" class="${u?.role !== 'admin' ? 'on' : ''}">Сотрудник</button><button type="button" data-r="admin" class="${u?.role === 'admin' ? 'on' : ''}">Администратор</button></div>
    <label class="field"><span>${u ? 'Новый пароль (оставьте пустым, чтобы не менять)' : 'Пароль (мин. 6 символов)'}</span><input class="input" name="password" type="text" autocomplete="new-password" ${u ? '' : 'required minlength="6"'}></label>
    ${u ? `<label class="check"><input type="checkbox" name="active" ${u.active ? 'checked' : ''}> Доступ разрешён</label>` : ''}
    <button class="btn primary block" type="submit">${icon('check', 'sm')} Сохранить</button></form>`,
  s => {
    let role = u?.role || 'seller';
    $('#role', s.el).onclick = e => { const b = e.target.closest('[data-r]'); if (!b) return; role = b.dataset.r; $$('#role button', s.el).forEach(x => x.classList.toggle('on', x === b)); };
    const f = $('#uf', s.el);
    f.onsubmit = e => {
      e.preventDefault();
      busy($('button[type=submit]', f), async () => {
        const body = { ...formData(f), role };
        if (u) { body.active = !!f.active.checked; if (!body.password) delete body.password; }
        await api(u ? '/users/' + u.id : '/users', { method: u ? 'PUT' : 'POST', body });
        s.close(); toast('Сохранено'); route();
      });
    };
  });
}

// ================= Audit (admin) =================
async function viewAudit(ctx) {
  setTop({ title: 'Журнал действий', back: '#/more' });
  ctx.paint(`<div class="card flush"><ul class="list" id="list">${skeleton(4)}</ul></div><div id="more"></div>`);
  let offset = 0;
  const load = async (append) => {
    const rows = await api('/audit?' + qs({ limit: 100, offset }));
    if (!ctx.alive()) return;
    const html = rows.map(a => {
      const link = a.entity === 'sale' && a.entity_id && !a.action.startsWith('Удалена продажа') ? `#/sale/${a.entity_id}` : a.entity === 'store' && a.entity_id ? `#/store/${a.entity_id}` : '';
      return `<li class="row" ${link ? `data-href="${link}"` : 'style="cursor:default"'}><div class="avatar">${icon('history', 'sm')}</div>
        <div class="main"><div class="title">${esc(a.action)}</div><div class="meta">${esc(a.details)}</div>
        <div class="xs faint">${fmtDateTime(a.created_at)} · ${esc(a.user_name || 'система')}</div></div></li>`;
    }).join('');
    if (append) $('#list').insertAdjacentHTML('beforeend', html); else $('#list').innerHTML = html || `<li>${emptyState('history', 'Журнал пуст')}</li>`;
    offset += rows.length;
    $('#more').innerHTML = rows.length === 100 ? '<button class="btn ghost block" id="mb">Показать ещё</button>' : '';
    if ($('#mb')) $('#mb').onclick = () => busy($('#mb'), () => load(true));
  };
  await load(false);
}

// ================= Settings (admin) =================
async function viewSettings(ctx) {
  setTop({ title: 'Настройки', back: '#/more' });
  const s = state.settings;
  ctx.paint(`
    <div class="section-title">Реквизиты (для накладных)</div>
    <form class="card" id="sf">
      <label class="field"><span>Название цеха</span><input class="input" name="company_name" value="${esc(s.company_name)}"></label>
      <div class="grid-2-lg">
        <label class="field"><span>Телефон</span><input class="input" name="company_phone" type="tel" value="${esc(s.company_phone)}"></label>
        <label class="field"><span>Валюта</span><input class="input" name="currency" value="${esc(s.currency)}" placeholder="сум, ₽, ₸, $"></label>
      </div>
      <label class="field"><span>Адрес</span><input class="input" name="company_address" value="${esc(s.company_address)}"></label>
      <button class="btn primary block" type="submit">${icon('check', 'sm')} Сохранить</button>
    </form>
    <div class="section-title">Резервное копирование</div>
    <div class="card">
      <p class="small muted" style="margin-top:0">Скачайте файл с полной копией данных: товары, цены, магазины, продажи, оплаты, журнал. Рекомендуем делать раз в неделю.</p>
      <a class="btn primary block" href="/api/backup" download style="margin-bottom:10px">${icon('download', 'sm')} Скачать резервную копию</a>
      <label class="btn ghost block" style="cursor:pointer">${icon('upload', 'sm')} Восстановить из файла<input type="file" id="rf" accept="application/json,.json" hidden></label>
      <p class="xs faint" style="margin-bottom:0">Восстановление заменит все текущие данные (кроме пользователей) данными из файла.</p>
    </div>`);
  const f = $('#sf');
  f.onsubmit = e => {
    e.preventDefault();
    busy($('button', f), async () => { state.settings = await api('/settings', { method: 'PUT', body: formData(f) }); toast('Настройки сохранены'); renderShell(); route(); });
  };
  $('#rf').onchange = async e => {
    const file = e.target.files[0]; e.target.value = '';
    if (!file) return;
    let data;
    try { data = JSON.parse(await file.text()); } catch { return toast('Файл повреждён', 'err'); }
    if (data?.app !== 'konditer-uchet') return toast('Это не файл резервной копии', 'err');
    const n = data.tables?.sales?.length ?? 0;
    if (!await confirmBox('Восстановить данные из копии?', { ok: 'Восстановить', danger: true, sub: `Копия от ${fmtDateTime(data.created_at)}, продаж: ${n}. Текущие данные будут заменены.` })) return;
    try { await api('/restore', { method: 'POST', body: data }); toast('Данные восстановлены'); route(); } catch (err) { toast(err.message, 'err'); }
  };
}

// ================= start =================
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('/sw.js').catch(() => {});
boot().then(() => { if (!state.me) renderLogin(); });
