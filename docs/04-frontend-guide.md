# 04 — Frontend Guide (React + Vite)

All frontend code lives in `frontend/` and uses **React 19**, **Vite 7**, **Lucide icons**, and plain CSS (no extra state library or router needed).

---

## 1. `frontend/index.html`
Minimal HTML document containing:
- `<div id="root"></div>` — where React mounts the whole UI
- `<script type="module" src="/src/main.jsx"></script>` — entry file bundled by Vite

## 2. `frontend/vite.config.js`
- `@vitejs/plugin-react` enables JSX and Fast Refresh.
- `server.proxy` forwards `/api` and `/actuator` from `http://localhost:5173` to `http://localhost:8080`.

---

## 3. `frontend/src/main.jsx`

### Constants
- `categories` & `methods`: exact same lists enforced by `FinanceService.java`.
- `cycles`: `['WEEKLY', 'MONTHLY', 'QUARTERLY', 'YEARLY']`.
- `colors`: slice colors for the category donut chart.

### Helpers
- `dateKey`, `today`, `dateDisplay`, `monthName`, `moveDate`, `shiftMonth`: date formatting/math using `T12:00:00` to avoid UTC timezone off-by-one bugs.
- `money`: formats numbers as INR using `Intl.NumberFormat('en-IN', ...)`.
- `sum`, `titleCase`.
- `nextDate` & `schedule`: mirror the backend's renewal anchor logic so the calendar tab can project future renewals in the selected month.
- `monthly`: normalizes weekly (`× 52/12`), quarterly (`÷ 3`), and yearly (`÷ 12`) amounts into a monthly equivalent.
- `downloadCSV`: escapes spreadsheet formula characters (`=`, `+`, `-`, `@`) before triggering a browser CSV download.

### API Client (`api` and `json`)
- Keeps a module-level variable `let csrf = null`.
- For any non-`GET` request (`POST`, `PUT`, `DELETE`):
  1. If `csrf` is `null`, calls `GET /api/auth/csrf` with `credentials: 'same-origin'`.
  2. Attaches header `X-CSRF-TOKEN: <token>`.
  3. Sends JSON (or `application/x-www-form-urlencoded` when `form: true` for login).
- On error: clears `csrf` on `403`, reads JSON `message` if present, throws an `Error` with `error.status`.
- On `204` or empty `201`: returns `null`.
- `json(...)` calls `api(...)` and parses the response text as JSON.

### Components
| Component | Role |
|---|---|
| `Brand` | HX monogram SVG + `HattaEx` wordmark & tagline |
| `Auth` | Sign-in / Create account screen; toggles `mode` between `'login'` and `'register'` |
| `Field` | Reusable label + `<input>` or `<select>` |
| `Card` | Top KPI summary card |
| `Panel` | White bordered section container with title, description, optional action button |
| `Empty` | Dashed placeholder box for empty states |
| `Status` | Subscription badge (`Paused`, `Overdue`, `Due soon`, `Scheduled`) |
| `Item` | Row item used in Recent expenses, Upcoming payments, and Calendar list |
| `Overview` | Dashboard: 4 KPI cards, 6-month CSS bar chart, CSS `conic-gradient` donut chart, recent expenses, upcoming payments, budget progress |
| `Expenses` | Monthly expense table with search, category dropdown, CSV export, Edit/Delete |
| `Subscriptions` | Recurring table with search, Active/Paused filter, Mark paid, Edit, Pause/Resume, Delete + Payment history table below |
| `Calendar` | 7-column month grid showing projected renewals for each day |
| `Editor` | Shared modal dialog for `expense`, `subscription`, `budget`, and `paid` confirmation (supports Escape key and backdrop click to close) |
| `App` | Root component owning session (`profile`), active tab (`page`), selected `month`, data arrays (`expenses`, `subs`, `payments`), modal state (`editor`), toast (`message`), and `error` banner |

### React Data Lifecycle in `App`
1. **On mount**: `useEffect` calls `GET /api/me`. If `401`, user sees `<Auth />`. If `200`, `profile` is saved.
2. **After login**: `useEffect` watches `profile?.id`, calls `refresh()` which fetches `/api/expenses`, `/api/subscriptions`, and `/api/payments` in parallel using `Promise.all`.
3. **On save/delete/toggle**: sends mutation → shows toast → calls `refresh()` to pull fresh authoritative data from PostgreSQL.
4. **On logout**: calls `POST /api/auth/logout` → clears `csrf = null` and resets all React state arrays back to empty.

---

## 4. `frontend/src/styles.css`
Organized cleanly into sections:
1. CSS variables (`:root`) & global resets
2. Fixed dark sidebar navigation (`.sidebar`, `.brand`, `nav`)
3. Main layout & header (`main`, `header`, `.head-actions`)
4. Buttons & inputs (`.primary`, `.secondary`, `.danger`, `.icon`)
5. KPI cards & panels (`.cards`, `.card`, `.panel`, `.grid2`)
6. Bar chart & conic-gradient donut chart
7. Lists, status badges, toolbars, tables
8. Calendar grid, settings, modals, toast
9. Responsive media queries (`<= 1100px` tablet, `<= 720px` mobile)
10. Auth split-screen layout, alerts, and React overrides
