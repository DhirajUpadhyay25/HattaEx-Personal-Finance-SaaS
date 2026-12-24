import React, { useEffect, useState, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import {
  LayoutDashboard,
  Receipt,
  RefreshCw,
  CalendarDays,
  Settings,
  LogOut,
  Wallet,
  Clock,
  Target,
  Plus,
  ChevronLeft,
  ChevronRight,
  X,
  Download,
  ShieldCheck,
  Sun,
  Moon,
  Eye,
  EyeOff,
  CheckCircle2,
  Sparkles,
  TrendingDown,
  Lock,
} from 'lucide-react';
import './styles.css';

// --- Theme initialization (CSP-safe, runs before first React paint) ---

const THEME_STORAGE_KEY = 'hattaex-theme';

function getInitialTheme() {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {}
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#0C1918' : '#102321');
}

const initialTheme = getInitialTheme();
applyTheme(initialTheme);

// Dropdown options and chart palette.
// Categories and methods match the allow-lists enforced by FinanceService.java on the backend.
const categories = [
  'Food & dining',
  'Transport',
  'Shopping',
  'Bills & utilities',
  'Education',
  'Health',
  'Entertainment',
  'Rent & housing',
  'Other',
];

const methods = [
  'UPI',
  'Cash',
  'Credit card',
  'Debit card',
  'Bank transfer',
  'UPI AutoPay',
  'Bank mandate',
  'Other',
];

const cycles = ['WEEKLY', 'MONTHLY', 'QUARTERLY', 'YEARLY'];

const colors = [
  '#0E8069',
  '#24D69B',
  '#3B82F6',
  '#6366F1',
  '#F59E0B',
  '#EF4444',
  '#14B8A6',
  '#8B5CF6',
  '#64748B',
];

// --- Date, currency, and math formatting helpers ---

const dateKey = (d) =>
  [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-');

const today = () => dateKey(new Date());

const money = (n) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(Number(n));

// Uses T12:00:00 (midday) when parsing YYYY-MM-DD to avoid timezone day-shift bugs.
const dateDisplay = (d) =>
  new Date(d + 'T12:00:00').toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

const monthName = (m) =>
  new Date(m + '-01T12:00:00').toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
  });

const sum = (a) => a.reduce((s, x) => s + Number(x.amount), 0);

const titleCase = (s) => s[0] + s.slice(1).toLowerCase();

function moveDate(d, n) {
  let x = new Date(d + 'T12:00:00');
  x.setDate(x.getDate() + n);
  return dateKey(x);
}

function shiftMonth(m, n) {
  let d = new Date(m + '-01T12:00:00');
  d.setMonth(d.getMonth() + n);
  return dateKey(d).slice(0, 7);
}

// Calculates the next renewal date while keeping the original day-of-month anchor
// (mirrors FinanceService.nextDate on the backend for calendar projections).
function nextDate(d, cycle, anchor) {
  if (cycle === 'WEEKLY') return moveDate(d, 7);
  let m = shiftMonth(d.slice(0, 7), { MONTHLY: 1, QUARTERLY: 3, YEARLY: 12 }[cycle]);
  let x = new Date(m + '-01T12:00:00');
  let last = new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate();
  return m + '-' + String(Math.min(anchor, last)).padStart(2, '0');
}

// Projects all active subscriptions forward to collect renewals falling inside the selected month.
function schedule(subs, month) {
  let result = [];
  for (const s of subs.filter((x) => x.active)) {
    let d = s.nextPayment;
    for (let i = 0; i < 6000 && d.slice(0, 7) <= month; i++, d = nextDate(d, s.cycle, s.anchorDay)) {
      if (d.startsWith(month)) result.push({ ...s, eventDate: d });
    }
  }
  return result.sort((a, b) => a.eventDate.localeCompare(b.eventDate));
}

function monthly(s) {
  return Number(s.amount) * { WEEKLY: 52 / 12, MONTHLY: 1, QUARTERLY: 1 / 3, YEARLY: 1 / 12 }[s.cycle];
}

// --- Backend API client with automatic CSRF handling ---

let csrf = null;

async function api(path, { method = 'GET', body, form = false } = {}) {
  const headers = { Accept: 'application/json' };

  if (method !== 'GET') {
    if (!csrf) {
      const res = await fetch('/api/auth/csrf', { credentials: 'same-origin', cache: 'no-store' });
      if (!res.ok) throw Error('Could not establish secure session.');
      csrf = await res.json();
    }
    headers[csrf.headerName] = csrf.token;
    if (body !== undefined) {
      headers['Content-Type'] = form ? 'application/x-www-form-urlencoded' : 'application/json';
    }
  }

  const response = await fetch('/api' + path, {
    method,
    headers,
    credentials: 'same-origin',
    cache: 'no-store',
    body: body === undefined ? undefined : form ? new URLSearchParams(body) : JSON.stringify(body),
  });

  if (!response.ok) {
    if (response.status === 403) csrf = null;
    let err = {};
    try {
      err = await response.json();
    } catch {}
    let error = new Error(
      err.message && err.message !== 'No message available'
        ? err.message
        : {
            401: 'Please check your credentials or sign in again.',
            403: 'Security token expired. Please retry.',
            429: 'Too many attempts. Please try later.',
          }[response.status] || 'Request could not be completed.'
    );
    error.status = response.status;
    throw error;
  }

  return response.status === 204 || (response.status === 201 && response.headers.get('content-length') === '0')
    ? null
    : (await response.text()) || null;
}

async function json(path, options) {
  let x = await api(path, options);
  return x ? JSON.parse(x) : null;
}

// --- Shared Brand & UI Components ---

function Brand({ variant = 'dark', showTagline = true }) {
  return (
    <div className={`brand brand--${variant}`}>
      <img src="/hattaex-icon.svg" alt="HattaEx HX monogram" className="brand-mark" width="40" height="40" />
      <span className="brand-text">
        <span className="brand-word">
          Hatta<span className="brand-ex">Ex</span>
        </span>
        {showTagline && <small className="brand-tagline">Cut Expenses. Gain Control.</small>}
      </span>
    </div>
  );
}

// Login and registration screen shown when no authenticated user profile is loaded.
function Auth({ onLogin, theme, onToggleTheme }) {
  let [mode, setMode] = useState('login'),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState(''),
    [showPassword, setShowPassword] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    const fields = Object.fromEntries(new FormData(e.currentTarget));
    try {
      if (mode === 'register') {
        await api('/auth/register', { method: 'POST', body: fields });
        setMode('login');
        setShowPassword(false);
        setNotice('Account created. Sign in to your HattaEx workspace.');
        return;
      }
      await api('/auth/login', { method: 'POST', body: fields, form: true });
      csrf = null;
      onLogin(await json('/me'));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-shell">
      <section className="auth-intro">
        <Brand variant="dark" />
        <div className="auth-intro-body">
          <div className="auth-pill">
            <Sparkles size={13} /> Personal Finance &amp; Subscription SaaS
          </div>
          <h1>
            Cut Expenses.
            <br />
            <span>Gain Control.</span>
          </h1>
          <p>
            Eliminate unnecessary expenses with clear monthly spending insights, recurring renewal tracking, and
            purposeful budgets—all in one secure workspace.
          </p>
          <div className="auth-features">
            <div className="auth-feature">
              <span className="auth-feature-icon">
                <TrendingDown size={16} />
              </span>
              <span>Spot recurring leaks and compare 6-month spending trends</span>
            </div>
            <div className="auth-feature">
              <span className="auth-feature-icon">
                <CalendarDays size={16} />
              </span>
              <span>Track subscriptions, auto-pay mandates, and upcoming renewals</span>
            </div>
            <div className="auth-feature">
              <span className="auth-feature-icon">
                <Lock size={16} />
              </span>
              <span>Account-scoped PostgreSQL storage with BCrypt &amp; CSRF security</span>
            </div>
          </div>
        </div>
        <div className="auth-intro-foot">
          HattaEx · Private personal finance workspace · No bank credentials stored
        </div>
      </section>

      <section className="auth-content">
        <div className="auth-topbar">
          <button
            type="button"
            className="secondary theme-icon-btn"
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
            title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
            onClick={onToggleTheme}
          >
            {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
          </button>
        </div>

        <form className="auth-card" key={mode} onSubmit={submit}>
          <h2>{mode === 'login' ? 'Welcome back' : 'Create your account'}</h2>
          <p className="auth-card-sub">
            {mode === 'login'
              ? 'Sign in to continue to your HattaEx dashboard.'
              : 'Start tracking expenses and subscriptions in seconds.'}
          </p>

          {error && (
            <div role="alert" className="errorbox">
              {error}
            </div>
          )}
          {notice && <div className="notice">{notice}</div>}

          {mode === 'register' && (
            <Field label="Full name" name="name" placeholder="e.g. Dhiraj Upadhyay" required maxLength={100} />
          )}

          <Field
            label="Email address"
            name="email"
            type="email"
            placeholder="you@example.com"
            required
            autoComplete="email"
            maxLength={254}
          />

          <div className="field">
            <label htmlFor="password">Password</label>
            <div className="password-wrap">
              <input
                id="password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                placeholder={mode === 'register' ? 'Minimum 12 characters' : 'Enter your password'}
                required
                autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                minLength={mode === 'register' ? 12 : undefined}
                maxLength={72}
              />
              <button
                type="button"
                className="password-toggle"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                onClick={() => setShowPassword((v) => !v)}
              >
                {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>
          </div>

          <button disabled={busy} className="primary">
            {busy ? 'Please wait…' : mode === 'login' ? 'Sign in to HattaEx' : 'Create account'}
          </button>

          <div className="auth-alt">
            {mode === 'login' ? 'New to HattaEx? ' : 'Already have an account? '}
            <button
              type="button"
              className="auth-switch"
              onClick={() => {
                setError('');
                setNotice('');
                setShowPassword(false);
                setMode(mode === 'login' ? 'register' : 'login');
              }}
            >
              {mode === 'login' ? 'Create account' : 'Sign in'}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}

// Reusable labeled form field.
function Field({ label, name, options, type, ...props }) {
  if (type === 'checkbox') {
    return (
      <label className="checkbox-row" htmlFor={name}>
        <input id={name} name={name} type="checkbox" {...props} />
        <span>{label}</span>
      </label>
    );
  }
  return (
    <div className="field">
      <label htmlFor={name}>{label}</label>
      {options ? (
        <select id={name} name={name} {...props}>
          {options.map((x) => (
            <option value={x} key={x}>
              {cycles.includes(x) ? titleCase(x) : x}
            </option>
          ))}
        </select>
      ) : (
        <input id={name} name={name} type={type} {...props} />
      )}
    </div>
  );
}

function Card({ label, value, detail, Icon, alert = false }) {
  return (
    <div className="card">
      <div className="card-top">
        <span>{label}</span>
        <span className="tileicon">
          <Icon />
        </span>
      </div>
      <strong className={alert ? 'over-budget' : ''}>{value}</strong>
      <small>{detail}</small>
    </div>
  );
}

function Panel({ title, desc, action, children }) {
  return (
    <section className="panel">
      <div className="panelhead">
        <div>
          <h2>{title}</h2>
          {desc && <p>{desc}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function Empty({ Icon, children }) {
  return (
    <div className="empty">
      {Icon && (
        <div className="empty-icon">
          <Icon size={20} />
        </div>
      )}
      <div>{children}</div>
    </div>
  );
}

function Status({ s }) {
  const info = !s.active
    ? ['Paused', 'paused']
    : s.nextPayment < today()
      ? ['Overdue', 'overdue']
      : s.nextPayment <= moveDate(today(), 7)
        ? ['Due soon', 'due']
        : ['Scheduled', 'paid'];
  return <span className={'status ' + info[1]}>{info[0]}</span>;
}

function Item({ name, detail, amount, subscription }) {
  return (
    <div className="listitem">
      <div className="itemicon">{name.slice(0, 2).toUpperCase()}</div>
      <div className="itemtext">
        <b>{name}</b>
        <small>{detail}</small>
      </div>
      <div className="amount">
        {money(amount)}
        {subscription && (
          <>
            <br />
            <Status s={subscription} />
          </>
        )}
      </div>
    </div>
  );
}

// --- Page views ---

function Overview({ expenses, subs, profile, month, setPage, open }) {
  const ex = expenses.filter((e) => e.expenseDate.startsWith(month)),
    total = sum(ex),
    active = subs.filter((s) => s.active),
    recurring = active.reduce((a, s) => a + monthly(s), 0),
    due = active.filter((s) => s.nextPayment <= moveDate(today(), 7)),
    budget = Number(profile.budget),
    overBudget = budget > 0 && total > budget,
    breakdown = categories
      .map((name, i) => ({
        name,
        amount: sum(ex.filter((e) => e.category === name)),
        color: colors[i],
      }))
      .filter((x) => x.amount > 0)
      .sort((a, b) => b.amount - a.amount);

  let offset = 0;
  const gradient = breakdown
    .map((c) => {
      let start = offset;
      offset += (c.amount / total) * 100;
      return c.color + ' ' + start + '% ' + offset + '%';
    })
    .join(',');

  const trend = Array.from({ length: 6 }, (_, i) => {
    let m = shiftMonth(month, i - 5);
    return { m, amount: sum(expenses.filter((e) => e.expenseDate.startsWith(m))) };
  });
  let max = Math.max(1, ...trend.map((t) => t.amount));

  return (
    <>
      <div className="cards">
        <Card
          label="Money spent"
          value={money(total)}
          detail={ex.length + (ex.length === 1 ? ' expense' : ' expenses') + ' this month'}
          Icon={Wallet}
        />
        <Card
          label="Monthly recurring"
          value={money(recurring)}
          detail={active.length + (active.length === 1 ? ' active subscription' : ' active subscriptions')}
          Icon={RefreshCw}
        />
        <Card
          label="Upcoming / overdue"
          value={money(sum(due))}
          detail={due.length + ' charges due within 7 days or overdue'}
          Icon={Clock}
        />
        <Card
          label="Budget remaining"
          value={budget ? money(budget - total) : 'Not set'}
          detail={
            budget
              ? overBudget
                ? 'Over ' + money(budget) + ' monthly limit'
                : 'of ' + money(budget) + ' monthly budget'
              : 'Set your monthly spending limit'
          }
          Icon={Target}
          alert={overBudget}
        />
      </div>

      <div className="grid2 charts">
        <Panel title="Spending trend" desc="Recorded expenses across the last six months">
          <div className="chart-bars">
            {trend.map((t, i) => (
              <div className="bar-group" key={t.m}>
                <div className="baramount">{t.amount ? money(t.amount) : ''}</div>
                <div
                  className={'bar ' + (i === 5 ? 'current' : '')}
                  style={{ height: Math.max(2, (t.amount / max) * 82) + '%' }}
                  title={monthName(t.m) + ': ' + money(t.amount)}
                />
                <div className="barlabel">
                  {new Date(t.m + '-01T12:00:00').toLocaleDateString('en-IN', { month: 'short' })}
                </div>
              </div>
            ))}
          </div>
          <div className="chartfoot">Monthly spending · INR (highlighted bar is selected month)</div>
        </Panel>

        <Panel title="Spending breakdown" desc={'By category · ' + monthName(month)}>
          <div className="donutwrap">
            <div
              className="donut"
              style={{
                background: gradient ? `conic-gradient(${gradient})` : 'var(--donut-track)',
              }}
            >
              <div className="donutmid">
                Spent
                <b>{money(total)}</b>
              </div>
            </div>
            <div className="legend">
              {breakdown.length ? (
                breakdown.map((c) => (
                  <div className="legendrow" key={c.name}>
                    <i className="dot" style={{ background: c.color }} />
                    {c.name}
                    <span>{Math.round((c.amount / total) * 100)}%</span>
                  </div>
                ))
              ) : (
                <span className="muted">No expenses recorded for this month</span>
              )}
            </div>
          </div>
        </Panel>
      </div>

      <div className="grid2">
        <Panel
          title="Recent expenses"
          desc="Latest recorded transactions"
          action={
            <button className="secondary" onClick={() => setPage('expenses')}>
              View all
            </button>
          }
        >
          {ex.length ? (
            ex
              .slice(0, 5)
              .map((e) => (
                <Item
                  key={e.id}
                  name={e.name}
                  amount={e.amount}
                  detail={e.category + ' · ' + dateDisplay(e.expenseDate)}
                />
              ))
          ) : (
            <Empty Icon={Receipt}>
              No expenses recorded yet.
              <br />
              <button className="primary" onClick={() => open('expense')}>
                <Plus size={15} /> Add expense
              </button>
            </Empty>
          )}
        </Panel>

        <Panel
          title="Upcoming payments"
          desc="Next scheduled renewals"
          action={
            <button className="secondary" onClick={() => setPage('subscriptions')}>
              View all
            </button>
          }
        >
          {active.length ? (
            active
              .slice(0, 5)
              .map((s) => (
                <Item
                  key={s.id}
                  name={s.name}
                  amount={s.amount}
                  detail={dateDisplay(s.nextPayment) + ' · ' + titleCase(s.cycle)}
                  subscription={s}
                />
              ))
          ) : (
            <Empty Icon={RefreshCw}>
              No active subscriptions tracked.
              <br />
              <button className="primary" onClick={() => open('subscription')}>
                <Plus size={15} /> Add subscription
              </button>
            </Empty>
          )}
        </Panel>
      </div>

      <Panel
        title="Monthly budget"
        desc="Your spending target for each month"
        action={
          <button className="secondary" onClick={() => open('budget')}>
            Edit budget
          </button>
        }
      >
        {budget ? (
          <>
            <div className="summaryline">
              <span>{money(total)} spent</span>
              <b>{money(budget)}</b>
            </div>
            <div className="progress">
              <div
                className={overBudget ? 'over' : ''}
                style={{ width: Math.min(100, (total / budget) * 100) + '%' }}
              />
            </div>
            <span className="muted">
              {Math.round((total / budget) * 100)}% used
              {overBudget ? ' · Limit exceeded' : ' · On track'}
            </span>
          </>
        ) : (
          <Empty Icon={Target}>
            No monthly budget set yet.
            <br />
            <button className="primary" onClick={() => open('budget')}>
              Set budget
            </button>
          </Empty>
        )}
      </Panel>
    </>
  );
}

// Exports the selected month's expenses as a CSV file (with spreadsheet formula-injection protection).
function downloadCSV(expenses, month) {
  let quote = (x) => '"' + String(x).replace(/^[=+@-]/, "'$&").replace(/"/g, '""') + '"';
  let content = [
    ['Name', 'Amount (INR)', 'Category', 'Date', 'Method'],
    ...expenses.map((e) => [e.name, e.amount, e.category, e.expenseDate, e.method]),
  ]
    .map((r) => r.map(quote).join(','))
    .join('\n');
  const url = URL.createObjectURL(new Blob([content], { type: 'text/csv' }));
  let a = document.createElement('a');
  a.href = url;
  a.download = 'hattaex-' + month + '.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function Expenses({ expenses, month, open, remove }) {
  let [search, setSearch] = useState(''),
    [category, setCategory] = useState('All');

  let all = expenses.filter((e) => e.expenseDate.startsWith(month)),
    items = all.filter(
      (e) =>
        (category === 'All' || e.category === category) &&
        [e.name, e.category, e.method].join(' ').toLowerCase().includes(search.toLowerCase())
    );

  return (
    <>
      <div className="cards">
        <Card label="Total spent" value={money(sum(all))} detail={monthName(month)} Icon={Wallet} />
        <Card label="Transactions" value={all.length} detail="Recorded this month" Icon={Receipt} />
      </div>

      <Panel
        title="Expenses"
        desc={monthName(month)}
        action={
          <button className="primary" onClick={() => open('expense')}>
            <Plus size={15} /> Add expense
          </button>
        }
      >
        <div className="toolrow">
          <input
            aria-label="Search expenses"
            placeholder="Search by name, category, or method…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)}>
            {['All', ...categories].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
          <button className="secondary" onClick={() => downloadCSV(all, month)}>
            <Download size={14} /> Export CSV
          </button>
        </div>

        {items.length ? (
          <div className="tablewrap">
            <table>
              <thead>
                <tr>
                  {['Expense', 'Category', 'Date', 'Payment method', 'Amount', 'Actions'].map((x) => (
                    <th key={x}>{x}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {items.map((e) => (
                  <tr key={e.id}>
                    <td>{e.name}</td>
                    <td>{e.category}</td>
                    <td>{dateDisplay(e.expenseDate)}</td>
                    <td>{e.method}</td>
                    <td>
                      <b>{money(e.amount)}</b>
                    </td>
                    <td>
                      <div className="tableactions">
                        <button className="secondary" onClick={() => open('expense', e)}>
                          Edit
                        </button>
                        <button className="danger" onClick={() => remove('expenses', e)}>
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty Icon={Receipt}>No matching expenses for this filter.</Empty>
        )}
      </Panel>
    </>
  );
}

function Subscriptions({ subs, payments, open, remove, toggle, paid }) {
  let [search, setSearch] = useState(''),
    [filter, setFilter] = useState('All');

  let active = subs.filter((s) => s.active),
    recurring = active.reduce((a, s) => a + monthly(s), 0),
    items = subs.filter(
      (s) =>
        (filter === 'All' || s.active === (filter === 'Active')) &&
        s.name.toLowerCase().includes(search.toLowerCase())
    );

  return (
    <>
      <div className="cards">
        <Card label="Monthly equivalent" value={money(recurring)} detail="Active recurring cost" Icon={RefreshCw} />
        <Card label="Annual estimate" value={money(recurring * 12)} detail="Based on current schedules" Icon={Wallet} />
        <Card
          label="Auto-pay enabled"
          value={active.filter((s) => s.autoPay).length}
          detail="Manually tracked mandates"
          Icon={ShieldCheck}
        />
      </div>

      <Panel
        title="Subscriptions & auto-pay"
        desc="Track recurring commitments so you can cancel what you don't use."
        action={
          <button className="primary" onClick={() => open('subscription')}>
            <Plus size={15} /> Add subscription
          </button>
        }
      >
        <div className="toolrow">
          <input
            aria-label="Search subscriptions"
            placeholder="Search subscriptions…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select aria-label="Status filter" value={filter} onChange={(e) => setFilter(e.target.value)}>
            {['All', 'Active', 'Paused'].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </div>

        {items.length ? (
          <div className="tablewrap">
            <table>
              <thead>
                <tr>
                  {['Service', 'Amount / cycle', 'Next payment', 'Payment method', 'Status', 'Actions'].map((x) => (
                    <th key={x}>{x}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {items.map((s) => (
                  <tr key={s.id}>
                    <td>
                      {s.name}
                      <br />
                      <span className="muted">{s.category}</span>
                    </td>
                    <td>
                      <b>{money(s.amount)}</b>
                      <br />
                      <span className="muted">{titleCase(s.cycle)}</span>
                    </td>
                    <td>{dateDisplay(s.nextPayment)}</td>
                    <td>
                      {s.method}
                      <br />
                      <span className="muted">{s.autoPay ? 'Auto-pay on' : 'Manual'}</span>
                    </td>
                    <td>
                      <Status s={s} />
                    </td>
                    <td>
                      <div className="tableactions">
                        {s.active && (
                          <button className="secondary" onClick={() => paid(s)}>
                            Mark paid
                          </button>
                        )}
                        <button className="secondary" onClick={() => open('subscription', s)}>
                          Edit
                        </button>
                        <button className="secondary" onClick={() => toggle(s)}>
                          {s.active ? 'Pause' : 'Resume'}
                        </button>
                        <button className="danger" onClick={() => remove('subscriptions', s)}>
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty Icon={RefreshCw}>No matching subscriptions found.</Empty>
        )}
      </Panel>

      <div style={{ height: 18 }} />

      <Panel title="Payment history" desc="Renewals you have confirmed manually">
        {payments.length ? (
          <div className="tablewrap">
            <table>
              <thead>
                <tr>
                  <th>Service</th>
                  <th>Scheduled date</th>
                  <th>Paid date</th>
                  <th>Amount</th>
                </tr>
              </thead>
              <tbody>
                {payments.map((p) => (
                  <tr key={p.id}>
                    <td>{subs.find((s) => s.id === p.subscriptionId)?.name || 'Subscription'}</td>
                    <td>{dateDisplay(p.scheduledDate)}</td>
                    <td>{dateDisplay(p.paidDate)}</td>
                    <td>{money(p.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty Icon={Clock}>No confirmed payments yet.</Empty>
        )}
      </Panel>
    </>
  );
}

function Calendar({ subs, month }) {
  let d = new Date(month + '-01T12:00:00'),
    days = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(),
    events = schedule(subs, month);

  return (
    <>
      <div className="cards">
        <Card label="Scheduled charges" value={money(sum(events))} detail={monthName(month)} Icon={Wallet} />
        <Card
          label="Payment occurrences"
          value={events.length}
          detail="Projected from active schedules"
          Icon={CalendarDays}
        />
      </div>

      <Panel title={monthName(month)} desc="Projected renewal dates">
        <div className="calendar">
          {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((x) => (
            <div className="weekday" key={x}>
              {x}
            </div>
          ))}
          {Array.from({ length: d.getDay() }, (_, i) => (
            <div className="day blank" key={'b' + i} />
          ))}
          {Array.from({ length: days }, (_, i) => {
            let day = month + '-' + String(i + 1).padStart(2, '0');
            return (
              <div className={'day ' + (day === today() ? 'today' : '')} key={day}>
                {i + 1}
                {events
                  .filter((e) => e.eventDate === day)
                  .map((e) => (
                    <span className="event" title={e.name + ' · ' + money(e.amount)} key={e.id}>
                      {e.name} · {money(e.amount)}
                    </span>
                  ))}
              </div>
            );
          })}
        </div>
      </Panel>

      <div style={{ height: 18 }} />

      <Panel title="Scheduled payments">
        {events.length ? (
          events.map((e) => (
            <Item
              key={e.id + e.eventDate}
              name={e.name}
              amount={e.amount}
              detail={dateDisplay(e.eventDate) + ' · ' + titleCase(e.cycle)}
            />
          ))
        ) : (
          <Empty Icon={CalendarDays}>No scheduled payments this month.</Empty>
        )}
      </Panel>
    </>
  );
}

// Modal dialog shared for adding/editing expenses, subscriptions, monthly budget, and confirming payments.
function Editor({ editor, close, profile, onSave }) {
  const { type, item } = editor;
  let [busy, setBusy] = useState(false),
    [error, setError] = useState('');

  useEffect(() => {
    const listener = (e) => {
      if (e.key === 'Escape' && !busy) close();
    };
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, [busy, close]);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const form = Object.fromEntries(new FormData(e.currentTarget));
    try {
      let payload = { ...form };
      if (type === 'budget') {
        payload = { budget: Number(form.budget) };
      } else if (type === 'paid') {
        payload = { scheduledDate: item.nextPayment, paidDate: form.paidDate };
      } else {
        payload.amount = Number(form.amount);
        if (type === 'subscription') {
          payload.autoPay = !!form.autoPay;
          payload.active = !!form.active;
        }
      }
      await onSave(type, item, payload);
      close();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="modal-overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) close();
      }}
    >
      <form className="modal" role="dialog" aria-modal="true" aria-labelledby="editor-title" onSubmit={submit}>
        <div className="modalhead">
          <h2 id="editor-title">
            {type === 'budget'
              ? 'Monthly budget'
              : type === 'paid'
                ? 'Confirm recorded payment'
                : (item ? 'Edit ' : 'Add ') + type}
          </h2>
          <button type="button" className="icon" aria-label="Close dialog" onClick={close} disabled={busy}>
            <X size={20} />
          </button>
        </div>

        {error && (
          <div role="alert" className="errorbox">
            {error}
          </div>
        )}

        {type === 'budget' ? (
          <Field
            label="Monthly spending limit (₹)"
            name="budget"
            type="number"
            min="0"
            max="9999999999.99"
            step=".01"
            defaultValue={profile.budget}
            required
            autoFocus
          />
        ) : type === 'paid' ? (
          <>
            <p className="muted" style={{ marginBottom: 16, fontSize: 14 }}>
              Record <b style={{ color: 'var(--ink)' }}>{money(item.amount)}</b> for{' '}
              <b style={{ color: 'var(--ink)' }}>{item.name}</b>. This logs an expense and advances the scheduled
              renewal. No money will be charged.
            </p>
            <Field label="Actual paid date" name="paidDate" type="date" max={today()} defaultValue={today()} required />
          </>
        ) : (
          <>
            <Field
              label={type === 'expense' ? 'Expense name' : 'Subscription name'}
              name="name"
              defaultValue={item?.name || ''}
              required
              maxLength={120}
              autoFocus
            />
            <div className="formgrid">
              <Field
                label="Amount (₹)"
                name="amount"
                type="number"
                min=".01"
                max="9999999999.99"
                step=".01"
                defaultValue={item?.amount || ''}
                required
              />
              <Field
                label="Category"
                name="category"
                options={categories}
                defaultValue={item?.category || categories[0]}
              />
            </div>
            {type === 'expense' ? (
              <Field
                label="Expense date"
                name="expenseDate"
                type="date"
                defaultValue={item?.expenseDate || today()}
                required
              />
            ) : (
              <div className="formgrid">
                <Field label="Billing cycle" name="cycle" options={cycles} defaultValue={item?.cycle || 'MONTHLY'} />
                <Field
                  label="Next payment"
                  name="nextPayment"
                  type="date"
                  defaultValue={item?.nextPayment || today()}
                  required
                />
              </div>
            )}
            <Field
              label="Payment method"
              name="method"
              options={methods}
              defaultValue={item?.method || (type === 'subscription' ? 'UPI AutoPay' : 'UPI')}
            />
            {type === 'subscription' && (
              <>
                <Field
                  label="Auto-pay enabled at provider"
                  type="checkbox"
                  name="autoPay"
                  defaultChecked={item?.autoPay ?? true}
                />
                <Field
                  label="Track this subscription as active"
                  type="checkbox"
                  name="active"
                  defaultChecked={item?.active ?? true}
                />
              </>
            )}
          </>
        )}

        <div className="modalfoot">
          <button type="button" className="secondary" disabled={busy} onClick={close}>
            Cancel
          </button>
          <button className="primary" disabled={busy}>
            {busy ? 'Saving…' : type === 'paid' ? 'Confirm payment' : 'Save record'}
          </button>
        </div>
      </form>
    </div>
  );
}

// --- Root application component ---

function App() {
  let [theme, setTheme] = useState(initialTheme),
    [profile, setProfile] = useState(null),
    [initial, setInitial] = useState(true),
    [page, setPage] = useState('overview'),
    [month, setMonth] = useState(today().slice(0, 7)),
    [expenses, setExpenses] = useState([]),
    [subs, setSubs] = useState([]),
    [payments, setPayments] = useState([]),
    [editor, setEditor] = useState(null),
    [error, setError] = useState(''),
    [message, setMessage] = useState(''),
    [loading, setLoading] = useState(false);

  let noticeTimer = useRef();

  const updateTheme = (next) => {
    setTheme(next);
    applyTheme(next);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {}
  };

  const toggleTheme = () => updateTheme(theme === 'dark' ? 'light' : 'dark');

  const notify = (m) => {
    setMessage(m);
    clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setMessage(''), 3500);
  };

  useEffect(() => {
    json('/me')
      .then(setProfile)
      .catch((e) => {
        if (e.status !== 401) setError(e.message);
      })
      .finally(() => setInitial(false));
  }, []);

  async function refresh() {
    let [e, s, p] = await Promise.all([json('/expenses'), json('/subscriptions'), json('/payments')]);
    setExpenses(e);
    setSubs(s);
    setPayments(p);
  }

  useEffect(() => {
    if (profile?.id) {
      setLoading(true);
      refresh()
        .catch((e) => {
          if (e.status === 401) setProfile(null);
          else setError(e.message);
        })
        .finally(() => setLoading(false));
    }
  }, [profile?.id]);

  async function logout() {
    try {
      await api('/auth/logout', { method: 'POST' });
      csrf = null;
      setProfile(null);
      setExpenses([]);
      setSubs([]);
      setPayments([]);
      setPage('overview');
      setEditor(null);
      setError('');
    } catch (e) {
      setError(e.message);
    }
  }

  const open = (type, item) => {
    setEditor({ type, item });
  };

  async function onSave(type, item, payload) {
    if (type === 'budget') {
      setProfile(await json('/me/budget', { method: 'PUT', body: payload }));
    } else if (type === 'paid') {
      await json('/subscriptions/' + item.id + '/paid', { method: 'POST', body: payload });
    } else {
      let path = type === 'expense' ? '/expenses' : '/subscriptions';
      await json(path + (item ? '/' + item.id : ''), { method: item ? 'PUT' : 'POST', body: payload });
    }
    notify('Saved successfully');
    try {
      await refresh();
    } catch (err) {
      setError('Record saved, but refresh failed: ' + err.message);
    }
  }

  async function remove(path, item) {
    if (!window.confirm('Delete "' + item.name + '" from HattaEx?')) return;
    try {
      await api('/' + path + '/' + item.id, { method: 'DELETE' });
      notify('Record deleted');
      await refresh();
    } catch (e) {
      setError(e.message);
    }
  }

  async function toggle(s) {
    const { name, amount, category, cycle, nextPayment, method, autoPay, active } = s;
    try {
      await json('/subscriptions/' + s.id, {
        method: 'PUT',
        body: { name, amount, category, cycle, nextPayment, method, autoPay, active: !active },
      });
      await refresh();
      notify(active ? 'Paused in tracker' : 'Resumed in tracker');
    } catch (e) {
      setError(e.message);
    }
  }

  if (initial) {
    return (
      <div className="loading">
        <img src="/hattaex-icon.svg" alt="HattaEx" />
        <span>Loading HattaEx workspace…</span>
      </div>
    );
  }

  if (!profile) {
    return (
      <Auth
        theme={theme}
        onToggleTheme={toggleTheme}
        onLogin={(p) => {
          setError('');
          setProfile(p);
        }}
      />
    );
  }

  const nav = [
    ['overview', 'Overview', LayoutDashboard],
    ['expenses', 'Expenses', Receipt],
    ['subscriptions', 'Subscriptions', RefreshCw],
    ['calendar', 'Payment calendar', CalendarDays],
    ['settings', 'Settings', Settings],
  ];

  const head = {
    overview: ['Financial overview', 'Cut unnecessary spending and stay on top of where your money goes.'],
    expenses: ['Expenses', 'Record, search, and export your everyday spending.'],
    subscriptions: ['Subscriptions', 'Manage recurring bills and track auto-pay renewals.'],
    calendar: ['Payment calendar', 'Preview when active recurring charges are scheduled.'],
    settings: ['Settings', 'Manage your account, appearance, budget, and privacy preferences.'],
  };

  return (
    <>
      <aside className="sidebar">
        <div className="sidebar-head">
          <Brand variant="dark" />
          <button
            type="button"
            className="mobile-theme-btn"
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
            onClick={toggleTheme}
          >
            {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
          </button>
        </div>

        <div className="navlabel">Workspace</div>
        <nav aria-label="Primary navigation">
          {nav.map(([key, label, Icon]) => (
            <button
              key={key}
              className={page === key ? 'active' : ''}
              aria-current={page === key ? 'page' : undefined}
              onClick={() => {
                setPage(key);
                setError('');
                window.scrollTo(0, 0);
              }}
            >
              <Icon />
              {label}
            </button>
          ))}
          <button className="mobile-logout" onClick={logout}>
            <LogOut />
            Sign out
          </button>
        </nav>

        <div className="sidebottom">
          <button
            type="button"
            className="sidebar-theme"
            onClick={toggleTheme}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
          >
            <span>
              {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
              Appearance
            </span>
            <span className="sidebar-theme-pill">{theme === 'dark' ? 'Dark' : 'Light'}</span>
          </button>

          <div className="profile">
            <div className="avatar">{profile.name[0]?.toUpperCase()}</div>
            <div className="profile-meta">
              <b>{profile.name}</b>
              <small>HattaEx Workspace</small>
            </div>
          </div>

          <button className="sidebar-signout" onClick={logout}>
            <LogOut size={15} /> Sign out
          </button>
        </div>
      </aside>

      <main>
        <header>
          <div>
            <div className="breadcrumb">
              <span>HattaEx</span>
              <span>/</span>
              <strong>{nav.find((x) => x[0] === page)[1]}</strong>
            </div>
            <h1>{head[page][0]}</h1>
            <p>{head[page][1]}</p>
          </div>
          <div className="head-actions">
            <div className="month-picker">
              <button
                type="button"
                aria-label="Previous month"
                className="icon"
                onClick={() => setMonth(shiftMonth(month, -1))}
              >
                <ChevronLeft size={16} />
              </button>
              <input
                type="month"
                aria-label="Select month"
                value={month}
                onChange={(e) => e.target.value && setMonth(e.target.value)}
              />
              <button
                type="button"
                aria-label="Next month"
                className="icon"
                onClick={() => setMonth(shiftMonth(month, 1))}
              >
                <ChevronRight size={16} />
              </button>
            </div>
            <button
              className="primary"
              onClick={() => open(page === 'calendar' || page === 'subscriptions' ? 'subscription' : 'expense')}
            >
              <Plus size={16} /> Add {page === 'calendar' || page === 'subscriptions' ? 'subscription' : 'expense'}
            </button>
          </div>
        </header>

        {error && (
          <div className="errorbox topnotice" role="alert">
            <span>{error}</span>
            <button className="icon" aria-label="Dismiss error" onClick={() => setError('')}>
              <X size={16} />
            </button>
          </div>
        )}

        {loading ? (
          <Empty Icon={RefreshCw}>Loading your financial records…</Empty>
        ) : page === 'overview' ? (
          <Overview {...{ expenses, subs, profile, month, setPage, open }} />
        ) : page === 'expenses' ? (
          <Expenses {...{ expenses, month, open, remove }} />
        ) : page === 'subscriptions' ? (
          <Subscriptions {...{ subs, payments, open, remove, toggle }} paid={(s) => open('paid', s)} />
        ) : page === 'calendar' ? (
          <Calendar {...{ subs, month }} />
        ) : (
          <div className="settings">
            <Panel title="Account" desc="Your signed-in HattaEx profile">
              <b>{profile.name}</b>
              <p>{profile.email}</p>
              <button className="secondary" onClick={logout}>
                <LogOut size={14} /> Sign out
              </button>
            </Panel>

            <Panel title="Appearance" desc="Choose your preferred workspace theme (saved in this browser)">
              <div className="theme-toggle-group" role="group" aria-label="Theme selection">
                <button
                  type="button"
                  className={theme === 'light' ? 'active' : ''}
                  aria-pressed={theme === 'light'}
                  onClick={() => updateTheme('light')}
                >
                  <Sun size={15} /> Light
                </button>
                <button
                  type="button"
                  className={theme === 'dark' ? 'active' : ''}
                  aria-pressed={theme === 'dark'}
                  onClick={() => updateTheme('dark')}
                >
                  <Moon size={15} /> Dark
                </button>
              </div>
            </Panel>

            <Panel
              title="Monthly budget"
              desc="Set a spending limit across months"
              action={
                <button className="secondary" onClick={() => open('budget')}>
                  Edit budget
                </button>
              }
            >
              <b>{profile.budget ? money(profile.budget) : 'Not set'}</b>
            </Panel>

            <Panel title="Export expenses" desc="Download CSV records for the selected month">
              <button
                className="secondary"
                onClick={() =>
                  downloadCSV(
                    expenses.filter((e) => e.expenseDate.startsWith(month)),
                    month
                  )
                }
              >
                <Download size={14} /> Export CSV ({month})
              </button>
            </Panel>

            <Panel
              title="Privacy & payments"
              desc="Your records are account-scoped in PostgreSQL. HattaEx does not connect to banks or verify, cancel, or charge payments."
            >
              <span className="status paid">Manual payment tracking</span>
            </Panel>

            <div className="settings-brand-footer">
              <Brand variant={theme === 'dark' ? 'dark' : 'light'} />
              <span className="muted">v1.0.0 · Personal Finance &amp; Subscription Management</span>
            </div>
          </div>
        )}
      </main>

      {editor && <Editor editor={editor} close={() => setEditor(null)} profile={profile} onSave={onSave} />}

      {message && (
        <div id="toast" role="status">
          <CheckCircle2 size={17} />
          <span>{message}</span>
        </div>
      )}
    </>
  );
}

createRoot(document.getElementById('root')).render(<App />);
