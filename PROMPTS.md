# PROMPTS.md — SeatSync AI-Assisted Development Log

This file records the actual prompts, AI-generated outputs, observed issues, corrections, and Git commit status across the development of **SeatSync**. Uncommitted work and manual developer actions are marked as **Pending**.

---

## Pre-Phase Setup (Repository Initialization)

- **Date:** 2026-12-06
- **Summary of Work:** Initialized the Git repository, added initial `.gitignore`, root `package.json`, and removed `node_modules` from Git tracking.
- **Actual Git Commits:**
  - `16f7493` — `init: project scaffold`
  - `132d741` — `chore: ignore dependencies and add dev tools`
  - `9cbccf1` — `chore: remove node_modules from source control`

---

## Phase 1: Project Structure Setup

- **Date:** 2026-12-06 (`22:30 +05:30`)
- **Prompt Given to Antigravity:**
  > I want to build a student-friendly event booking application called SeatSync. Start by setting up the project structure. Requirements: React with Vite for frontend, Node.js and Express.js for backend, PostgreSQL + Prisma ORM, separate folders for routes, controllers, services, middleware, and database configuration, README.md, .gitignore, .env.example, and a simple health-check API.
- **Summary of AI-Generated Output:**
  - Created separate `backend/` (`src/config`, `controllers`, `services`, `routes`, `middleware`, `prisma/schema.prisma`) and `frontend/` (React + Vite) folder structures.
  - Added `/api/health` endpoint (`GET /api/health`), `.gitignore`, `.env.example` files, and `README.md`.
- **Problems / Issues Noticed:**
  - Leftover root `package.json` had mismatched `prisma@8.0.0-rc.40` and `@prisma/client@^7.10.1`. Replaced with clean separate `backend/` (`@prisma/client` / `prisma` v6) and `frontend/` packages.
  - `backend/.env` and PostgreSQL were not configured yet, so `prisma validate` required a shell `DATABASE_URL` and `/api/health` reported `database: "disconnected"`.
- **Corrections Made by Me:** *Pending manual review / PostgreSQL setup.*
- **Git Commit:** *Pending commit (suggested: `chore: set up SeatSync frontend and backend structure`)*

---

## Phase 2: Frontend User Interface (React + Vite)

- **Date:** 2026-12-06 (`22:35 +05:30`)
- **Prompt Given to Antigravity:**
  > Phase 2: Create the frontend user interface using React and Vite. Clean, modern, student-friendly event booking website with Home, Navbar, Events, Event Details, Login, Registration, and My Bookings pages using React Router and isolated sample preview data.
- **Summary of AI-Generated Output:**
  - Installed `react-router-dom` and built `Navbar`, `Footer`, `Layout`, `EventCard`, `BookingCard`, `PreviewBanner`, `HomePage`, `EventsPage`, `EventDetailsPage`, `MyBookingsPage`, `LoginPage`, `RegisterPage`, and `NotFoundPage` with responsive CSS and local SVG event banners.
- **Problems / Issues Noticed:**
  - Browser verification via Chrome DevTools could not connect (`DevToolsActivePort` missing / Chrome remote debugging disabled), so visual layout checks in a live Chrome window remain manual.
- **Corrections Made by Me:** *Pending manual browser visual check.*
- **Git Commit:** *Pending commit (suggested: `feat(frontend): create SeatSync UI pages and navigation`)*

---

## Phase 3: PostgreSQL Database & Prisma ORM Setup

- **Date:** 2026-12-06 (`23:14 +05:30`)
- **Prompt Given to Antigravity:**
  > Phase 3: Set up the PostgreSQL database using Prisma ORM. Create models for User, Event, SeatHold, and Booking with relationships, unique and check constraints, migration, seed script, and database connection error handling.
- **Summary of AI-Generated Output:**
  - Added `User`, `Event`, `SeatHold`, and `Booking` models and `SeatHoldStatus` / `BookingStatus` enums in `backend/prisma/schema.prisma`.
  - Generated `20261206180000_init/migration.sql` with SQL `CHECK` constraints (`capacity > 0`, `remainingSeats >= 0`, `remainingSeats <= capacity`, `quantity > 0`) and unique constraints (`User.email`, `Booking.seatHoldId`, `(Booking.userId, Booking.idempotencyKey)`).
  - Created `backend/prisma/seed.js` and Prisma error translation in `database.js` and `errorHandler.js`.
- **Problems / Issues Noticed:**
  - PostgreSQL and `backend/.env` were not present on the local machine, so `npx prisma migrate deploy` and `npm run prisma:seed` could not run against a live PostgreSQL server yet (`P1012`).
- **Corrections Made by Me:** *Pending PostgreSQL installation and `.env` configuration.*
- **Git Commit:** *Pending commit (suggested: `feat(db): add Prisma models, constraints, and seed script`)*

---

## Phase 4: User Registration and Login

- **Date:** 2026-12-06 (`23:22 +05:30`)
- **Prompt Given to Antigravity:**
  > Phase 4: Implement secure user registration and login (POST /api/auth/register, POST /api/auth/login, GET /api/auth/me) using bcrypt, JWT, authentication middleware, and frontend integration.
- **Summary of AI-Generated Output:**
  - Installed `bcryptjs` and `jsonwebtoken`; implemented `auth.service.js`, `auth.controller.js`, `auth.routes.js`, and `auth.middleware.js`.
  - Added `AuthContext.jsx` and wired `RegisterPage`, `LoginPage`, `Navbar`, and `HomePage` to the auth APIs with logout support.
  - Added 6 automated tests in `auth.test.js`.
- **Problems / Issues Noticed:**
  - `import.meta.env` needed optional chaining (`import.meta.env?.VITE_API_BASE_URL`) in `frontend/src/services/api.js` for non-Vite Node script compatibility.
  - Auth tests ran against mocked Prisma delegates because PostgreSQL was not connected.
- **Corrections Made by Me:** *Pending live DB verification.*
- **Git Commit:** *Pending commit (suggested: `feat(auth): implement bcrypt registration, JWT login, and UI session`)*

---

## Phase 5: Event Management

- **Date:** 2026-12-06 (`23:26 +05:30`)
- **Prompt Given to Antigravity:**
  > Phase 5: Implement Event Management (POST/GET/PUT/DELETE /api/events), role-based admin authorization, capacity consistency checks, and connect Events and Event Details pages to PostgreSQL.
- **Summary of AI-Generated Output:**
  - Added `UserRole` (`STUDENT`, `ADMIN`) to `schema.prisma` and migration `20261206190000_add_user_role`.
  - Implemented `event.service.js`, `event.controller.js`, `event.routes.js`, and `authorizeRoles("ADMIN")`.
  - Connected `EventsPage` and `EventDetailsPage` to `/api/events` and removed `sampleEvents.js`.
- **Problems / Issues Noticed:**
  - `auth.test.js` user stub needed `role` added after upgrading `authenticateToken` to read `role` from Prisma.
  - Live PostgreSQL persistence tests remain pending until PostgreSQL is configured.
- **Corrections Made by Me:** *Pending manual admin role promotion and live testing.*
- **Git Commit:** *Pending commit (suggested: `feat(events): add event CRUD APIs, RBAC, and live frontend listing`)*

---

## Phase 6: Seat Availability and Inventory Management

- **Date:** 2026-12-06 (`23:32 +05:30`)
- **Prompt Given to Antigravity:**
  > Phase 6: Implement Seat Availability and Inventory Management (GET /api/events/:id/availability) with transactional atomic conditional updates to prevent overselling, frontend availability updates, and PostgreSQL concurrency tests.
- **Summary of AI-Generated Output:**
  - Created `inventory.service.js` (`getEventAvailability`, `reserveSeatsInTransaction`, `releaseSeatsInTransaction`) using atomic `UPDATE "Event" ... WHERE "remainingSeats" >= quantity`.
  - Added `GET /api/events/:id/availability` and integrated live availability refresh and strict quantity validation into `EventDetailsPage`.
  - Added `inventory.test.js` and `inventory.pg.test.js`.
- **Problems / Issues Noticed:**
  - `inventory.pg.test.js` could not execute because PostgreSQL (`psql`, `docker`, `backend/.env`) is not installed/configured on this machine.
- **Corrections Made by Me:** *Pending PostgreSQL setup to run `inventory.pg.test.js`.*
- **Git Commit:** *Pending commit (suggested: `feat(inventory): add availability endpoint and atomic seat updates`)*

---

## Phase 7: Temporary Seat Holds with Expiration Time (TTL)

- **Date:** 2026-12-06 (`23:37 +05:30`)
- **Prompt Given to Antigravity:**
  > Phase 7: Implement Temporary Seat Holds with 10-minute TTL (POST /api/events/:id/holds), ACTIVE/CONFIRMED/EXPIRED/CANCELLED statuses, expiration worker and lazy expiration, ownership checks, countdown timer UI, and concurrency tests.
- **Summary of AI-Generated Output:**
  - Updated `SeatHoldStatus` (`RELEASED` → `CANCELLED`) with migration `20261206200000_seat_hold_cancelled_status`.
  - Created `hold.service.js`, `hold.controller.js`, `hold.routes.js`, and `holdExpiration.worker.js`.
  - Added Reserve Seats, live countdown timer, hold status, expiration sync, and Cancel Hold to `EventDetailsPage`.
- **Problems / Issues Noticed:**
  - Existing unit test suites (`events.test.js`, `inventory.test.js`) needed `prisma.$queryRaw` stubs after adding lazy expiration checks to event controllers.
  - `holds.pg.test.js` could not run without a live PostgreSQL database.
- **Corrections Made by Me:** *Pending PostgreSQL setup.*
- **Git Commit:** *Pending commit (suggested: `feat(holds): implement 10-minute TTL seat holds and expiration`)*

---

## Phase 8: Booking Confirmation and Idempotency

- **Date:** 2026-12-06 (`23:42 +05:30`)
- **Prompt Given to Antigravity:**
  > Phase 8: Implement Booking Confirmation and Idempotency (POST /api/holds/:holdId/confirm) using Idempotency-Key header, single transaction, no double seat deduction, frontend Confirm Booking button with key reuse, and concurrency tests.
- **Summary of AI-Generated Output:**
  - Created `booking.service.js` and `booking.controller.js` (`confirmSeatHold` with atomic `SeatHold` `ACTIVE -> CONFIRMED` update, `(userId, idempotencyKey)` lookup, and `P2002` recovery).
  - Connected `EventDetailsPage` to generate one stable `Idempotency-Key` per hold, reuse it on retries, and render the Booking Confirmed card.
- **Problems / Issues Noticed:**
  - `bookings.pg.test.js` could not run without a live PostgreSQL database.
- **Corrections Made by Me:** *Pending PostgreSQL setup.*
- **Git Commit:** *Pending commit (suggested: `feat(bookings): add idempotent booking confirmation`)*

---

## Phase 9: Booking Cancellation and Seat Release

- **Date:** 2026-12-06 (`23:50 +05:30`)
- **Prompt Given to Antigravity:**
  > Phase 9: Implement Booking Cancellation and Seat Release (POST /api/bookings/:bookingId/cancel), duplicate cancellation protection, ownership checks, My Bookings cancel UI with confirmation prompt, and tests.
- **Summary of AI-Generated Output:**
  - Added `cancelBooking` and `getUserBookings` in `booking.service.js` and `booking.routes.js`.
  - Replaced `sampleBookingsPreview.js` and connected `MyBookingsPage` and `BookingCard` with inline cancellation confirmation and live availability refresh.
- **Problems / Issues Noticed:**
  - Real PostgreSQL simultaneous cancellation tests remain pending until PostgreSQL is connected.
- **Corrections Made by Me:** *Pending PostgreSQL setup.*
- **Git Commit:** *Pending commit (suggested: `feat(bookings): add booking cancellation and safe seat release`)*

---

## Phase 10: My Bookings and Booking History

- **Date:** 2026-12-06 (`23:53 +05:30`)
- **Prompt Given to Antigravity:**
  > Phase 10: Implement My Bookings and Booking History (GET /api/bookings/my-bookings) with full booking fields, status & upcoming/past filtering, newest-first sorting, pagination, privacy enforcement, and tests.
- **Summary of AI-Generated Output:**
  - Added `GET /api/bookings/my-bookings` with `status` (`ALL`, `CONFIRMED`, `CANCELLED`), `timeframe` (`ALL`, `UPCOMING`, `PAST`), `ticketPrice`, and pagination.
  - Updated `MyBookingsPage` and `BookingCard` with filters, pagination, and full booking metadata.
- **Problems / Issues Noticed:**
  - In `bookings.test.js`, the mocked `$transaction` initially did not roll back array mutations when Test 13 threw `409`, which surfaced as a failure in Test 16; fixed by adding snapshot rollback in the mock `$transaction`.
- **Corrections Made by Me:** *Pending PostgreSQL setup.*
- **Git Commit:** *Pending commit (suggested: `feat(bookings): implement booking history filtering and pagination`)*

---

## Pre-Phase 11 Run Check

- **Date:** 2026-12-06 (`23:57 +05:30`)
- **Prompt Given to Antigravity:**
  > now, upto this I would like to run the code
- **Summary of AI-Generated Output:**
  - Checked local machine (`backend/.env` absent, port `5432` closed, no `psql`/`docker` installed) and provided setup instructions to install PostgreSQL via `winget` or use a hosted database, configure `backend/.env`, run migrations/seed, and start both servers.
- **Problems / Issues Noticed:** Local PostgreSQL was not installed yet.
- **Corrections Made by Me:** *Pending PostgreSQL installation.*

---

## Phase 11: Automatic Expired Hold Cleanup & Inventory Reconciliation

- **Date:** 2026-12-07 (`22:19 +05:30`)
- **Prompt Given to Antigravity:**
  > Phase 11: Implement Automatic Expired Hold Cleanup and Inventory Reconciliation with configurable scheduler, reconciliation formula, GET /api/admin/inventory/reconciliation, safe audited correction, logging, and tests.
- **Summary of AI-Generated Output:**
  - Added `InventoryAuditLog` model and migration `20261207000000_add_inventory_audit_log`.
  - Upgraded `holdExpiration.worker.js` with singleton scheduler guard, startup catch-up run, configurable `HOLD_CLEANUP_INTERVAL_MS`, and structured logging.
  - Created `reconciliation.service.js`, `admin.controller.js`, `admin.routes.js`, and `reconciliation.test.js` / `reconciliation.pg.test.js`.
- **Problems / Issues Noticed:**
  - Live PostgreSQL execution of `reconciliation.pg.test.js` remains pending until PostgreSQL is configured.
- **Corrections Made by Me:** *Pending PostgreSQL setup.*
- **Git Commit:** *Pending commit (suggested: `feat(inventory): add hold cleanup worker and admin reconciliation`)*

---

## Phase 12: Security Review, Error Handling, and Backend Testing

- **Date:** 2026-12-07 (`22:23 +05:30`)
- **Prompt Given to Antigravity:**
  > Phase 12: Perform a Complete Security Review, Error Handling Improvement, and Backend Testing (headers, rate limiting, CORS, error masking, strict validation, separated unit/integration tests, and docs).
- **Summary of AI-Generated Output:**
  - Installed `helmet` and `express-rate-limit`; added `rateLimiter.js`, `validators.js`, `HS256` JWT pinning, `16kb` JSON limit, strict CORS, and `NODE_ENV=production` error masking.
  - Separated `backend/tests/unit/` and `backend/tests/integration/` (`TEST_DATABASE_URL`) and added `security.test.js`.
- **Problems / Issues Noticed:**
  - `security.test.js` revealed `errorHandler.js` attached `stack` to `400` JSON syntax errors when `NODE_ENV` was unset; fixed to emit `stack` only for `5xx` errors in `development`.
  - `npm audit` reported `0` runtime/production vulnerabilities in backend and frontend, and `6` transitive advisories in backend `devDependencies` (`prisma`, `nodemon`).
  - `npm run test:integration` failed because `TEST_DATABASE_URL` is not configured yet.
- **Corrections Made by Me:** *Pending `TEST_DATABASE_URL` configuration.*
- **Git Commit:** *Pending commit (suggested: `chore(security): harden headers, rate limits, validation, and tests`)*

---

## Phase 13: Complete Frontend and Backend Integration Testing

- **Date:** 2026-12-07 (`22:31 +05:30`)
- **Prompt Given to Antigravity:**
  > Phase 13: Perform Complete Frontend and Backend Integration Testing across the 12-step booking workflow, hold expiration, error handling, responsiveness, and data consistency.
- **Summary of AI-Generated Output:**
  - Installed `vitest`, `@testing-library/react`, `@testing-library/jest-dom`, and `jsdom` in `frontend/`.
  - Added active hold hydration via `GET /api/holds`, immediate timer initialization, and graceful panel error handling in `EventDetailsPage.jsx`.
  - Created `frontend/src/tests/appWorkflow.test.jsx` (`3/3` passing against real Express backend) and `backend/tests/unit/workflow.test.js` / `backend/tests/integration/workflow.pg.test.js`.
- **Problems / Issues Noticed:**
  - Initial `appWorkflow.test.jsx` run hit duplicate `Logout` button / `10 seats` text ambiguity and caught a `00:00` initial-render timer flash before effect execution; fixed in `EventDetailsPage.jsx` and test queries.
  - Live Chrome screenshots could not be captured because Chrome/Edge remote debugging was unavailable; PostgreSQL integration tests remain pending.
- **Corrections Made by Me:** *Pending manual browser visual check and live PostgreSQL run.*
- **Git Commit:** *Pending commit (suggested: `test(e2e): add full-stack frontend and workflow integration tests`)*

---

## Phase 14: GitHub Repository, Commit History, README.md, and PROMPTS.md

- **Date:** 2026-12-07 (`22:39 +05:30`)
- **Prompt Given to Antigravity:**
  > Phase 14: Prepare GitHub Repository, Commit History, README.md, and PROMPTS.md without deleting existing history, fabricating entries, exposing secrets, or pushing without approval.
- **Summary of AI-Generated Output:**
  - Audited Git branch (`main`), remote (`origin`), `.gitignore`, and source files; removed unused `HealthStatus.jsx` and `PreviewBanner.jsx`.
  - Authored complete `README.md` (with architecture, schema, setup, security, testing, and API docs) and `PROMPTS.md`.
- **Problems / Issues Noticed:**
  - Commits and pushing to the private GitHub repository are intentionally left for user review and approval.
- **Corrections Made by Me:** *Pending user review, commits, and push.*
- **Git Commit:** *Pending commit (suggested: `docs: add comprehensive README.md and PROMPTS.md`)*
