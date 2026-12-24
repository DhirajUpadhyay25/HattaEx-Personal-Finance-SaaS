# 03 — Backend Guide (Spring Boot / Java)

All backend source files live in `backend/src/main/java/com/moneydesk/`.  
This project uses **Spring Boot 3.5.16**, **Spring Security**, **Spring JDBC (`JdbcClient`)**, **Spring Session JDBC**, and **Flyway**. (It does **not** use JPA/Hibernate — SQL is written directly and parameterized to avoid SQL injection.)

---

## Configuration: `backend/src/main/resources/application.yml`
- `spring.config.import`: optionally reads `.env` (from project root `../.env` or current dir `.env`) so `mvn spring-boot:run` works locally without manual env setup. Real OS environment variables always override `.env` in production.
- `spring.datasource.*`: reads `DB_URL`, `DB_USER`, and `DB_PASSWORD`. Hikari pool max size is `10`.
- `spring.session.timeout: 30m` and `initialize-schema: never` (tables come from Flyway, not Spring auto-DDL).
- `spring.flyway.enabled: true`: runs/validates migrations on startup.
- `spring.jackson.deserialization.fail-on-unknown-properties: true`: rejects unexpected JSON fields with `400`.
- `server.servlet.session.cookie.*`:
  - `http-only: true` (JavaScript cannot read the cookie)
  - `same-site: lax` (protects against cross-site form attacks)
  - `secure: ${COOKIE_SECURE:true}` (defaults to HTTPS-only; `.env` sets `false` for local HTTP only)
- `management.endpoints.web.exposure.include: health` with `show-details: never`: exposes `/actuator/health` safely.

---

## File-by-File Walkthrough

### 1. `MoneyDeskApplication.java`
The entry point. `SpringApplication.run(...)` boots Tomcat on port `8080`, connects to PostgreSQL, runs Flyway, and wires all `@Configuration`, `@Component`, `@Service`, `@RestController`, and `@RestControllerAdvice` classes.

### 2. `Models.java`
Contains all Java `record` DTOs (data transfer objects) and the `Cycle` enum:
- **Inputs (validated via Jakarta Bean Validation `@NotBlank`, `@Email`, `@Size`, `@DecimalMin`, `@Digits`, `@NotNull`):**
  - `Register` — name, email, password (12–72 chars)
  - `Budget` — non-negative monetary amount
  - `ExpenseInput` — name, amount (`>= 0.01`), category, expenseDate, method
  - `SubscriptionInput` — name, amount, category, cycle, nextPayment, method, autoPay, active
  - `PaymentInput` — `scheduledDate`, `paidDate`
- **Outputs (returned as JSON):**
  - `Profile` — `id`, `name`, `email`, `budget` (never includes `password_hash`)
  - `Expense`, `Subscription`, `Payment`

### 3. `SecurityConfig.java`
Controls authentication, authorization, CSRF, and HTTP security headers:
- `throttleRegistration(...)`: disables servlet auto-registration of `AuthThrottle` because it is manually added inside the Security filter chain.
- `passwordEncoder()`: `BCryptPasswordEncoder(12)` (cost 12).
- `userDetailsService(JdbcClient)`: looks up `email` (lowercased/trimmed) and `password_hash` from `accounts`.
- `security(HttpSecurity, AuthThrottle)`:
  - Public routes: `/`, `/index.html`, `/assets/**`, `/favicon.ico`, `/actuator/health`, `/api/auth/csrf`, `/api/auth/register`, `/api/auth/login`.
  - Everything else requires authentication.
  - CSRF tokens live in the server-side HTTP session (`HttpSessionCsrfTokenRepository`).
  - `formLogin` handles `POST /api/auth/login` using form fields `email` + `password` → returns `204` on success, `401` on failure.
  - `logout` handles `POST /api/auth/logout` → invalidates DB session, clears cookies `SESSION` and `JSESSIONID`, returns `204`.
  - `exceptionHandling` returns `401` (not logged in) / `403` (CSRF/access denied) instead of HTML redirects.
  - Adds `Content-Security-Policy` and `Referrer-Policy: NO_REFERRER` headers.
  - Inserts `AuthThrottle` before `UsernamePasswordAuthenticationFilter`.

### 4. `AuthThrottle.java`
A simple per-instance rate limiter (`OncePerRequestFilter`):
- Applies only to `POST /api/auth/login` and `POST /api/auth/register`.
- Tracks attempts per IP address in a 60-second window (max `12` requests per minute → otherwise returns `429 Too Many Requests` with `Retry-After: 60`).
- Cleans expired windows and caps map size at `10,000` entries to protect memory.

### 5. `AuthController.java`
REST endpoints under `/api`:
| Endpoint | Purpose |
|---|---|
| `GET /api/auth/csrf` | Returns `{ token, headerName }` (`X-CSRF-TOKEN`) and starts/loads session |
| `POST /api/auth/register` | Calls `AccountService.register(...)`, returns `201 Created` |
| `GET /api/me` | Returns logged-in user's `Profile` using `Principal` |
| `PUT /api/me/budget` | Updates monthly budget and returns updated `Profile` |

### 6. `AccountService.java`
Database logic for accounts:
- `register(Register)`: checks UTF-8 byte length `<= 72` (BCrypt limit), lowercases email, hashes password with BCrypt, inserts row. Duplicate email catches `DuplicateKeyException` → `409 Conflict`.
- `profile(email)`: selects `id, name, email, budget` (no hash!).
- `budget(email, amount)`: updates `budget` and returns refreshed `Profile`.

### 7. `FinanceController.java`
Thin REST layer under `/api` that resolves the logged-in user's `UUID` (`owner(Principal)`) and forwards every request to `FinanceService`:
- Expenses: `GET /api/expenses` (optional `?month=YYYY-MM`), `POST /api/expenses`, `PUT /api/expenses/{id}`, `DELETE /api/expenses/{id}`
- Subscriptions: `GET /api/subscriptions`, `POST /api/subscriptions`, `PUT /api/subscriptions/{id}`, `DELETE /api/subscriptions/{id}`
- Renewals & History: `POST /api/subscriptions/{id}/paid`, `GET /api/payments`

### 8. `FinanceService.java`
All finance rules and SQL queries. **Every query includes `account_id = :owner`**, so one user can never view or modify another user's rows.
- `validate(...)`: enforces allow-lists for `category` and `method`, and year `2000–2100`.
- `check(int)`: throws `404 Not Found` if an `UPDATE`/`DELETE` affected `0` rows.
- `expenses(owner, month)`: fetches all expenses or a half-open month range `[YYYY-MM-01, next-month-01)`.
- `addExpense` / `updateExpense` / `deleteExpense`: standard CRUD.
- `subs` / `find(owner, id, lock)`: when `lock = true`, uses `SELECT ... FOR UPDATE` inside a transaction to prevent two simultaneous clicks from racing.
- `addSub`: saves `anchor_day = nextPayment.getDayOfMonth()`.
- `updateSub` (`@Transactional`): locks row; preserves existing `anchor_day` unless `nextPayment` itself changed.
- `nextDate(date, cycle, anchor)`: adds 1 week for `WEEKLY`, or 1/3/12 months and clamps day to `Math.min(anchor, monthLength)`.
- `markPaid` (`@Transactional`): atomically:
  1. Locks the subscription row (`FOR UPDATE`).
  2. Verifies `active == true` and `nextPayment == input.scheduledDate` (else `409 Conflict`).
  3. Rejects future `paidDate` (`400 Bad Request`).
  4. Inserts a matching expense.
  5. Inserts a row in `subscription_payments` (`UNIQUE(subscription_id, scheduled_date)`).
  6. Advances `subscriptions.next_payment` using `nextDate(...)`.
  If **any** step fails, PostgreSQL rolls back all changes automatically.

### 9. `Errors.java`
`@RestControllerAdvice` turning exceptions into predictable `{ "message": "..." }` JSON payloads:
- `ResponseStatusException` → same HTTP status + reason message
- `MethodArgumentNotValidException` → `400` + `"fields": [...]`
- `DataIntegrityViolationException` → `409` `"Record conflicts with existing data"`

### 10. `FinanceIntegrationTest.java`
5 automated tests using `MockMvc` (runs against H2 in PostgreSQL mode by default, or real PostgreSQL when `TEST_DB_*` env vars are provided):
1. `anonymousAndCsrf`
2. `registrationStoresHashAndLoginLogoutWorks`
3. `accountsAreIsolatedAndInputsValidated`
4. `recurringPaymentAtomicAndDuplicateRejected`
5. `endOfMonthAnchorRestored`
