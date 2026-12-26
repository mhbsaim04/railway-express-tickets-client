# Epics — Railway Express Tickets

Status: planning artifact, derived from `docs/planning/dependency_map.md`, `docs/planning/milestones.md`, and `docs/planning/task_breakdown.md`. It adds **no new requirements** and no new scope. It exists so implementation work can be grouped, sequenced, and reported consistently.

The client and server scaffolds exist. `EP-02` is **In Progress**; `EP-03` through `EP-13` are **Not Started**. `EP-01` is **In Progress** because `PLAN-006` (resolve blocking decisions) and `PLAN-007` (approve the baseline) remain open.

---

## 1. How epics relate to the other planning artifacts

| Artifact | Answers |
|---|---|
| Epic (this file) | What theme of work is being delivered, and why |
| Milestone (`milestones.md`) | What verifiable achievement gates the next stage |
| Task (`task_breakdown.md`) | What bounded unit of work is implemented and tested |
| Gate (`dependency_map.md`) | What must be true before the next module starts |

Rules:

1. An epic is complete only when **every task in it is complete** and its exit criteria are demonstrated.
2. An epic does not own a date. Dates belong to the milestone and timeline.
3. A task belongs to exactly one epic and one milestone. Cross-cutting test tasks are assigned to the epic they enable.
4. New work is added as a task under an existing epic unless it creates a new verifiable outcome. Do not renumber epics.

---

## 2. Epic index

| Epic | Title | Milestone | Modules | Tasks | Status |
|---|---|---|---|---|---|
| EP-01 | Planning and Architecture Approval | MS-01 | — | `PLAN-001`–`PLAN-007` | In Progress |
| EP-02 | Platform Foundation | MS-02 | M0-M3, M19 partial | `BE-001`-`BE-013`, `DB-001`-`DB-007`, `DB-010`, `FE-001`, `FE-002`, `QA-001`, `QA-002`, `QA-015` | In Progress |
| EP-03 | Authentication and Authorization | MS-03 | M4–M5, M19 partial | `AUTH-001`–`AUTH-010` | Not Started |
| EP-04 | Railway Catalog and Schedules | MS-04 | M6–M7 | `BE-014`–`BE-019`, `DB-008`, `DB-009`, `ADM-001`–`ADM-004` | Not Started |
| EP-05 | Search and Availability | MS-04 | M8, M9 read side | `BE-020`, `BE-021`, `FE-003`–`FE-005`, `QA-006` | Not Started |
| EP-06 | Seat Inventory and Expiration | MS-05 | M9–M10 | `BOOK-001`–`BOOK-004`, `BOOK-013`, `BOOK-014`, `QA-003` | Not Started |
| EP-07 | Booking Lifecycle | MS-05 | M11, M21 partial | `BOOK-005`–`BOOK-012`, `BOOK-015`, `FE-006`–`FE-010` | Not Started |
| EP-08 | Payment Records and Checkout | MS-06 | M12–M13, M21 partial | `PAY-001`–`PAY-010`, `FE-011`, `QA-004` | Not Started |
| EP-09 | IPN, Validation, and Confirmation | MS-06 | M14–M15, M22 partial | `PAY-011`–`PAY-025`, `FE-012`, `FE-013` | Not Started |
| EP-10 | Tickets, Confirmation, and Customer Bookings | MS-07 | M16–M17, M20–M22 | `BE-022`–`BE-026`, `BOOK-016`, `FE-014`–`FE-020`, `QA-007`, `QA-008` | Not Started |
| EP-11 | Admin Backend Operations | MS-08 | M18 | `ADM-005`–`ADM-010` | Not Started |
| EP-12 | Admin Console and Operator | MS-08 | M23 | `ADM-011`–`ADM-015` | Not Started |
| EP-13 | QA, Security, and Deployment | MS-09 | All | `BE-027`, `QA-005`, `QA-009`–`QA-014`, `QA-016`–`QA-018` | Not Started |

Counts: **13 epics**, **148 tasks**. Task status and effort live in `task_breakdown.md`; this file does not duplicate them.

---

## 3. Epic details

### EP-01 — Planning and Architecture Approval

**Objective:** Freeze scope, design, and blocking decisions so implementation can start without deciding architecture mid-sprint.

**Scope:** PRD, business rules, workflows, architecture, database design, API specification, dependency map, milestones, timeline, task breakdown, decision record, and approval.

**Dependencies:** None. This is the entry epic.

**Exit criteria:**

- Every design document is reviewed and its supersessions are accepted.
- Every blocking verification item has a decision or a named owner and target milestone.
- The role enum and the Docker/AC9 conflict are resolved or formally amended.
- The milestone, timeline, and task IDs are consistent.

**Status:** In Progress — `PLAN-005` is complete; `PLAN-006` and `PLAN-007` are open.

---

### EP-02 — Platform Foundation

**Objective:** Provide a runnable API and client skeleton with validated configuration, a working transaction path, idempotent indexes, shared libraries, and CI.

**Scope:** Environment validation, Express bootstrap, Mongo client and transactions, index deployment, error envelope, logging, security middleware, money/PNR/idempotency/query helpers, client scaffold, API client, unit and integration test harnesses, CI.

**Dependencies:** EP-01.

**Exit criteria:**

- `GET /health` reports Mongo reachability and returns `503` when it is down.
- A transaction commits and aborts, and a forced transient error retries.
- Running the index job twice leaves the same index set.
- Money, PNR, and idempotency helpers pass their unit tests.
- The client builds and calls the API; CI is green.

**Status:** In Progress - client and server scaffolds exist; transactions, indexes, test harnesses, and CI remain.

---

### EP-03 - Authentication and Authorization

**Objective:** A user can register, sign in, obtain a JWT, call a protected endpoint, and be denied when the token or role is insufficient.

**Scope:** Better Auth instance and model mapping, `/api/auth/*` mounting, JWT/JWKS verification, session fallback, RBAC and admin re-read, current-user endpoint, auth rate limits and cookies, login and register pages, auth test suite.

**Dependencies:** EP-02.

**Exit criteria:**

- Sign-up, sign-in, sign-out, session, token, and JWKS endpoints work.
- A valid Bearer token reaches a protected route; invalid or expired tokens return `401`.
- A demoted admin receives `403 ROLE_CHANGED` on an admin mutation.
- The client keeps the token in memory only and clears it on `401`.
- The session cookie survives the Next rewrite in preview.

**Status:** Not Started.

---

### EP-04 — Railway Catalog and Schedules

**Objective:** An admin can create stations, trains, coaches, seats, routes, and schedules, and publish a schedule with seeded inventory.

**Scope:** Catalog services, ordered-pair generation, schedule validation (BR1–BR5), publish and seeding, repair and cancellation fan-out, admin catalog and schedule routes, catalog and schedule seed scripts.

**Dependencies:** EP-02; EP-03 for the admin HTTP routes. The data layer can start once EP-02 is stable.

**Exit criteria:**

- A route with at least two ordered stops generates every ordered pair correctly.
- Invalid schedules (past date, cancelled train, equal origin and destination, same-train overlap) are rejected with specific codes.
- Publish creates exactly one `seat_inventory` document per seat; a second publish creates none.
- Repair reports and fixes the exact missing count.
- An admin can create, publish, and find a schedule through the API.

**Status:** Not Started.

---

### EP-05 — Search and Availability

**Objective:** A public visitor can search a station pair and see scheduled trips, fares, and segment-aware availability.

**Scope:** Station and schedule search, journey detail, per-seat availability, search widget, results and filters, journey detail page, frontend component test setup.

**Dependencies:** EP-04 (schedules and seeded inventory); EP-02 (client shell).

**Exit criteria:**

- Only `scheduled`, future trips appear in search.
- Availability matches the interval invariant for the requested segment.
- Expired holds read as available even with the sweeper disabled.
- A passenger can search and open a journey detail page from real API data.
- Empty, error, and loading states are handled.

**Status:** Not Started.

---

### EP-06 — Seat Inventory and Expiration

**Objective:** Seat acquisition, confirmation, release, and expiry are atomic and safe under concurrency.

**Scope:** `seat_inventory` acquire, confirm, release, and expiry primitives; lazy expiry; expire-holds sweeper; concurrency and expiry test suites.

**Dependencies:** EP-04.

**Exit criteria:**

- Concurrent acquires for the same seat and segment produce one winner.
- Non-overlapping segments on the same seat both succeed.
- A failed multi-seat booking leaves no partial hold.
- Confirm and release are idempotent.
- Expiry is correct without the scheduler; the sweeper is a safe cleanup.

**Status:** Not Started.

---

### EP-07 — Booking Lifecycle

**Objective:** A passenger can hold seats and create a booking with a PNR, and can release or cancel it without corrupting inventory or quotas.

**Scope:** Booking creation transaction, PNR collision retry, quotas, idempotent replay, one-active-hold enforcement, list/detail/actions, release hold, cancellation and seat release, booking events, seat map, countdown, passenger forms, fare summary, and booking submission.

**Dependencies:** EP-03, EP-06.

**Exit criteria:**

- `POST /bookings` returns a unique PNR, server-computed fare, and expiry.
- Replaying the same key and payload returns the original booking; a changed payload returns `409`.
- A second active hold is rejected by the database.
- Cancellation and expiry release seats and decrement quotas once.
- The seat map, countdown, and passenger forms work against the API.

**Status:** Not Started.

---

### EP-08 — Payment Records and Checkout

**Objective:** A held booking can open a validated SSLCommerz sandbox session, with the payment record committed before the gateway call.

**Scope:** Payment repository, PNR-to-`tran_id` mapping, initiation idempotency, one-active-attempt enforcement, checkout guards, database-sourced amount and currency, session client, response and host validation, initiation lease, redirect contract, payment page, and sandbox harness.

**Dependencies:** EP-07.

**Exit criteria:**

- Checkout accepts only `bookingId`; amount, currency, PNR, and `tran_id` come from the database.
- The payment row exists before the gateway call.
- `GatewayPageURL` is allowlisted.
- Replaying initiation returns the same session; a changed payload returns `409`.
- A timeout leaves a bounded lease and a retry queries before opening a new session.

**Status:** Not Started.

---

### EP-09 — IPN, Validation, and Confirmation

**Objective:** A verified sandbox payment confirms a booking exactly once; invalid, duplicate, late, or mismatched payments never corrupt state.

**Scope:** Public form-encoded IPN, payment and store lookup, Order Validation API, field comparison, amount and currency verification, idempotent event processing, transactional finalize, reconcile and status endpoints, state mapping, seat confirmation and release, refund obligation, return and failure UI, sandbox success and anomaly tests.

**Dependencies:** EP-08.

**Exit criteria:**

- A valid sandbox payment confirms the booking and every seat, and marks exactly one payment `success`.
- A duplicate IPN returns `200` with no side effect.
- Unknown `tran_id` returns `404`; a wrong store returns `400`; validation outage returns `503`; none changes state.
- Amount or currency mismatch, duplicate success, and paid-after-expiry queue a refund and never confirm twice.
- The return page never trusts URL state; success requires server confirmation.

**Status:** Not Started.

---

### EP-10 — Tickets, Confirmation, and Customer Bookings

**Objective:** A passenger can complete the full journey in the product UI and end with a valid e-ticket or a correct cancellation and refund.

**Scope:** Ticket PDF and QR, download and Operator validation endpoints, outbox worker and email adapter, confirmation page, bookings list and detail, cancellation and refund display, return and polling, global states, responsive and accessibility passes, E2E happy path and cancellation path.

**Dependencies:** EP-09; EP-05 and EP-07 for the customer UI.

**Exit criteria:**

- A confirmed booking produces a PDF with a QR that resolves to the validation route.
- A non-confirmed booking cannot download a ticket.
- The confirmation page shows success only after the server reports `confirmed` and `paid`.
- Cancellation applies the documented policy and releases seats.
- The E2E journey succeeds without editing the database.

**Status:** Not Started.

---

### EP-11 — Admin Backend Operations

**Objective:** An admin can inspect and operate bookings, payments, refunds, reports, users, and the audit log.

**Scope:** Admin booking queries, override cancellation, payment and refund routes, revenue/occupancy/cancellation reports, user listing and role change, audit writer and viewer.

**Dependencies:** EP-04, EP-07, EP-09.

**Exit criteria:**

- Every admin route re-reads `users.role`; a demoted admin receives `403 ROLE_CHANGED`.
- Every admin mutation writes an audit row with actor, action, entity, reason, request id, and timestamp.
- Refund is idempotent per payment.
- Reports reconcile with the underlying bookings and payments for a fixed dataset.
- No identity number or secret appears in the audit payload.

**Status:** Not Started.

---

### EP-12 — Admin Console and Operator

**Objective:** An admin can perform every documented operation from the UI, and an operator can validate a ticket.

**Scope:** Admin shell and tables, catalog and route editor, schedule editor, bookings/payments/refunds/reports/users/audit screens, Operator validation console.

**Dependencies:** EP-11; EP-10 for tickets and Operator backend; EP-03 for role gating.

**Exit criteria:**

- A passenger cannot see or call the admin console.
- Publish and repair show the server-returned counts; cancel warns about affected bookings.
- Refund and role change require confirmation.
- An operator can validate a confirmed ticket and sees status, journey, passengers, and seats.
- An unknown PNR shows a clear error.

**Status:** Not Started.

---

### EP-13 — QA, Security, and Deployment

**Objective:** The system meets the acceptance criteria, is covered by automated tests, and can be deployed, observed, and rolled back.

**Scope:** Contract tests, security checks, accessibility audit, performance smoke, client and server deployment, Atlas and index deployment, staging smoke, rollback drill, acceptance report, and release runbook.

**Dependencies:** EP-10, EP-11, EP-12; earlier epics for their test suites.

**Exit criteria:**

- AC1–AC9 pass, or an approved amendment is recorded for a conflicting requirement.
- Domain coverage is at least 80%; the concurrency and payment suites pass.
- No P0 or P1 defect remains open.
- No secret is in the client bundle; logs contain no card data or credentials.
- Staging passes the smoke checklist and rollback is demonstrated.

**Status:** Not Started.

---

## 4. Milestone mapping

| Milestone | Epics | Verifiable outcome |
|---|---|---|
| MS-01 | EP-01 | Scope and design approved; blocking decisions closed or owned |
| MS-02 | EP-02 | API and client skeletons run; transactions and indexes work |
| MS-03 | EP-03 | Register, sign in, JWT, and role gating work |
| MS-04 | EP-04, EP-05 | Catalog and schedules are seeded and searchable |
| MS-05 | EP-06, EP-07 | Holds and bookings are concurrency-safe |
| MS-06 | EP-08, EP-09 | Sandbox payment confirms exactly once |
| MS-07 | EP-10 | Search to e-ticket to cancellation works end to end |
| MS-08 | EP-11, EP-12 | Admin and Operator operations work from the UI |
| MS-09 | EP-13 | Acceptance criteria pass on staging; rollback demonstrated |

---

## 5. Change control

1. **Epic IDs are stable.** Add work as a task under the correct epic; do not renumber.
2. **Epic status is derived.** It is `Completed` only when all its tasks are complete and its exit criteria are demonstrated.
3. **Milestone completion is stricter.** An epic can be complete while its milestone is not, because the milestone also requires cross-epic integration and gate checks.
4. **Scope changes start in the PRD.** A new requirement is added to the PRD and traceability table before it becomes an epic or task.
5. **Keep the three views aligned.** If a task moves between epics or milestones, update this file, `milestones.md`, and `task_breakdown.md` in the same change.
6. **Report honestly.** A partially implemented epic is `In Progress`, not `Completed`, even if most tasks are done.
