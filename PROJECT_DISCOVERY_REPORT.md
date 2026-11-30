# Project Discovery Report — Railway Express Tickets

**Project:** Full-stack railway ticket booking platform (portfolio / production-style)
**Date:** 2026-11-30
**Status:** Discovery — awaiting approval of decisions in Section 8
**Constraint:** No application code written in this phase. Simulated train inventory. Sandbox payments only. No official railway APIs.

---

## 1. Main Problem & Business Objectives

### 1.1 Problem Statement
Passengers and operators lack a unified, modern, end-to-end digital channel for discovering trains, reserving seats, paying, and managing bookings. Existing operator portals are fragmented, dated, and tightly coupled to legacy back-office systems. There is no single source of truth for inventory, pricing, and booking state, and no auditable payment trail.

### 1.2 Business Objectives
1. **Digitize the booking journey** end-to-end (search → seat selection → payment → e-ticket → cancellation/refund) with sub-3-second perceived latency on search.
2. **Centralize inventory & pricing** behind a single API so multiple front-ends (web, mobile, kiosk) can share one source of truth.
3. **Guarantee booking integrity** — no double-booking of seats, no oversell, consistent state across payment and inventory.
4. **Enable revenue operations** — pricing rules, discounts, taxes, refunds, cancellations, and basic revenue reporting.
5. **Demonstrate production-grade engineering** — auth, RBAC, observability, testing, CI/CD, and documented architecture suitable for a portfolio.
6. **Remain fully self-contained** — all train data simulated; payments via sandbox providers; no dependency on external railway authorities.

### 1.3 Success Criteria (portfolio-grade)
- A guest can search, select seats, pay in sandbox, and receive a downloadable e-ticket PDF.
- An admin can manage trains, routes, schedules, fares, and view bookings.
- Concurrency test: two simultaneous bookings for the same seat result in exactly one success.
- 80%+ unit/integration test coverage on domain logic; E2E happy path automated.
- Deployable via Docker Compose with one command.

---

## 2. Target Users & Responsibilities

| Persona | Description | Key Responsibilities | Permissions |
|---|---|---|---|
| **Guest Passenger** | Unauthenticated visitor | Search trains, view schedules/fares, create account | Read-only search |
| **Registered Passenger** | Authenticated user | Book tickets, select seats, pay (sandbox), view/cancel bookings, download e-tickets, manage profile | Own bookings CRUD (limited) |
| **Station/Counter Agent** (optional) | Staff at a counter | Book on behalf of walk-in passengers, print tickets | Create bookings for others; no admin config |
| **Operations Admin** | Back-office operator | Manage trains, routes, stations, schedules, coaches, seats, fares, discounts, taxes | Full CRUD on catalog & pricing; read all bookings |
| **Finance Admin** | Finance role | View payments, refunds, reconciliation reports, export CSV | Read payments; approve refunds above threshold |
| **Super Admin** | Platform owner | User/role management, system config, audit log access, feature flags | Everything |
| **System (automated)** | Background jobs | Expire unpaid reservations, send notifications, reconcile payments, generate reports | Service account |

### 2.1 User Journeys (primary)
- **J1 Search & Book:** Home → search (origin, destination, date, class) → results → seat map → passenger details → payment (sandbox) → confirmation + e-ticket.
- **J2 Manage Booking:** My bookings → view → cancel → refund status.
- **J3 Admin Catalog:** Login → trains → add/edit schedule → set fares → publish.
- **J4 Refund/Dispute:** Failed payment → retry; expired reservation → auto-release seat.

---

## 3. Core Application Modules

### 3.1 Frontend (Web)
- **Marketing/Landing** — hero search widget, promotions.
- **Search & Results** — filters (class, time, price), sorting, availability badges.
- **Seat Selection** — interactive coach/seat map with availability states.
- **Checkout** — passenger details, fare breakdown, coupon, payment (sandbox gateway).
- **Booking Confirmation / E-ticket** — QR code, PDF download, email link.
- **My Bookings** — list, detail, cancel, refund tracking.
- **Auth** — register, login, password reset, profile.
- **Admin Console** — catalog CRUD, pricing, users/roles, bookings overview, reports, audit log.
- **Notifications center** — in-app toasts + email status.

### 3.2 Backend API
- **Identity & Access** — JWT/OAuth2, RBAC, session management, MFA (optional).
- **Catalog Service** — stations, routes, trains, coaches, seats, schedules.
- **Inventory Service** — seat availability, reservations with TTL, hold/release, concurrency control.
- **Pricing Service** — fare rules, class multipliers, dynamic-ish (rule-based) pricing, taxes, discounts/coupons.
- **Booking Service** — booking lifecycle state machine, passenger details, PNR generation.
- **Payment Service** — sandbox gateway abstraction, payment intents, webhooks, refunds.
- **Ticketing Service** — e-ticket generation (PDF + QR), validation endpoint.
- **Notification Service** — email (sandbox/SMTP), SMS (optional), in-app.
- **Reporting Service** — revenue, occupancy, cancellations, exports.
- **Admin/Audit Service** — audit log, feature flags, config.

### 3.3 Data & Infrastructure
- **Relational DB** (PostgreSQL) — transactional core.
- **Cache/Queue** (Redis) — seat locks, sessions, rate limiting, job queue.
- **Object Storage** (S3-compatible / MinIO) — PDFs, assets.
- **Message Queue** (BullMQ/Redis or RabbitMQ) — async jobs (email, expiry, reconciliation).
- **Observability** — structured logs, metrics, tracing (OpenTelemetry), error tracking.
- **CI/CD** — lint, test, build, deploy.

### 3.4 Cross-cutting
- Validation (Zod/Pydantic), error handling, i18n, accessibility, responsive design, rate limiting, idempotency keys, audit logging.

---

## 4. Project Scope & Boundaries

### 4.1 In Scope (v1)
- Web application (responsive) for passengers + admin console.
- Simulated train inventory seeded via admin tools / fixtures.
- Sandbox payments (Stripe test mode or a mock gateway).
- Seat selection with coach layout and availability.
- Booking lifecycle: hold → pay → confirm → cancel → refund (sandbox).
- E-ticket PDF with QR; validation endpoint.
- RBAC with 4–5 roles.
- Docker Compose local + single-cloud deploy (e.g., Render/Fly/Railway).
- Automated tests: unit, integration, E2E happy path.
- Documentation: README, architecture, API (OpenAPI), runbook.

### 4.2 Out of Scope (v1) — explicitly
- Real railway/GDS integration (IRCTC/Amadeus/etc.).
- Production payment processing / PCI scope beyond sandbox.
- Native mobile apps (responsive web only).
- Real-time GPS train tracking.
- Multi-currency / multi-language (beyond en + optional bn).
- Loyalty/rewards program.
- Dynamic demand-based pricing (rule-based only).
- Offline/POS terminal integration.
- Advanced fraud detection beyond basic rate limiting.

### 4.3 Boundaries & Non-goals
- No promise of real seat availability accuracy (simulated).
- No SLA commitments; best-effort uptime.
- No PII beyond what booking requires; no Aadhaar/passport verification.

---

## 5. Technical & Business Assumptions

### 5.1 Technical Assumptions
- **Stack (proposed, pending approval):** Next.js (App Router) + TypeScript frontend; Node.js/NestJS or Express + TypeScript backend; PostgreSQL; Redis; Prisma/Drizzle ORM; Tailwind + shadcn/ui; Stripe test mode (or mock); MinIO/S3; BullMQ; Docker Compose; GitHub Actions.
- Train inventory is **seeded/simulated**; schedules are static or admin-editable; no external feed.
- Seat maps are **configurable per coach type** (e.g., Sleeper, AC, General) with a JSON layout.
- Concurrency control via **Redis distributed locks + DB unique constraints + optimistic locking** on seat availability.
- Payment webhooks are **sandbox**; idempotency keys prevent duplicate charges.
- Auth via **email+password + JWT** (access/refresh); OAuth (Google) optional.
- Email via **sandbox SMTP** (Mailpit/Mailhog) in dev; transactional provider in prod (Resend/SendGrid test).
- Single region deployment; horizontal scaling not required for v1.
- Browser support: last 2 versions of Chrome/Edge/Safari/Firefox.

### 5.2 Business Assumptions
- Currency: single (e.g., BDT or USD) — to be decided.
- Tax/VAT applied as a flat configurable rate.
- Refund policy: full refund if cancelled >24h before departure; 50% within 24h; none after departure (configurable).
- Booking hold TTL: 10 minutes unpaid → auto-release.
- Max 6 passengers per booking.
- Guest checkout not allowed for v1 (account required) — or allowed? (decision).
- Ticket validity: QR scannable; validation endpoint returns status.
- No overbooking strategy; strict seat-level inventory.

---

## 6. Major Risks & Unknowns

### 6.1 Technical Risks
| Risk | Impact | Mitigation |
|---|---|---|
| Race conditions on seat booking | High (double-booking) | Redis locks + DB constraints + integration tests |
| Payment/inventory inconsistency | High | Saga/outbox pattern; idempotency; reconciliation job |
| Sandbox webhook reliability | Medium | Retry + manual reconcile admin tool |
| Seat map complexity | Medium | Start with 2–3 coach templates; JSON layout |
| PDF/QR generation performance | Low-Med | Async generation; cache |
| Scope creep | High | Strict v1 boundary; backlog for v2 |

### 6.2 Business/Domain Unknowns
- Exact refund/cancellation policy and fare rules (need product decision).
- Whether guest checkout is allowed.
- Multi-language (Bangla) priority.
- Whether counter-agent role is needed in v1.
- Pricing: fixed fares vs. class-based vs. distance-based.
- Data retention / GDPR-style requirements (none assumed for portfolio, but document).
- Whether to simulate multiple operators or a single railway.

### 6.3 Open Questions
1. Single railway brand or multi-operator marketplace?
2. Auth provider: build own or use Clerk/Auth0/Supabase?
3. Payment sandbox: Stripe test vs. mock gateway?
4. ORM: Prisma vs. Drizzle?
5. Monorepo vs. separate repos?
6. Deployment target and budget?
7. Test coverage threshold?

---

## 7. Proposed Delivery Phases (high level)
- **Phase 0 (Discovery & Design)** — this report, ADRs, data model, wireframes. (1–2 weeks)
- **Phase 1 (Foundation)** — repo setup, auth, catalog CRUD, DB migrations, CI. (2 weeks)
- **Phase 2 (Search & Inventory)** — search, seat maps, hold/release, concurrency. (2 weeks)
- **Phase 3 (Booking & Payment)** — checkout, sandbox payment, booking state machine, e-ticket. (2 weeks)
- **Phase 4 (Admin & Reporting)** — admin console, refunds, reports, audit. (1–2 weeks)
- **Phase 5 (Hardening)** — tests, observability, docs, deploy. (1–2 weeks)

Total estimate: 8–11 weeks part-time.

---

## 8. Decisions Requiring Approval

Please approve or adjust each. Defaults are my recommendations.

### D1. Tech Stack
- **Frontend:** Next.js 15 (App Router) + TypeScript + Tailwind + shadcn/ui
- **Backend:** NestJS (TypeScript) with modular monolith
- **DB:** PostgreSQL 16 + Prisma
- **Cache/Queue:** Redis + BullMQ
- **Storage:** MinIO (dev) / S3 (prod)
- **Payments:** Stripe Test Mode (sandbox)
- **Email:** Mailpit (dev) / Resend (prod, test keys)
- **Deploy:** Docker Compose (local) + Render/Fly (prod)
- **Decision:** Approve stack as proposed, or specify alternatives.

### D2. Architecture Style
- Modular monolith (single deployable) vs. microservices.
- **Recommendation:** Modular monolith for v1 (simpler ops, portfolio-friendly). Approve?

### D3. Repository Layout
- Monorepo (pnpm workspaces: apps/web, apps/api, packages/shared) vs. separate repos.
- **Recommendation:** Monorepo. Approve?

### D4. Auth Strategy
- Own JWT auth (email+password) vs. managed provider (Clerk/Supabase Auth).
- **Recommendation:** Own JWT for learning/portfolio value; OAuth Google optional. Approve?

### D5. Payment Provider
- Stripe Test Mode vs. a fully mock in-process gateway.
- **Recommendation:** Stripe Test Mode (realistic webhooks). Approve?

### D6. Currency & Locale
- Single currency and language for v1. Which? (e.g., BDT + English, or USD + English)
- **Recommendation:** USD + English for portability; add bn later. Approve/adjust.

### D7. Guest Checkout
- Allow booking without account vs. account required.
- **Recommendation:** Account required for v1 (simplifies identity/booking ownership). Approve?

### D8. Roles in v1
- Passenger, Admin (super), Finance (read). Drop counter-agent?
- **Recommendation:** Drop counter-agent from v1; add in v2. Approve?

### D9. Refund Policy
- Full >24h, 50% within 24h, none after departure. Adjustable?
- **Recommendation:** Configurable via admin settings with these defaults. Approve?

### D10. Seat Selection Model
- Visual seat map with coach layouts vs. simple "choose class + auto-assign best seat".
- **Recommendation:** Visual seat map (portfolio showcase value) for 2 coach templates. Approve?

### D11. E-ticket Format
- PDF with QR + email link; validation endpoint public.
- **Recommendation:** As above. Approve?

### D12. Testing Threshold
- 80% coverage on domain logic + E2E happy path + concurrency test.
- **Recommendation:** As above. Approve?

### D13. Deployment Target
- Render vs. Fly.io vs. Railway vs. self-hosted VPS.
- **Recommendation:** Render (simple) or Fly (more control). Approve?

### D14. Scope of Admin
- Full catalog CRUD + bookings overview + reports + audit log in v1?
- **Recommendation:** Yes, but reports limited to revenue/occupancy/cancellations. Approve?

### D15. Data Seeding
- Provide a rich seed dataset (stations, routes, trains, schedules) for demo.
- **Recommendation:** Yes, seed ~5 routes, 10 trains, 30 days of schedules. Approve?

---

## 9. Next Steps After Approval
1. Finalize ADRs for approved decisions.
2. Produce domain data model (ERD) and API contract (OpenAPI draft).
3. Create wireframes for J1–J3.
4. Scaffold monorepo + CI skeleton.
5. Begin Phase 1.

---
*End of report.*
