# Milestones — Railway Express Tickets

Status: planning artifact. It follows `docs/planning/dependency_map.md` and the design documents it cites. The client and server scaffolds exist; MS-02 is **In Progress**, and MS-03 through MS-09 are **Not Started**.

A milestone is a verifiable achievement with a demo and an exit test. “Completed” means the exit test passed, not that the code was written.

---

## 1. Milestone rules

1. A milestone is complete only when its **completion criteria** are demonstrably true in a running environment.
2. Dependencies follow the module graph in `docs/planning/dependency_map.md`; a milestone cannot skip a hard predecessor.
3. Every milestone carries its own unit, integration, and manual verification. Final QA is additional, not a substitute.
4. A milestone that cannot be demonstrated to a reviewer is not complete, even if all tasks are marked done.
5. Open decisions that block a milestone are listed in `docs/planning/dependency_map.md` §12; they are resolved at MS-01 or explicitly deferred with an owner.

---

## 2. Milestone map

| ID | Title | Gate(s) | Epics | Modules | Verifiable outcome |
|---|---|---|---|---|---|
| MS-01 | Requirements and Architecture Approval | G0 | EP-01 | — | Scope, design, and blocking decisions are approved |
| MS-02 | Project Foundation | G1 | EP-02 | M0–M3, M19 partial | API and client skeletons run; Mongo transactions and indexes work |
| MS-03 | Authentication | G2 | EP-03 | M4–M5, M19 partial | A user can register, sign in, obtain a JWT, and be role-gated |
| MS-04 | Railway Data and Search | G3–G4 and the read side of G5 | EP-04, EP-05 | M6–M8, M9 read side | Seeded schedules are searchable with segment-aware availability |
| MS-05 | Booking and Seat Allocation | G5–G6 | EP-06, EP-07 | M9–M11, M21 partial | A passenger can hold seats and create a booking; concurrency is safe |
| MS-06 | SSLCommerz Payment Integration | G7–G9 | EP-08, EP-09 | M12–M15, M21–M22 partial | A sandbox payment confirms a booking exactly once; anomalies refund |
| MS-07 | Complete Customer Booking Journey | G10 and the customer part of G12 | EP-10 | M16–M17, M20–M22 | Search → seat → pay → e-ticket → cancel works end to end |
| MS-08 | Admin Functionality | G11 and the admin part of G12 | EP-11, EP-12 | M18, M23 | Admin and Operator can perform every documented operation |
| MS-09 | QA and Deployment Readiness | G13 | EP-13 | All | Acceptance criteria pass on a staging deployment |

---

## 3. Epic index

Epic objectives and exit criteria are in `docs/planning/epics.md`.

| Epic | Title | Milestone | Primary modules |
|---|---|---|---|
| EP-01 | Planning and Architecture Approval | MS-01 | — |
| EP-02 | Platform Foundation | MS-02 | M0–M3, M19 |
| EP-03 | Authentication and Authorization | MS-03 | M4–M5, M19 |
| EP-04 | Railway Catalog and Schedules | MS-04 | M6–M7 |
| EP-05 | Search and Availability | MS-04 | M8, M9 read side |
| EP-06 | Seat Inventory and Expiration | MS-05 | M9–M10 |
| EP-07 | Booking Lifecycle | MS-05 | M11, M21 |
| EP-08 | Payment Records and Checkout | MS-06 | M12–M13, M21 |
| EP-09 | IPN, Validation, and Confirmation | MS-06 | M14–M15, M22 |
| EP-10 | Tickets, Confirmation, and Customer Bookings | MS-07 | M16–M17, M20–M22 |
| EP-11 | Admin Backend Operations | MS-08 | M18 |
| EP-12 | Admin Console and Operator | MS-08 | M23 |
| EP-13 | QA, Security, and Deployment | MS-09 | All |

---

## 4. Milestone details

### MS-01 — Requirements and Architecture Approval

**Objective:** Freeze the v1 scope and technical design so implementation can start without unresolved blocking decisions.

**Included epics:** EP-01.

**Deliverables:**

- Approved `docs/PRD.md`, `docs/business-rules.md`, and `docs/workflows.md`.
- Approved `docs/architecture.md`, `docs/database-design.md`, and `docs/SCHEMA.md`.
- Approved `docs/api-specification.md` with the payment endpoints at `/api/payments/*`.
- Approved `docs/planning/dependency_map.md`, this milestone plan, the timeline, and the task breakdown.
- Decision record for the blocking verification items: Better Auth model mapping, duplicate `tran_id` retry, refund API access, gateway return cookies, cron strategy.
- Resolution of the role-model conflict (BR36/BR38 vs the three-role model) and the local-setup conflict (PRD Docker Compose vs architecture Vercel/npm).

**Dependencies:** None. This is the entry milestone.

**Definition of Done:**

- [ ] Every document listed above is reviewed and its supersessions are accepted.
- [ ] Each blocking verification item is either answered or deferred with an owner and a target milestone.
- [ ] Roles are frozen as `passenger`, `admin`, `operator`, or an approved change is recorded.
- [ ] The Docker Compose question in PRD NFR4/AC9 is resolved or AC9 is formally amended.
- [ ] No document contains an unresolved `TODO`/`TBD` that changes an endpoint, schema, or status transition.
- [ ] The milestone/timeline/task IDs are consistent across the three planning documents.

**Testing requirements:**

- Document review checklist signed by the reviewer.
- Traceability check: every functional requirement (FR1–FR12) and business rule (BR1–BR39) maps to an API endpoint, collection, or test.
- Structural checks on the docs: balanced code fences, consistent tables, valid Mermaid references.

**Completion criteria:**

- An approval record exists.
- Zero blocking open items remain; deferred items have an owner and a milestone.
- MS-02 can start without a design decision being made during implementation.

---

### MS-02 — Project Foundation

**Objective:** Stand up a runnable API and client skeleton with validated configuration, a working MongoDB transaction path, idempotent indexes, shared libraries, and a health check.

**Included epics:** EP-02.

**Deliverables:**

- `server/index.js` exporting the Express app, with `app.listen` only outside Vercel.
- `server/app.js` with the documented middleware order.
- `server/config/env.js` with startup validation and sandbox/live selection.
- `server/db/mongo.js` with top-level await, collection handles, and `withTransaction`.
- `server/db/indexes.js` with an idempotent index creation run.
- `server/lib/` money/paisa, PNR, idempotency, error envelope, and redacted logging helpers.
- `GET /health` returning process and Mongo status.
- `client/` Next.js 15 + TypeScript + Tailwind + shadcn/ui scaffold with an API client and error handling.
- CI skeleton that runs lint, unit tests, and a build.

**Dependencies:** MS-01.

**Definition of Done:**

- [ ] A local single-node replica set is documented and a transaction commits and aborts correctly.
- [ ] `GET /health` returns `200` with Mongo `ok`; it returns `503` when Mongo is unreachable.
- [ ] Running the index script twice creates no duplicate indexes.
- [ ] Money helpers convert to integer paisa without float drift; PNR generation matches `^[0-9A-HJKMNP-TV-Z]{8}$`.
- [ ] The error envelope matches `api-specification` §4.2 and includes a request id.
- [ ] `client` builds and can call `/health`.
- [ ] CI is green on the default branch.

**Testing requirements:**

- Unit tests: env validation, paisa conversion, PNR regex and collision retry, canonical idempotency hash, error serialization.
- Integration tests: Mongo ping, transaction commit, transaction abort, transaction retry on a transient error.
- Manual check: missing `SSLCOMMERZ_STORE_ID` in payment mode fails startup.
- Build check: `client` production build.

**Completion criteria:**

- G1 exit criteria are met.
- A reviewer can start both apps locally and see a healthy API and a rendered client shell.
- Authentication work can start without new infrastructure.

---

### MS-03 — Authentication

**Objective:** A person can register, sign in, obtain a short-lived JWT, call a protected endpoint, and be denied when the token or role is insufficient.

**Included epics:** EP-03.

**Deliverables:**

- Better Auth instance with the Mongo adapter and JWT plugin.
- Model mapping for `users`, `sessions`, `accounts`, `verifications`, and `jwks`; `role` is server-owned.
- `/api/auth/*` mounted before `express.json()`.
- JWT/JWKS verification middleware with session-collection fallback.
- RBAC middleware with admin role re-read and Operator scope.
- `GET /api/v1/me`.
- Login and register pages; auth client that keeps the JWT in memory.
- Auth tests for sign-up, sign-in, sign-out, token, JWKS, 401, 403, and expired tokens.

**Dependencies:** MS-02.

**Definition of Done:**

- [ ] `POST /api/auth/sign-up/email`, `sign-in/email`, `sign-out`, `GET /get-session`, `GET /token`, and `GET /jwks` work.
- [ ] A valid Bearer JWT reaches a protected route; an expired or malformed token returns `401 UNAUTHENTICATED`.
- [ ] A demoted admin’s stale token cannot complete an admin mutation (`403 ROLE_CHANGED`).
- [ ] Operator can call only the ticket-validation scope.
- [ ] The client stores the JWT in memory only and clears it on 401.
- [ ] The Next rewrite preserves the Better Auth session cookie in preview/staging.

**Testing requirements:**

- Integration tests for every Better Auth endpoint used by the client.
- JWT tests: valid, expired, wrong `aud`, wrong `iss`, unknown `kid`, JWKS unavailable → session fallback.
- RBAC tests: passenger, admin, operator, demoted admin, missing token.
- Frontend tests: login form, register form, 401 redirect, token refresh via `/api/auth/token`.
- Manual cookie check through the Next rewrite.

**Completion criteria:**

- G2 exit criteria are met.
- A reviewer can register, sign in, view `/api/v1/me`, and be blocked from an admin route with a passenger token.
- The auth contract is stable enough for search and booking work to depend on it.

---

### MS-04 — Railway Data and Search

**Objective:** An admin can create the railway catalog and a schedule; a public visitor can search that schedule and see segment-aware availability from seeded inventory.

**Included epics:** EP-04, EP-05.

**Deliverables:**

- Admin APIs for stations, trains, coaches, seats, routes, and schedules.
- `routes.pairs` generation and validation.
- Schedule creation with BR3/BR4 checks and `fareByClass`.
- Schedule publish, repair, and inventory seeding (one `seat_inventory` document per seat).
- `GET /api/v1/stations`, `/schedules`, `/schedules/:id`, `/schedules/:id/seats`.
- Seed data for at least two coach templates and one route.
- Search widget, results list, and journey detail page.

**Dependencies:** MS-02, MS-03 (admin HTTP routes). The catalog data layer can start during MS-03 once MS-02 is stable.

**Definition of Done:**

- [ ] A route with at least two ordered stops produces correct `pairs` for every ordered station pair.
- [ ] Schedule creation rejects a past date, a cancelled train, and an overlapping same-train schedule.
- [ ] Publish creates exactly one `seat_inventory` document per seat; a second publish creates none.
- [ ] Search resolves the station pair, finds scheduled trips, and returns fares and availability.
- [ ] Availability ignores expired holds and respects the `[fromIdx, toIdx)` overlap rule.
- [ ] A passenger can search and open a journey detail page using real API data.
- [ ] Seeded data is reproducible from a script.

**Testing requirements:**

- Unit tests: stop ordering, pair generation, distance/offset monotonicity, fare validation, overlap predicate.
- Integration tests: catalog CRUD, schedule publish count, repair after deleting one document, search query for a valid pair, invalid route/date.
- Manual test: search a seeded route and compare displayed availability with the database.
- Frontend tests: search form validation, empty results, journey detail rendering.

**Completion criteria:**

- G3 and G4 exit criteria are met; the read side of G5 (availability) is demonstrated.
- A reviewer can create a schedule, publish it, and find it through search.
- Inventory write primitives can now be built without changing the schema.

---

### MS-05 — Booking and Seat Allocation

**Objective:** A passenger can select seats, hold them, and create a booking with a PNR; concurrent attempts for the same seat/segment produce exactly one winner; expired holds release the seats.

**Included epics:** EP-06, EP-07.

**Deliverables:**

- `seat_inventory` acquire, confirm, release, and expiry primitives.
- Booking creation transaction: sorted seat acquisition, quota increment, booking insert, event write.
- PNR generation with collision retry.
- Per-user idempotency replay and `409 IDEMPOTENCY_KEY_REUSED`.
- One-active-hold enforcement and booking quota enforcement.
- Booking list, detail, server-computed actions, and release-hold endpoint.
- Expire-holds job plus lazy expiry on reads.
- Seat map, countdown, passenger forms, fare summary, and create-booking UI.

**Dependencies:** MS-04.

**Definition of Done:**

- [ ] Two concurrent bookings for the same seat and segment produce one `201` and one `409 SEAT_UNAVAILABLE`.
- [ ] Two non-overlapping segment bookings for the same seat both succeed.
- [ ] A failed multi-seat booking leaves no partial holds.
- [ ] The returned PNR matches the 8-character Crockford base32 pattern and is unique.
- [ ] Replaying the same `Idempotency-Key` and payload returns the original booking; a different payload returns `409`.
- [ ] A user cannot hold two bookings at once; the database enforces it.
- [ ] An expired hold is treated as free on read even with the cron disabled.
- [ ] The seat map, countdown, passenger forms, and booking creation work against the API.

**Testing requirements:**

- Concurrency suite: the seven cases in `docs/seat-allocation.md`, plus an idempotent replay and a quota race.
- Integration tests: PNR collision retry, transaction abort, lazy expiry, one-active-hold, quota increment/decrement.
- API contract tests for `POST /bookings`, `GET /bookings`, `GET /bookings/:id`, `DELETE /bookings/:id/hold`.
- Frontend tests: seat selection, countdown expiry, passenger validation, booking submission.
- Manual test: two browsers racing for the same seat.

**Completion criteria:**

- G5 and G6 exit criteria are met.
- AC2, AC3, and AC4 pass.
- A reviewer can create a held booking and see the PNR, total fare, and hold countdown.

---

### MS-06 — SSLCommerz Payment Integration

**Objective:** A held booking can be paid in the SSLCommerz sandbox; a verified IPN confirms the booking exactly once; invalid, duplicate, late, or mismatched payments are handled without corrupting state.

**Included epics:** EP-08, EP-09.

**Deliverables:**

- `payments`, `refunds`, and `payment_events` records with unique indexes.
- `POST /api/payments/checkout` with owner check, DB amount, `tran_id = pnr`, session creation, host allowlist, and initiation lease.
- SSLCommerz session request and gateway redirect information.
- `POST /api/payments/ipn` as a public form-encoded route.
- Order Validation API client and field verification.
- Idempotent terminal transitions and transactional finalization.
- Duplicate-success, paid-after-expiry, amount-mismatch, and refund routing.
- `POST /api/v1/bookings/:id/reconcile-payment` and `GET /api/payments/:id/status`.
- Payment page, gateway redirect, return page, and polling states.

**Dependencies:** MS-05.

**Definition of Done:**

- [ ] Checkout accepts only `bookingId`; amount, currency, PNR, and `tran_id` come from the database.
- [ ] The payment row exists before the gateway call, so an IPN can always resolve `tran_id`.
- [ ] `GatewayPageURL` host is exactly `sandbox.sslcommerz.com` or `securepay.sslcommerz.com`.
- [ ] A valid sandbox payment confirms the booking, confirms every seat, and marks exactly one payment `success`.
- [ ] A duplicate IPN returns `200` with no side effect.
- [ ] An unknown `tran_id` returns `404` with no state change.
- [ ] A wrong `store_id` returns `400` with no state change.
- [ ] An Order Validation API outage returns `503` with no state change.
- [ ] Amount/currency mismatch, duplicate success, and paid-after-expiry queue a refund and never confirm twice.
- [ ] `GET /api/payments/:id/status` returns the payment and booking state to the owner or an admin.

**Testing requirements:**

- Unit tests: amount in paisa, `tran_id` mapping and length, status mapping, allowlist validation.
- Integration tests with a stubbed validation API: success, `FAILED`, `CANCELLED`, `EXPIRED`, duplicate, unknown, wrong store, timeout, `APIConnect != DONE`, `risk_level = 1`.
- Sandbox tests: successful payment, failed payment, cancelled payment, retry after failure, duplicate callback.
- Concurrency tests: duplicate IPNs and duplicate checkout attempts.
- Frontend tests: redirect, return polling, failure/cancel states, “do not trust the URL” behaviour.

**Completion criteria:**

- G7, G8, and G9 exit criteria are met.
- A reviewer can pay a sandbox booking and see it become `confirmed` / `paid`.
- Replaying the IPN does not create a second ticket or a second refund.
- An amount-tampered IPN produces `amount_mismatch` and a refund obligation.

---

### MS-07 — Complete Customer Booking Journey

**Objective:** A passenger can complete the full journey in the product UI — search, select seats, pay, receive an e-ticket, view the booking, and cancel with the correct refund — without developer intervention.

**Included epics:** EP-10.

**Deliverables:**

- Ticket PDF with PNR and QR, available only for confirmed bookings.
- Ticket download endpoint and Operator validation endpoint.
- Outbox worker for ticket email, refund, and admin alert.
- Confirmation page with PNR, QR, and download.
- Bookings list and detail with server-computed actions.
- Cancellation flow with policy-based refund display.
- Payment return page with reconcile, polling, and “still pending” state.
- Global loading, empty, error, and 401 states.

**Dependencies:** MS-04, MS-05, MS-06.

**Definition of Done:**

- [ ] A confirmed booking produces a ticket PDF with a QR that resolves to the validation route.
- [ ] A non-confirmed booking cannot download a ticket (`409 TICKET_NOT_READY`).
- [ ] The confirmation page shows success only after the server reports `confirmed` / `paid`.
- [ ] The return page calls reconcile, polls booking status, and never trusts query parameters.
- [ ] The bookings list and detail render real states, including expired and cancelled.
- [ ] Passenger cancellation applies the documented refund policy and releases seats.
- [ ] Ticket email is queued through the outbox with a unique dedupe key.
- [ ] A full manual journey succeeds without editing the database.

**Testing requirements:**

- E2E test: search → seats → passenger → pay (sandbox) → confirmation → download → cancel.
- Integration tests: ticket guard, cancellation policy, refund display, outbox dedupe.
- Frontend tests: confirmation, bookings list/detail, cancel dialog, return polling, 401 handling.
- Manual test: complete the journey on a mobile viewport.

**Completion criteria:**

- G10 and the customer part of G12 are met.
- AC1 and AC5 pass.
- A reviewer can complete the journey from a clean account and end with a cancelled booking and a refund record.

---

### MS-08 — Admin Functionality

**Objective:** An admin can operate the catalog, schedules, bookings, payments, refunds, reports, users, and audit log; an operator can validate a ticket.

**Included epics:** EP-11, EP-12.

**Deliverables:**

- Admin bookings list/detail and override cancellation.
- Admin payments list/detail and refund action.
- Revenue and occupancy reports.
- User list and role change.
- Audit log viewer.
- Admin shell, catalog tables/dialogs, route editor, schedule editor with publish/cancel/repair.
- Operator validation console.

**Dependencies:** MS-04, MS-05, MS-06, and MS-07 for tickets/outbox.

**Definition of Done:**

- [ ] Every admin route re-reads `users.role`; a demoted admin receives `403 ROLE_CHANGED`.
- [ ] Every admin mutation writes an `audit_logs` row with actor, action, entity, reason, request id, and timestamp.
- [ ] Refund is idempotent per payment; a second trigger returns the existing obligation.
- [ ] Revenue and occupancy reports reconcile with the underlying bookings/payments for a seeded date range.
- [ ] An admin can create and publish a schedule that appears in search.
- [ ] An admin can cancel a schedule and see the queued cancellations/refunds.
- [ ] An operator can validate a PNR and sees the booking status and passenger/seat details.
- [ ] An unknown or invalid PNR returns `404 INVALID_TICKET`.

**Testing requirements:**

- Authorization tests for every admin endpoint and the Operator endpoint.
- Audit tests: one row per mutation, redacted before/after, no identity numbers.
- Refund idempotency test.
- Report correctness test against a fixed dataset.
- Admin UI tests: table filters, pagination, dialogs, role change confirmation.
- Manual test: Operator validates a real confirmed ticket and a cancelled one.

**Completion criteria:**

- G11 and the admin part of G12 are met.
- AC6 and AC7 pass.
- A reviewer can perform every operation in `api-specification` §15 from the UI, with an audit trail.

---

### MS-09 — QA and Deployment Readiness

**Objective:** The system meets the acceptance criteria, is covered by automated tests at the agreed level, and can be deployed, observed, and rolled back safely.

**Included epics:** EP-13.

**Deliverables:**

- Full unit, integration, contract, and E2E suites in CI.
- Concurrency and payment regression suites.
- Security, accessibility, and performance checks.
- Vercel client/server deployment configuration, environment matrix, and rewrites.
- MongoDB Atlas setup and index deployment.
- Staging deployment and rollback drill.
- Acceptance report for AC1–AC9.
- Release runbook and operational notes.

**Dependencies:** MS-07, MS-08.

**Definition of Done:**

- [ ] AC1–AC9 pass, or an approved amendment is recorded for a conflicting requirement.
- [ ] Domain-logic coverage is at least 80% (PRD NFR3).
- [ ] No open P0/P1 defect remains.
- [ ] The concurrency suite proves no double booking.
- [ ] The payment regression suite passes against the sandbox.
- [ ] Security checks pass: no secret in the client bundle, strict CORS, rate limits, redacted logs.
- [ ] Accessibility baseline is checked on the seat map and checkout.
- [ ] Staging deployment passes a full smoke test; rollback is demonstrated.
- [ ] The runbook covers cron/scheduler choice, refund retries, and payment anomalies.

**Testing requirements:**

- Full regression run in CI.
- Manual acceptance walkthrough against a staging URL.
- Load/concurrency smoke for search and booking.
- Rollback drill with the previous deployment.
- Log review: no PII, no `store_passwd`, no `card_no`.

**Completion criteria:**

- G13 exit criteria are met.
- A release candidate is deployed to staging and signed off.
- The remaining open items are documented as post-MVP, not hidden.

---

## 5. Milestone dependency diagram

```mermaid
flowchart LR
  MS01["MS-01 Approval"] --> MS02["MS-02 Foundation"]
  MS02 --> MS03["MS-03 Authentication"]
  MS03 --> MS04["MS-04 Data and Search"]
  MS04 --> MS05["MS-05 Booking and Seats"]
  MS05 --> MS06["MS-06 SSLCommerz"]
  MS06 --> MS07["MS-07 Customer Journey"]
  MS06 --> MS08["MS-08 Admin"]
  MS07 --> MS08
  MS07 --> MS09["MS-09 QA and Deployment"]
  MS08 --> MS09
```

The `MS-06 → MS-08` edge is intentional: admin backend work that only needs payment data can start while MS-07 completes the customer journey. The admin UI and ticket/refund parts wait for MS-07.

---

## 6. Cross-milestone testing strategy

| Level | Runs in | Owned by | Gate |
|---|---|---|---|
| Unit tests | Every milestone | The implementing task | Milestone DoD |
| Integration tests | MS-02 onward | Backend tasks | Milestone DoD |
| API contract tests | MS-04 onward | Backend + QA | MS-09 |
| Concurrency suite | MS-05 onward | Booking + QA | MS-05, MS-09 |
| Payment sandbox suite | MS-06 onward | Payment + QA | MS-06, MS-09 |
| Frontend component tests | MS-04 onward | Frontend tasks | Milestone DoD |
| E2E journey | MS-07 onward | QA | MS-07, MS-09 |
| Accessibility and performance | MS-09 | QA + frontend | MS-09 |
| Deployment smoke and rollback | MS-09 | QA + ops | MS-09 |

A milestone may not borrow a later milestone’s test to claim completion. For example, MS-05 must prove concurrency even though MS-09 also runs the suite.

---

## 7. Change control

- Scope changes are recorded in a decision log and reflected in the task breakdown before work starts.
- A milestone date change is a timeline change, not a silent scope change.
- A deferred acceptance criterion must name the owner, the reason, and the target milestone.
- The milestone IDs are stable; new work is added as tasks under the existing milestones unless a new verifiable outcome is required.
