# 01 — Project Overview

<!-- Project basics info : 
backend run : cd backend; mvn spring-boot:run
frontend run : npm run dev; and npm run build .


PostgreSQL : `psql -U postgres -d moneydesk -c "SELECT * FROM accounts;"` -->


HattaEx (formerly MoneyDesk) is a full-stack personal finance web app where each user has a private account to track:
- Everyday **expenses** (with search, category filter, monthly charts, and CSV export)
- **Monthly budget** limit and progress bar
- Recurring **subscriptions** (weekly, monthly, quarterly, yearly) and projected renewal calendar
- Manually confirmed **subscription payments** (stored in payment history and recorded as expenses)

---

## Folder Map

```text
moneydesk-saas/
├── .env                         # Your local DB credentials & COOKIE_SECURE=false (gitignored, never commit)
├── .env.example                 # Safe template showing which env var names are used
├── docker-compose.yml           # Optional Docker setup (app + PostgreSQL 17)
├── Dockerfile                   # Multi-stage build: builds React, copies into Spring Boot JAR
├── docs/                        # These learning guides (01 → 05)
├── backend/
│   ├── pom.xml                  # Java / Maven dependencies (Spring Boot 3.5.16, Flyway, PostgreSQL, etc.)
│   └── src/
│       ├── main/java/com/moneydesk/
│       │   ├── MoneyDeskApplication.java   # Starts Spring Boot (HattaEx backend)
│       │   ├── SecurityConfig.java         # Login, logout, CSRF, BCrypt, security headers
│       │   ├── AuthThrottle.java           # Rate limits login/register (12 tries / minute / IP)
│       │   ├── AuthController.java         # /api/auth/csrf, /api/auth/register, /api/me, /api/me/budget
│       │   ├── AccountService.java         # Account SQL (register, profile, budget)
│       │   ├── FinanceController.java      # /api/expenses, /api/subscriptions, /api/payments
│       │   ├── FinanceService.java         # Finance business rules, validation, SQL, transactions
│       │   ├── Models.java                 # Request/response Java records + Cycle enum
│       │   └── Errors.java                 # Converts exceptions into clean JSON error messages
│       ├── main/resources/
│       │   ├── application.yml             # App config (DB, Flyway, session cookie, port, actuator)
│       │   └── db/migration/
│       │       └── V1__moneydesk.sql       # Database schema (DO NOT EDIT after Flyway runs!)
│       └── test/java/com/moneydesk/
│           └── FinanceIntegrationTest.java # 5 integration tests (H2 or real PostgreSQL)
└── frontend/
    ├── index.html               # HTML shell with <div id="root">
    ├── vite.config.js           # Dev server + proxy (/api & /actuator → localhost:8080)
    ├── package.json             # npm scripts & packages (React 19, Vite 7, lucide-react)
    └── src/
        ├── main.jsx             # Entire React app: API client, helpers, auth screen, pages, modal
        └── styles.css           # All styling and responsive layout
```

---

## How the Pieces Talk to Each Other

```mermaid
flowchart LR
  Browser["Browser (React UI on :5173)"] -->|"fetch('/api/...')"| Vite["Vite Dev Proxy (:5173)"]
  Vite -->|"Forward /api and /actuator"| Boot["Spring Boot API (:8080)"]
  Boot --> Sec["Spring Security + CSRF + AuthThrottle"]
  Sec --> Ctrl["Controllers (AuthController / FinanceController)"]
  Ctrl --> Svc["Services (AccountService / FinanceService)"]
  Svc -->|"JdbcClient (parameterized SQL)"| PG[("PostgreSQL (moneydesk)")]
  Sec -->|"HTTP Session Storage"| PG
  Flyway["Flyway (on startup)"] -->|"Creates/validates schema"| PG
```

**Why the Vite proxy matters:**  
In development, React runs on port `5173` and Spring Boot runs on port `8080`. Because `vite.config.js` forwards `/api` and `/actuator` to `http://localhost:8080`, the browser thinks everything is on `http://localhost:5173`. That means:
- Session cookies and CSRF tokens work cleanly (`SameSite=Lax`, `credentials: 'same-origin'`).
- You do **not** need relaxed CORS rules.

In production (Docker / JAR), React is built into static files inside Spring Boot (`src/main/resources/static`), so one server serves both the UI and the API from the same origin.

---

## Reading Order

1. **01-project-overview.md** (this file) — big picture
2. **02-database-and-flyway.md** — every table, column, and constraint
3. **03-backend-guide.md** — every Java file and `application.yml`
4. **04-frontend-guide.md** — `index.html`, `vite.config.js`, `main.jsx`, and `styles.css`
5. **05-end-to-end-flows.md** — step-by-step traces from button click to PostgreSQL and back
