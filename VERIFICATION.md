# Verification record (20 December 2026)

## Passed
- React/Vite production build. Production dependency audit returned zero advisories at the time of testing; this is not a comprehensive security audit.
- Java 21-compatible compilation and Spring Boot executable JAR packaging.
- Five integration tests passed against H2 in PostgreSQL mode.
- The same five integration tests passed against PostgreSQL 17.12: authentication and CSRF, password hashing and login/logout, account-level access isolation, validation, payment transaction and duplicate protection, and month-end schedule preservation.
- Actual HTTP smoke test on the packaged JAR backed by a fresh PostgreSQL instance: React index served; CSRF and registration; real authentication cookie and profile; expense persistence/read; logout invalidated the session.
- Tests ran with throwaway data in an isolated database. No financial records or passwords are included in the delivered files.

The execution environment has a Java 21 runtime but no javac, so the Java verification used Maven with a temporary Eclipse compiler configuration. The distributed pom uses normal JDK 21 javac and the Dockerfile uses a full JDK. One repeated PostgreSQL check failed after its isolated test database process had stopped; the successful independent PostgreSQL test and actual HTTP smoke test used running databases.

## Not verified / not included
- Docker Compose runtime and externally hosted HTTPS deployment (Docker is not available in the build environment).
- Full visual/browser walkthrough and independent security penetration test.
- Email verification, password recovery, push/email reminders, real banking integration, large-scale performance and commercial SaaS billing.
- Live source repository publication to the user's GitHub account.

The original private ChatGPT Site is a static prototype; it has not been converted to a JVM server.
