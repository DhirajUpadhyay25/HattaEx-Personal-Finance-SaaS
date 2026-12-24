<p align="center">
  <img src="frontend/public/hattaex-logo-light.svg" alt="HattaEx — Cut Expenses. Gain Control." width="320" />
</p>

# HattaEx — Personal Finance & Subscription Management SaaS

**Cut Expenses. Gain Control.**

HattaEx (**HX**) is a full-stack personal finance and subscription management SaaS platform built to help you eliminate unnecessary expenses, monitor monthly budgets, and track recurring subscriptions and manually confirmed auto-pay renewals. Built with React 19, Vite, Java 21, Spring Boot 3.5, Spring Security, and PostgreSQL.

- **Repository:** [DhirajUpadhyay25/HattaEx-Personal-Finance-SaaS](https://github.com/DhirajUpadhyay25/HattaEx-Personal-Finance-SaaS)
- **Modules:** `hattaex-backend` (`backend/`) · `hattaex-frontend` (`frontend/`)

## Brand Palette

| Role | Color | Hex |
|---|---|---|
| Accent | Emerald Green | `#24D69B` |
| Sidebar / Dark Brand | Deep Forest | `#102321` |
| Primary Action | Primary Green | `#0E8069` |
| Light Surface | Cloud White | `#F5F7FA` |
| Muted Text | Slate Gray | `#64748B` |
| Alerts / Over Budget | Alert Red | `#EF4444` |

Includes persistent **Light** and **Dark** theme modes with accessible contrast and `prefers-color-scheme` detection.

## Architecture

```mermaid
flowchart LR
  B[Browser: React 19 + Vite] -->|HTTPS / same-origin REST| S[Spring Boot controllers]
  S --> A[Spring Security / account sessions / CSRF]
  S --> F[Finance and account services]
  F -->|Parameterized SQL| D[(PostgreSQL)]
  A -->|JDBC session storage| D
  M[Flyway migrations] --> D
```

| Layer | Technology |
|---|---|
| UI | React 19, Vite 7, CSS Design System (Light/Dark), Lucide icons |
| API | Java 21, Spring Boot 3.5, Spring JDBC, Validation, Actuator |
| Security | Spring Security, BCrypt (cost 12), CSRF, HttpOnly server-side sessions, CSP headers |
| Persistence | PostgreSQL (existing `moneydesk` DB preserved), Flyway, Spring Session JDBC |
| Delivery | Docker multi-stage build, Docker Compose, Maven |

## Features

- **Secure authentication:** Registration, login, and logout with BCrypt password hashing, CSRF protection, HttpOnly sessions, auth throttling, and PostgreSQL-backed session expiry.
- **Strict account isolation:** Every expense, subscription, and payment query is scoped to the authenticated account.
- **Expense tracking & analytics:** Add, edit, delete, search, and filter expenses; 6-month spending trend bar chart, category donut chart, and formula-injection-safe CSV export (`hattaex-YYYY-MM.csv`).
- **Subscription & auto-pay tracker:** Weekly, monthly, quarterly, and annual billing cycles; active/paused status; due soon and overdue indicators; projected renewal calendar.
- **Transactional payment confirmation:** Confirm a real-world payment manually to atomically record the expense, log payment history, and advance the next due date while preserving end-of-month anchors and rejecting duplicates (`409 Conflict`).
- **Monthly budget tracking:** Account-specific spending limit with real-time progress bar and over-budget alerts.
- **Modern responsive UX:** Desktop, tablet, and mobile layouts with Deep Forest sidebar, reusable HX SVG brand assets, persistent Light/Dark mode, password visibility toggle, and accessible keyboard navigation.

## Run with Docker Compose (recommended)

Install Docker Desktop (or Docker Engine with Compose). From the project root:

```bash
cp .env.example .env
# Windows PowerShell: Copy-Item .env.example .env
# Edit .env and set a unique long random DB_PASSWORD (never commit .env).
docker compose up --build
```

Open `http://localhost:8080` and create an account (minimum 12-character password). No default user or sample financial records are seeded.

## Run frontend and backend separately (local development)

**Prerequisites:** Java 21+, Maven 3.9+, Node.js 22+, PostgreSQL.

1. Ensure PostgreSQL is running with a database (default name `moneydesk`, intentionally preserved for backward compatibility with existing records).
2. Configure `.env` in the project root (see `.env.example`):
   ```env
   DB_URL=jdbc:postgresql://localhost:5432/moneydesk
   DB_USER=<your-db-user>
   DB_PASSWORD=<your-db-password>
   COOKIE_SECURE=false
   ```
   Use `COOKIE_SECURE=false` for local HTTP only.
3. Start the backend from `backend/` (or pass `-f backend/pom.xml` from root):
   ```bash
   cd backend
   mvn spring-boot:run
   ```
   Flyway validates and manages the schema automatically.
4. Start the frontend from `frontend/`:
   ```bash
   cd frontend
   npm ci
   npm run dev
   ```
   Vite proxies `/api` and `/actuator` requests to `http://localhost:8080` so cookies and CSRF tokens remain same-origin.
5. **Production build:** Run `npm run build` in `frontend/`, copy `frontend/dist/*` into `backend/src/main/resources/static/`, and package with Maven (`mvn package`), or use the provided multi-stage `Dockerfile`.

## API endpoints

All endpoints except CSRF, registration, login, and health require an authenticated session. Fetch `GET /api/auth/csrf` and send its header/token for state-changing requests. Refresh the CSRF token after login and logout.

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/auth/csrf` | Fetch active CSRF token |
| POST | `/api/auth/register` | Create user account |
| POST | `/api/auth/login` | Authenticate (`form-urlencoded` email/password) |
| POST | `/api/auth/logout` | Invalidate server session |
| GET | `/api/me` | Fetch authenticated profile and budget |
| PUT | `/api/me/budget` | Update monthly budget |
| GET / POST | `/api/expenses` | List (optional `?month=YYYY-MM`) or create expenses |
| PUT / DELETE | `/api/expenses/{id}` | Edit or delete expense |
| GET / POST | `/api/subscriptions` | List or create subscriptions |
| PUT / DELETE | `/api/subscriptions/{id}` | Edit or delete subscription |
| POST | `/api/subscriptions/{id}/paid` | Atomically confirm renewal (`scheduledDate`, `paidDate`) |
| GET | `/api/payments` | List confirmed payment history |
| GET | `/actuator/health` | Liveness and database readiness |

## Preserved internal compatibility notes

To protect existing data, imports, and Flyway migration checksums during the MoneyDesk → HattaEx rebrand, the following internal identifiers were intentionally preserved:

- PostgreSQL database name & Docker volume: `moneydesk` / `moneydesk_data`
- Flyway migration file: `backend/src/main/resources/db/migration/V1__moneydesk.sql` (do not rename or edit after execution)
- Java package & Maven `groupId`: `com.moneydesk`

## Verification

```bash
# Frontend production build
cd frontend && npm run build

# Backend tests (H2 PostgreSQL compatibility mode by default)
cd ../backend && mvn test
```

You can override `TEST_DB_URL`, `TEST_DB_USER`, `TEST_DB_PASSWORD`, and `TEST_DB_DRIVER` to run integration tests against PostgreSQL directly.

## Deployment

Deploy with the root `Dockerfile` to any Docker-capable JVM host (such as Render, Railway, or a container platform) alongside a managed PostgreSQL database:

| Variable | Production value |
|---|---|
| `DB_URL` | JDBC PostgreSQL URL (include TLS params like `sslmode=require`) |
| `DB_USER` | Restricted database user |
| `DB_PASSWORD` | Provider secret (never committed) |
| `COOKIE_SECURE` | `true` |
| `PORT` | Assigned by host (default `8080`) |

Configure HTTPS, a health check on `/actuator/health`, automated backups, and restricted database access.

## Security & future roadmap

HattaEx is a production-oriented SaaS foundation. Before onboarding real external users at scale, plan to add verified email and password recovery, account deletion/full data export workflows, distributed rate limiting, pagination, monitoring/alerts, and independent security testing. AI-assisted spending insights and anomaly detection are planned future roadmap capabilities and are not yet implemented in this codebase.

---

**HattaEx** — *Cut Expenses. Gain Control.*
