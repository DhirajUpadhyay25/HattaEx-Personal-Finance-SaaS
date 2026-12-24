# 05 — End-to-End Request Flows

This guide traces how data actually moves from a browser click → React → Vite proxy → Spring Boot → PostgreSQL → back to the UI.

---

## Flow 1: Register & Sign In

```mermaid
sequenceDiagram
  participant U as Browser (Auth)
  participant V as Vite Proxy (:5173)
  participant S as Spring Security + AuthController
  participant A as AccountService
  participant DB as PostgreSQL

  U->>V: GET /api/auth/csrf
  V->>S: Forward request
  S->>DB: Save session + CSRF token (SPRING_SESSION)
  S-->>U: 200 { headerName: "X-CSRF-TOKEN", token } + Set-Cookie: SESSION

  U->>V: POST /api/auth/register (JSON + X-CSRF-TOKEN + SESSION)
  V->>S: Forward request (AuthThrottle checks <=12/min)
  S->>A: register(name, email, password)
  A->>DB: INSERT INTO accounts (BCrypt hash)
  S-->>U: 201 Created

  U->>V: POST /api/auth/login (form-urlencoded + X-CSRF-TOKEN + SESSION)
  V->>S: Forward request (AuthThrottle + BCrypt check)
  S->>DB: Load password_hash from accounts; store auth in SPRING_SESSION
  S-->>U: 204 No Content + Set-Cookie: SESSION
  Note over U: main.jsx clears csrf = null after login
  U->>V: GET /api/me (SESSION cookie)
  S-->>U: 200 Profile { id, name, email, budget }
```

---

## Flow 2: Loading the Dashboard

1. `App` sees `profile.id` is set.
2. React runs `Promise.all([json('/expenses'), json('/subscriptions'), json('/payments')])`.
3. Browser attaches the `SESSION` cookie automatically (`credentials: 'same-origin'`).
4. Spring Security loads the authenticated `Principal` from `SPRING_SESSION` in PostgreSQL.
5. `FinanceController` calls `owner(Principal)` → gets `account.id`.
6. `FinanceService` executes parameterized `SELECT ... WHERE account_id = :owner` queries.
7. JSON arrays return → React calls `setExpenses`, `setSubs`, `setPayments`.
8. `Overview` computes KPI totals, 6-month bars, donut chart, and budget bar right in memory for the selected `month`.

---

## Flow 3: Adding an Expense

1. User clicks **＋ Add expense** → `open('expense')` opens `<Editor />`.
2. User submits form → `Editor` converts `amount` to a number and calls `onSave('expense', undefined, payload)`.
3. `api('/expenses', { method: 'POST', body: payload })`:
   - Fetches a fresh `GET /api/auth/csrf` if `csrf === null` (for instance right after login).
   - Sends `POST /api/expenses` with `Content-Type: application/json`, `X-CSRF-TOKEN`, and `SESSION`.
4. Backend checks:
   - Session valid? (else `401`)
   - CSRF valid? (else `403`)
   - JSON fields match `ExpenseInput` and pass `@Valid`? (else `400` from `Errors.java`)
   - Category, method, and date valid in `FinanceService.validate`? (else `400`)
5. `FinanceService.addExpense` inserts into `expenses` with `account_id = owner` and returns `201 Created`.
6. React shows `"Saved successfully"` toast and runs `refresh()` so the UI always mirrors PostgreSQL.

---

## Flow 4: Confirming a Subscription Payment ("Mark paid")

This is the most important business transaction in the app:

```mermaid
sequenceDiagram
  participant U as React (Editor)
  participant C as FinanceController
  participant S as FinanceService (@Transactional)
  participant DB as PostgreSQL

  U->>C: POST /api/subscriptions/{id}/paid { scheduledDate, paidDate }
  C->>S: markPaid(owner, id, input)
  S->>DB: SELECT ... FROM subscriptions WHERE account_id=:owner AND id=:id FOR UPDATE
  Note over S,DB: Row is locked until commit/rollback
  S->>S: Verify active=true, nextPayment==scheduledDate, paidDate<=today
  S->>DB: INSERT INTO expenses (...)
  S->>DB: INSERT INTO subscription_payments (..., UNIQUE(subscription_id, scheduled_date))
  S->>DB: UPDATE subscriptions SET next_payment = nextDate(...)
  S-->>DB: COMMIT (all 3 writes succeed together)
  S-->>U: 200 Updated Subscription
```

If someone clicks **Mark paid** twice quickly, the second request waits on `FOR UPDATE`, sees the updated `next_payment`, and gets rejected cleanly with **`409 Conflict`** — no duplicate expense or payment record is ever created!

---

## Flow 5: Logout

1. User clicks **Sign out**.
2. Frontend sends `POST /api/auth/logout` with `X-CSRF-TOKEN` and `SESSION`.
3. Spring Security deletes the session from `SPRING_SESSION`, clears authentication, and expires `SESSION` / `JSESSIONID` cookies.
4. Frontend sets `csrf = null` and clears `profile`, `expenses`, `subs`, and `payments`.
5. `<App />` renders `<Auth />`. Any subsequent call to `/api/me` returns `401`.

---

## Where to Start When You Want to Add a Feature Later

- **Add a new field or table?** → Create `backend/src/main/resources/db/migration/V2__your_change.sql` (never edit `V1`), update `Models.java`, `FinanceService.java`, `FinanceController.java`, and then `frontend/src/main.jsx`.
- **Add a new category or payment method?** → Add it in **both** `FinanceService.java` (`CATEGORIES` / `METHODS`) and `frontend/src/main.jsx` (`categories` / `methods`).
- **Change API behavior or error text?** → `FinanceController.java`, `FinanceService.java`, or `Errors.java`.
- **Add a new page/tab?** → Add an entry in `nav` and `head` inside `App`, create a component in `main.jsx`, and add a branch in the render ternary inside `<main>`.
