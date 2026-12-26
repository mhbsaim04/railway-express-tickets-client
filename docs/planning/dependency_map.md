# Dependency Map — Railway Express Tickets

Status: planning artifact, derived from the design documents listed in §13. It introduces **no new product requirements**; it only orders and connects what those documents already define.

Scope: the MVP described in `docs/PRD.md` — simulated railway inventory, sandbox SSLCommerz payments, Better Auth JWT, Express API, MongoDB Atlas, Next.js 15 client on Vercel.

How to read this document:

- **Module IDs (`M0`–`M23`)** are stable labels used by the diagram, the gate tables, and future task tracking.
- **Solid arrows** in the diagram are hard build/runtime prerequisites.
- **Dashed arrows** are contract-first dependencies: the consumer can be built against `docs/api-specification.md` before the producer is finished, but cannot be integrated until the producer is done.
- **Gate IDs (`G0`–`G13`)** order the work. A gate cannot start until every gate it depends on has passed its exit criteria.

---

## 1. Source hierarchy and documentation conflicts

The design set is not perfectly uniform. The plan follows the newer, explicitly superseding documents and records the conflicts rather than inventing a resolution.

| Topic | Older statement | Current authority | Effect on this map |
|---|---|---|---|
| Payment provider | `PROJECT_DISCOVERY_REPORT.md` line 24 says “Stripe Checkout” | `docs/PRD.md` FR5, `docs/architecture.md` §6.4–6.5, `docs/api-specification.md` §13 use **SSLCommerz** | Only SSLCommerz modules and dependencies appear here |
| Refunds | Discovery report lists refund policies as deferred | `docs/PRD.md` FR7, `docs/business-rules.md` BR27–BR31, `docs/architecture.md` §6.7 define cancellation/refund behaviour | Refund and outbox work is in scope and gated |
| Hold expiry sweeper | `docs/business-rules.md` BR21 says a 30-second job | `docs/architecture.md` §10 and §8.2 make **lazy expiry authoritative**; Vercel Cron is 1/min on Pro and 1/day on Hobby | Correctness depends on read-time checks, not on the scheduler; the job is cleanup |
| Roles | `docs/business-rules.md` BR36 mentions a Finance role and BR38 a Super admin | `docs/PRD.md` §2 and `docs/architecture.md` §4.2 define `passenger`, `admin`, `operator` | Role enum frozen as `passenger`, `admin`, `operator`; Finance and Super admin remain out of scope until approved (see §11, R17) |
| Seat locking | `docs/seat-allocation.md` proposes “query overlaps, then insert a hold” | `docs/architecture.md` §6.3 and `docs/database-design.md` §7 replace it with `seat_inventory.intervals[]` | The inventory module follows `seat_inventory`; the older document supplies goals and test cases only |
| Auth endpoints | An earlier API draft listed custom `/auth/*` routes | `docs/architecture.md` §4 and `docs/api-specification.md` §9 use Better Auth `/api/auth/*` | Authentication depends on Better Auth, not a custom auth module |

Precedence rule used below: `docs/architecture.md` §10, `docs/database-design.md` §15, and `docs/api-specification.md` §2 are the supersession lists. Where they conflict with an older document, the newer decision wins.

---

## 2. Module inventory

### 2.1 Backend and platform modules

| ID | Module | Layer | Depends on | Provides | Done when | Source |
|---|---|---|---|---|---|---|
| M0 | `config/env` | Foundation | - | Validated environment, sandbox/live selection, startup fail-fast | Missing required variable fails startup; `SSLCOMMERZ_IS_SANDBOX` selects only the documented gateway host | `architecture` §8.3, §9.1 |
| M1 | `db/mongo` | Foundation | M0 | Mongo client, collection handles, `withTransaction` (snapshot reads, majority writes, bounded retries) | Health ping passes and a forced transaction retry test passes | `architecture` §5.1–5.2; `database-design` §12.1 |
| M2 | `db/indexes` | Foundation | M1 | All unique, partial-unique, and TTL indexes | Re-running index creation is idempotent; `db/indexes` list matches `database-design` §10 | `database-design` §10 |
| M3 | `lib` | Foundation | — | Money/paisa helpers, PNR generator, idempotency hashing, error mapping, outbox helper, redacted logging | Unit tests cover paisa conversion, PNR regex/collision retry, canonical payload hashing | `database-design` §6.3, §14.1; `api-specification` §3, §7, §16 |
| M4 | `auth/better-auth` | Authentication | M0, M1 | Better Auth instance, Mongo adapter, JWT plugin, `users`/`sessions`/`accounts`/`verifications`/`jwks` | Sign-up, sign-in, sign-out, `get-session`, `token`, and `jwks` work; handler is mounted before `express.json()` | `architecture` §4.2; `api-specification` §9 |
| M5 | `auth/middleware` | Authentication | M0, M4 | JWT → JWKS verification, session-collection fallback, RBAC, admin role re-read | Invalid/expired token returns 401; demoted admin mutation returns 403 | `architecture` §4.3; `api-specification` §5 |
| M6 | `admin catalog` | Catalog | M1, M2; M5 for HTTP routes | Station, train, coach, seat, and route CRUD; generated `routes.pairs`; retire-instead-of-delete | Ordered pairs are generated and validated; referenced entities retire with 409 on hard delete | `api-specification` §15.2–15.4; `database-design` §5 |
| M7 | `schedules` | Catalog | M6, M1, M2 | Schedule validation (BR3, BR4), creation, publish/seed, repair, cancel fan-out | Publish creates one `seat_inventory` document per seat; a missing document later yields `503 INVENTORY_NOT_SEEDED` | `api-specification` §15.5; `database-design` §7.1 |
| M8 | `search` | Catalog / read model | M7, M9 | Station search, train search, journey detail, segment-aware availability | Availability matches the invariant for `[fromIdx, toIdx)` and ignores expired holds immediately | `architecture` §6.1; `api-specification` §10 |
| M9 | `inventory` | Seat allocation | M1, M2, M7 | `seat_inventory` interval acquire, confirm, release, and expiry primitives | Concurrency cases 1–7 in `seat-allocation` §Test Cases pass; no double booking under concurrent requests | `architecture` §6.3; `database-design` §7 |
| M10 | `jobs/expire-holds` | Seat allocation | M9, M11 | Lazy expiry helper plus sweeper that calls the same idempotent `expireBooking` | Expired hold frees the interval and decrements the quota; a lost race is a no-op | `architecture` §6.3; `database-design` §7.5; BR19–BR21 |
| M11 | `bookings` | Booking | M2, M3, M5, M7, M9 | `POST /api/v1/bookings` (atomic hold + create), PNR, quotas, idempotency, list/detail, release-hold | AC2 and AC3 pass; replay returns the original booking; one active hold per user is enforced by the partial unique index | `architecture` §6.2; `api-specification` §11–12; `database-design` §6 |
| M12 | `payments` records | Payment | M0, M2, M3, M11 | `payments`, `refunds`, `payment_events`, attempts, active/success uniqueness, initiation idempotency | One `active` attempt and one `success` per booking are enforced; `transactionId` is unique | `database-design` §8; `api-specification` §13.1, §13.5 |
| M13 | `checkout` | Payment | M0, M3, M5, M11, M12 | `POST /api/payments/checkout`: owner check, DB amount, `tran_id = pnr`, SSLCommerz session, host allowlist | Gateway returns an allowlisted `GatewayPageURL`; replay returns the same session; timeout leaves a bounded `initiating` lease | `architecture` §6.4; `api-specification` §13.2 |
| M14 | `IPN + validation` | Payment | M0, M3, M11, M12 | Public form-encoded IPN, store check, Order Validation API call, field comparison, terminal attempt states | Duplicate IPN returns 200 with no side effect; validation outage returns 503 with no state change; invalid store returns 400 | `architecture` §6.5; `api-specification` §13.3 |
| M15 | `finalize + reconcile` | Payment | M2, M3, M9, M11, M14 | Transactional confirmation shared by IPN and reconcile; duplicate/expired/mismatch refund routes | Booking is confirmed only when the hold is alive and **every** seat interval is confirmed; one confirmation wins under concurrency | `database-design` §12.2; `architecture` §6.5, §7 |
| M16 | `outbox worker` | Operations | M3, M12, M15 | Durable `outbox` jobs for ticket email, refund, and admin alert with `dedupeKey`, retry, lease | Duplicate enqueue does not double-send; a failed job is retried, never silently dropped | `database-design` §8.4; `architecture` §9.3 |
| M17 | `tickets + Operator` | Post-payment | M15, M16 | PDF/QR for confirmed bookings, email job, `GET /api/v1/tickets/validate/:pnr` | Non-confirmed booking yields no ticket; unknown PNR returns 404; Operator/admin only | `architecture` §6.8; `api-specification` §14; BR32–BR34 |
| M18 | `admin ops` | Operations | M5, M6, M7, M11, M12, M15, M16 | Admin bookings/payments/refunds/reports/users/audit; role re-read; audit rows | Refund trigger is idempotent per payment; every mutation writes an audit row | `api-specification` §15; `database-design` §8.3–8.4 |

### 2.2 Frontend modules

| ID | Module | Depends on | Provides | Done when | Source |
|---|---|---|---|---|---|
| M19 | App shell + auth/API clients | M4, M5 | Routes, layout, `better-auth/client`, in-memory JWT, typed API client, error-envelope handling | A signed-in user can call a protected endpoint with `Authorization: Bearer`; 401 clears the in-memory token | `architecture` §3.1; `ui-ux` §2 |
| M20 | Search + journey UI | M8, M19 | Home search, results, filters, journey detail, loading/empty/error states | A passenger can search and open a schedule from real API data | `ui-ux` §5 steps 1–3 |
| M21 | Seat map + checkout UI | M8, M11, M13, M19, M20 | Coach tabs, seat states, countdown, passenger forms, fare summary, checkout redirect | A passenger can hold seats, enter passengers, create a booking, and be redirected to the gateway URL | `ui-ux` §5 steps 4–6; `api-specification` §10.4, §12.2, §13.2 |
| M22 | Payment return + bookings UI | M11, M15, M19, M21 | Return handler, reconcile call, status polling, bookings list/detail, cancel, ticket download | Success is shown only when both booking status and payment status are confirmed server-side | `architecture` §6.6; `api-specification` §12 |
| M23 | Admin + Operator UI | M17, M18, M19, M22 | Admin tables/dialogs/reports/users/audit, Operator validation screen | Role-gated screens work; admin sees server pagination; Operator sees validation result | `ui-ux` §7; `api-specification` §14–15 |

---

## 3. Layer dependency rules

| Layer | May depend on | Must not depend on | Reason | Source |
|---|---|---|---|---|
| Next.js client (M19–M23) | API contract, Better Auth endpoints, browser storage of non-secret UI state | MongoDB, SSLCommerz credentials, business validation, payment state | The client is a renderer and form validator only | `architecture` §3.1 |
| Express API (M0–M18) | MongoDB, Better Auth, SSLCommerz, outbox | A long-running in-process scheduler or local disk as durable state | One Vercel Function; only MongoDB is durable | `architecture` §2, §8.1 |
| MongoDB collections | Driver transactions and indexes | Application read-modify-write as a concurrency guard | `seat_inventory` and unique indexes are the guards | `database-design` §7, §10 |
| Gateway (SSLCommerz) | Server-initiated session and IPN | Browser redirect as proof of payment | The redirect is UX only; the IPN plus Order Validation API is authority | `architecture` §6.5–6.6 |

---

## 4. Database dependency map

| Collection | Created / seeded by | Read or written by | Readiness gate |
|---|---|---|---|
| `users`, `sessions`, `accounts`, `verifications`, `jwks` | M4 (Better Auth adapter) | M5, M19 | Better Auth model mapping and `ObjectId` generation verified (`architecture` §11 item 2) |
| `stations`, `trains`, `coaches`, `seats`, `routes` | M6 | M6, M7, M8, M11 | Catalog exists before schedules; `routes.pairs` generated on every route write |
| `schedules` | M7 | M7, M8, M11, M18 | Schedule is `scheduled` and in the future before it is bookable |
| `seat_inventory` | M7 seeds on publish; M9 writes intervals | M8, M9, M10, M15 | One document per `(scheduleId, seatId)` exists before the schedule is bookable |
| `bookings` | M11 | M12, M13, M14, M15, M17, M18 | Unique `pnr`, per-user idempotency, and one-held-per-user partial indexes exist |
| `booking_quotas` | M11 (idempotent upsert before the transaction) | M11, M15 | Quota document exists before the booking transaction; `E11000` handling is defined |
| `booking_events` | M11, M10, M15 | Audit and support reads | `dedupeKey` is unique |
| `payments` | M12 | M13, M14, M15, M18 | Unique `transactionId`, one active attempt, one success per booking |
| `refunds` | M15, M18 | M16, M18 | One refund row per payment (`paymentId` unique) |
| `payment_events` | M14, M15 | Operations dashboards | `dedupeKey` is unique |
| `outbox` | M15, M18 | M16 | `dedupeKey` is unique; worker lease fields exist |
| `audit_logs` | M18 (and admin mutations) | M18 | Actor, action, entity, reason, request id, timestamp are present |

---

## 5. Mermaid dependency diagram

Solid arrows are hard prerequisites. Dashed arrows are contract-first: the frontend can be built against `docs/api-specification.md` before the backend module is complete, but integration waits.

```mermaid
flowchart TD
  subgraph F["Foundation"]
    M0["M0 config/env"]
    M1["M1 db/mongo + transactions"]
    M2["M2 db/indexes"]
    M3["M3 lib: money, PNR, idempotency, errors, outbox"]
  end

  subgraph A["Authentication"]
    M4["M4 Better Auth /api/auth"]
    M5["M5 auth middleware JWT + JWKS + RBAC"]
  end

  subgraph C["Catalog and search"]
    M6["M6 admin catalog CRUD"]
    M7["M7 schedules + publish + seed"]
    M8["M8 search + availability"]
  end

  subgraph I["Inventory and booking"]
    M9["M9 seat_inventory locking"]
    M10["M10 expire-holds job"]
    M11["M11 bookings + PNR + quota"]
  end

  subgraph P["Payments"]
    M12["M12 payments and refunds records"]
    M13["M13 POST /api/payments/checkout"]
    M14["M14 POST /api/payments/ipn + validation"]
    M15["M15 finalize + reconcile"]
  end

  subgraph O["Post-payment and operations"]
    M16["M16 outbox worker"]
    M17["M17 tickets + Operator"]
    M18["M18 admin ops + reports + audit"]
  end

  subgraph W["Frontend"]
    M19["M19 app shell + auth/API clients"]
    M20["M20 search + journey UI"]
    M21["M21 seat map + checkout UI"]
    M22["M22 payment return + bookings UI"]
    M23["M23 admin + Operator UI"]
  end

  M0 --> M1
  M1 --> M2
  M0 --> M4
  M1 --> M4
  M4 --> M5

  M2 --> M6
  M5 --> M6
  M6 --> M7
  M2 --> M7
  M7 --> M9
  M7 --> M8
  M9 --> M8

  M2 --> M9
  M9 --> M11
  M7 --> M11
  M3 --> M11
  M5 --> M11
  M2 --> M11
  M11 --> M10
  M9 --> M10

  M11 --> M12
  M2 --> M12
  M3 --> M12
  M0 --> M12
  M12 --> M13
  M0 --> M13
  M3 --> M13
  M5 --> M13
  M12 --> M14
  M0 --> M14
  M11 --> M14
  M14 --> M15
  M11 --> M15
  M9 --> M15
  M2 --> M15
  M3 --> M15

  M15 --> M16
  M12 --> M16
  M15 --> M17
  M16 --> M17
  M5 --> M18
  M6 --> M18
  M11 --> M18
  M12 --> M18
  M15 --> M18
  M16 --> M18

  M4 -.-> M19
  M5 -.-> M19
  M19 --> M20
  M8 -.-> M20
  M20 --> M21
  M8 -.-> M21
  M11 -.-> M21
  M13 -.-> M21
  M21 --> M22
  M11 -.-> M22
  M15 -.-> M22
  M22 --> M23
  M18 -.-> M23
  M17 -.-> M23
```

Key observation: the backend graph is acyclic. The only apparent back-edges in prose (for example, booking reads availability while search reads inventory) are resolved by making both `M8` and `M11` depend on `M9`, not on each other.

---

## 6. Hard prerequisites by target module

This table is the compact “what must finish first” view of the diagram.

| Target | Hard predecessors | Why the target cannot start integration earlier | Source |
|---|---|---|---|
| M1, M2 | M0 | Connection settings, database name, and mode come from validated env | `architecture` §5.1 |
| M4 | M0, M1 | Better Auth needs the Mongo client and the public base URL | `architecture` §4.2 |
| M5 | M4 | JWKS and session fallback need a running auth instance | `architecture` §4.3 |
| M6 (HTTP routes) | M2, M5 | Unique catalog keys and admin authorization; the data/service layer can start after M2 | `api-specification` §15.1 |
| M7 | M6, M2 | A schedule needs a train and a route; publish writes inventory keys | `api-specification` §15.5 |
| M8 | M7, M9 | Search needs schedules and a segment-aware availability read model | `architecture` §6.1 |
| M9 | M2, M7 | Unique `(scheduleId, seatId)` index and pre-seeded inventory documents | `database-design` §7.1–7.3 |
| M10 | M9, M11 | The sweeper calls the same expiry routine that updates booking and quota state | `database-design` §7.5 |
| M11 | M2, M3, M5, M7, M9 | PNR, idempotency, auth, schedule data, and the seat lock are all required in one transaction | `architecture` §6.2 |
| M12 | M0, M2, M3, M11 | Payment rows snapshot booking id, PNR, amount, currency, mode, and store | `database-design` §8.1 |
| M13 | M0, M3, M5, M11, M12 | Owner check, DB amount, and a pre-inserted `payment` row are required before the gateway call | `api-specification` §13.2 |
| M14 | M0, M3, M11, M12 | IPN lookup needs the payment row; validation needs store configuration and booking values | `api-specification` §13.3 |
| M15 | M2, M3, M9, M11, M14 | Confirmation must confirm every seat, update the booking, and mark exactly one payment successful | `database-design` §12.2 |
| M16 | M3, M12, M15 | Outbox jobs are enqueued by confirmation and refund paths | `database-design` §8.4 |
| M17 | M15, M16 | Tickets only exist for confirmed bookings; email is an outbox job | `architecture` §6.8 |
| M18 | M5, M6, M7, M11, M12, M15, M16 | Admin operations read and mutate catalog, bookings, payments, refunds, and audit | `api-specification` §15 |
| M19 | M4, M5 | Auth client and role-aware shell need the auth API | `architecture` §3.1 |
| M20 | M8, M19 | Search UI needs search endpoints and the shell | `ui-ux` §5 |
| M21 | M8, M11, M13, M19, M20 | Seat selection needs availability, hold creation, checkout, and the search-to-seat flow | `ui-ux` §5 |
| M22 | M11, M15, M19, M21 | Return handling needs booking status and reconcile; bookings UI needs checkout entry | `architecture` §6.6 |
| M23 | M17, M18, M19, M22 | Admin/Operator screens need admin APIs, tickets, role gating, and the shell | `ui-ux` §7 |

---

## 7. Task sequence and gates

Each gate starts only after its prerequisites pass their exit criteria. Gates within the same phase may overlap where the parallel-work section (§9) says so.

| Gate | Work | Entry criteria | Exit criteria (unblocks) | Source |
|---|---|---|---|---|
| G0 | Design approval and blocking decisions | This map reviewed | Supersessions accepted; the verification items that gate a phase are answered or explicitly deferred; no open conflict on roles | `architecture` §10–11; `api-specification` §18 |
| G1 | Foundation: M0–M3 | G0 | Env validation, Mongo connection + transaction helper, indexes, and lib helpers pass unit tests | `architecture` §5 |
| G2 | Authentication: M4–M5 | G1 | Sign-up/in/out, token, JWKS, session fallback, and RBAC tests pass | `architecture` §4 |
| G3 | Catalog core: M6 | G1; G2 for HTTP routes | Stations, trains, coaches, seats, routes, and `routes.pairs` are correct | `api-specification` §15.2–15.4 |
| G4 | Schedules and seeding: M7 | G3 | Schedule creation validates BR3/BR4; publish seeds one inventory document per seat | `api-specification` §15.5 |
| G5 | Inventory: M9 | G4 | Atomic acquire/confirm/release passes the concurrency cases | `seat-allocation` §Test Cases; `database-design` §7 |
| G6 | Bookings: M11, then M10 | G2, G5 | Booking + PNR + quota + idempotent replay work; expiry (lazy and sweeper) is consistent | `architecture` §6.2–6.3 |
| G7 | Payment records: M12 | G6 | One active attempt and one success per booking are enforced by indexes | `database-design` §8.2 |
| G8 | Checkout: M13 | G7 | Session creation, amount from DB, `tran_id = pnr`, host allowlist, and lease behaviour pass | `api-specification` §13.2 |
| G9 | IPN and finalize: M14–M15 | G8 | Public form IPN validates, duplicates are idempotent, and confirmation is all-or-nothing | `api-specification` §13.3; `database-design` §12.2 |
| G10 | Outbox and tickets: M16–M17 | G9 | Ticket email/PDF and Operator validation work only for confirmed bookings | `architecture` §6.8 |
| G11 | Admin operations: M18 | G6, G7, G9, G10 | Admin lists, refunds, reports, users, and audit are functional and audited | `api-specification` §15 |
| G12 | Frontend integration: M19–M23 | G2, G8, G9; UI can start earlier against mocks | AC1 journey works end to end; return page never trusts URL state | `ui-ux` §5; `architecture` §6.6 |
| G13 | Hardening and acceptance | G11, G12 | AC1–AC9 pass, including concurrency and coverage; deployment checks pass | `PRD` §7; `architecture` §11 |

---

## 8. Critical path

### 8.1 The chain

The longest dependency chain to AC1 (a passenger can search, select seats, pay in sandbox, and receive an e-ticket) is:

```text
G0 design approval
  → M0 env
  → M1 Mongo + transactions
  → M2 indexes
  → M4/M5 authentication        (parallel fork with M6/M7 catalog)
  → M6 catalog                  (parallel fork with authentication)
  → M7 schedules + publish/seed
  → M9 inventory                (requires seeded documents)
  → M11 booking + PNR + quota
  → M12 payment record
  → M13 checkout session        (parallel fork with M14 IPN)
  → M14 IPN + validation        (parallel fork with M13 checkout)
  → M15 finalize                (join of M13 and M14)
  → M17 ticket + email
  → G13 acceptance
```

`M3` (lib) and `M10` (expiry job) are not drawn on the main chain, but `M3` must be ready before `M11` and `M12`, and `M10` must be ready before AC4 can be claimed as complete.

### 8.2 Why this is the critical path

- **M0 → M1 → M2** is unavoidable: every stateful module uses the Mongo client, and booking/payment correctness depends on unique indexes.
- **Authentication and catalog are the two long forks.** They can run concurrently, but booking cannot start until both are done, so the project duration is governed by the slower of the two, not their sum.
- **M7 → M9 → M11** is strictly ordered. A booking cannot be created before inventory documents exist, and inventory cannot be seeded before a schedule exists.
- **M11 → M12 → M15** is the payment spine. The booking supplies `pnr`, `totalFare`, and the hold; the payment row supplies the IPN lookup key; finalize is the only place that confirms a booking.
- **M13 and M14 are siblings, not a sequence.** Checkout and IPN can be implemented at the same time after M12, but neither alone completes a payment; M15 joins them.
- **M17 is last** because a ticket is valid only after confirmation.

### 8.3 What is *not* on the critical path

- Search UI, admin reports, audit views, and Operator UI can lag without blocking the first paid booking.
- The expire-holds job is cleanup; lazy expiry keeps correctness even if the job is late (`architecture` §10).
- Refunds and outbox retries only matter after a successful or anomalous payment exists.

---

## 9. Parallelizable work streams

| Stream | Modules | Can start after | Still blocks | Why it parallelizes | Source |
|---|---|---|---|---|---|
| Foundation | M0–M3 | G0 | Everything | No product dependency | `architecture` §3.3 |
| Authentication | M4–M5 | M1 | Protected routes, admin, frontend shell | Independent of catalog and payments | `architecture` §4 |
| Catalog + schedules | M6–M7 | M2 (data layer); M5 for admin HTTP | Search, inventory seed | Independent of auth internals and payments | `api-specification` §15 |
| Search read model | M8 | M7 + M9 read model | Frontend search | Read-only projection over catalog + inventory | `architecture` §6.1 |
| Frontend shell + search | M19–M20 | API contract; M4/M5 for real auth; M8 for real data | Checkout UI | Can be built against the contract and mocks | `architecture` §3.1 |
| Inventory | M9 | M7 | Booking, availability | Independent of payments | `database-design` §7 |
| Booking | M11 | M5, M7, M9 | Payments, checkout | Needs both auth and inventory, but not the gateway | `architecture` §6.2 |
| Payment records | M12 | M11 | Checkout, IPN | Pure database + idempotency work | `database-design` §8 |
| Checkout | M13 | M12 | Payment E2E | Gateway initiation only | `architecture` §6.4 |
| IPN | M14 | M12 | Payment E2E | Gateway callback only | `architecture` §6.5 |
| Finalize | M15 | M13 or M14 plus M9 | Tickets, refunds | Shared by IPN and reconcile | `database-design` §12.2 |
| Outbox + tickets | M16–M17 | M15 | Email/PDF, Operator | Post-confirmation side effects | `architecture` §9.3 |
| Admin operations | M18 | M6, M11, M12, M15 | Admin UI | Consumes data that already exists | `api-specification` §15 |
| Frontend checkout + return | M21–M22 | M20 + M11/M13/M15 | Admin UI | UI can proceed per screen as endpoints land | `ui-ux` §5 |
| Hardening | Logging, rate limits, security headers, metrics | M3 | Release | Cross-cutting, no product dependency | `architecture` §9 |

---

## 10. SSLCommerz integration dependency chain

The payment flow is the highest-coupling part of the system. Each step below is a prerequisite for the next; the handler that violates the order creates an ambiguous or double-charged state.

| Step | Module | Prerequisite that must already be true | Failure handling | Source |
|---|---|---|---|---|
| 1. Booking and PNR generation | M11 | Schedule bookable, segment valid, seats locked in the same transaction | `503 PNR_GENERATION_FAILED` after collision retries; transaction aborts on any seat conflict | `architecture` §6.2; `database-design` §6.3; `api-specification` §12.2 |
| 2. Seat reservation and expiration | M9, M10 | One `seat_inventory` document per seat; intervals carry `heldUntil = now + 10 min` | `409 SEAT_UNAVAILABLE`; expired holds are ignored on read; sweeper is cleanup only | `architecture` §6.3; `database-design` §7 |
| 3. Payment record creation | M12 | Booking `held` and unexpired; amount read from `bookings.totalFare`; `transactionId = pnr`; unique indexes in place | Row is committed as `initiating` **before** the gateway call; a partial unique index prevents two active attempts | `database-design` §8.1–8.2; `api-specification` §13.2 |
| 4. SSLCommerz session initiation | M13 | Valid sandbox/live credentials; `initiating` row; `GatewayPageURL` host allowlist | `502 GATEWAY_REJECTED`, `504 GATEWAY_TIMEOUT`, `503 GATEWAY_UNAVAILABLE`; ambiguous attempts keep a 30-second lease and are queried before retry | `architecture` §6.4; `api-specification` §13.2 |
| 5. IPN validation | M14 | Payment lookup by `tran_id`; public form-encoded route mounted before JSON-only assumptions; store id matches; Order Validation API reachable | Unknown `tran_id` → 404; bad store → 400; validation outage → 503 with no state change; amount/currency mismatch → `amount_mismatch` + refund | `architecture` §6.5; `api-specification` §13.3 |
| 6. Booking confirmation | M15 | Verified validation payload; booking still `held` and `holdExpiresAt > now`; **every** seat interval still held; quota transition possible | All-or-nothing transaction; any missed seat aborts. Duplicate success, paid-after-expiry, and mismatch route to refund, never to confirmation | `database-design` §12.2; `architecture` §7 |

```mermaid
flowchart LR
  B["1. Booking created, PNR issued"] --> S["2. Seat intervals held with heldUntil"]
  S --> P["3. Payment row inserted, status initiating, transactionId = PNR"]
  P --> G["4. SSLCommerz session, GatewayPageURL + sessionkey"]
  G --> I["5. IPN received, form POST, no user auth"]
  I --> V["6. Order Validation API, val_id and field checks"]
  V --> C["7. Finalize transaction, booking confirmed, seats confirmed, payment success"]
  C --> T["8. Outbox, ticket PDF + email"]
  V -->|"amount or currency mismatch"| R["Refund and admin alert"]
  C -->|"hold expired, duplicate, or terminal booking"| R
```

Rules that make the chain safe (all from the source documents):

- The payment row exists before the gateway call, so a legitimate IPN can always resolve `tran_id` (`database-design` §8.1).
- The browser redirect is never evidence of payment; only the Order Validation API result plus database comparison can confirm (`architecture` §6.5–6.6).
- A booking is never confirmed unless every seat interval is confirmed in the same transaction (`database-design` §9.3 invariant 6).
- A late valid payment for an expired or cancelled booking is refunded, never used to revive it (`architecture` §6.5, §7).
- Duplicate IPNs and reconcile calls share the same finalize path, so the database decides the winner (`database-design` §12.2, §13).
- Two live gateway sessions for one booking are forbidden; the `active` partial unique index and initiation lease enforce this (`database-design` §8.2).

---

## 11. High-risk dependencies and integration points

| ID | Risk or integration point | Why it is high risk | Affects | Required check or mitigation | Source |
|---|---|---|---|---|---|
| R1 | Auth handler must mount **before** `express.json()` | A wiring mistake breaks both Better Auth cookies and the form-encoded IPN route | M4, M5, M14, M19 | Integration test signs in and posts an IPN in the same running app; assert no 415/401 regression | `architecture` §4.2, §6.5 |
| R2 | Mongo transactions and `E11000` inside a transaction | Standalone Mongo has no transactions; an in-transaction duplicate aborts the session and cannot be retried in place | M1, M9, M11, M15 | Run local single-node replica set; inspect index name at the transaction boundary; force a duplicate-key test | `architecture` §5.1–5.2; `database-design` §7.4 |
| R3 | PNR ↔ `tran_id` retry | Attempt 1 uses the PNR; retry uses `PNR-Rn`; the gateway’s acceptance of a reused `tran_id` is unverified | M11, M12, M13, M14 | Verify in sandbox before enabling retries; assert `transactionId` length and uniqueness | `architecture` §11 item 1; `database-design` §6.3; `api-specification` §18 item 1 |
| R4 | Inventory seeding before bookable | Booking is a pure conditional update; a missing document is a data-integrity fault, not “available” | M7, M9, M11 | Publish/repair counts must equal expected seats; deleting one document must yield `503 INVENTORY_NOT_SEEDED` | `database-design` §7.1, §7.3; `api-specification` §15.5 |
| R5 | Segment overlap correctness | A wrong overlap predicate silently double-books or wrongly rejects | M8, M9, M11 | Run the seven concurrency cases; test non-overlapping segments on one seat and exact-boundary cases | `seat-allocation` §Test Cases; `database-design` §7.2 |
| R6 | Money as Decimal128 vs paisa | Float comparison can confirm the wrong amount; gateway strings must be fixed 2-decimal | M3, M12, M14, M15 | Tamper the IPN amount and assert `amount_mismatch`; unit-test paisa conversion for representative values | `architecture` §5.4; `database-design` §14.1 |
| R7 | Idempotency scoping and indexes | A global key would collide across users; a missing payload hash would replay the wrong body | M2, M11, M12, M13 | Replay same key/payload → same result; different payload → 409; two users may share a key | `api-specification` §7; `database-design` §11 |
| R8 | One active attempt, one success | Two sessions or two confirmed payments create double charges | M12, M15, M16 | Partial unique indexes plus explicit duplicate-payment refund test | `database-design` §8.1–8.2, §9.3 |
| R9 | IPN is public and form-encoded | Accepting JSON or requiring a cookie silently drops legitimate callbacks; trusting the payload confirms fraud | M14 | Send a JSON body and assert 415; send a valid form with no auth and assert processing; assert `card_no` is discarded | `api-specification` §13.3, §17.5 |
| R10 | Order Validation API availability | Timeout or 5xx must not change state, or a retry could double-process | M14, M15 | Stub 5xx/timeout; assert 503 and no state change; retry after recovery confirms once | `architecture` §6.5; `api-specification` §13.3 |
| R11 | Concurrent IPN and finalize | Ten identical callbacks must produce one confirmation and nine no-ops | M14, M15 | Fire concurrent duplicate IPNs; assert one `success`, one set of seats, one ticket job | `database-design` §13.2–13.3 |
| R12 | Refund API availability and identifiers | The refund endpoint and required identifiers (`bank_tran_id` vs `val_id`) are unverified; partial refunds may be unsupported | M15, M16, M18 | Verify in sandbox before enabling; keep `refund_pending` and retry via outbox; never lose the obligation | `architecture` §11 item 7; `api-specification` §18 item 4 |
| R13 | Expiry correctness vs Vercel cron | A 30-second sweep is impossible; correctness must not depend on the job | M9, M10, M11 | Disable the cron and assert an expired hold is still treated as free on read; then assert the sweeper persists it | `architecture` §10; `database-design` §7.2 |
| R14 | Outbox delivery | Ticket email, refund, and alerts are side effects; a lost job is invisible to the user | M15, M16, M17, M18 | Dedupe by `dedupeKey`; kill the worker after enqueue and assert one delivery on retry | `database-design` §8.4; `architecture` §9.3 |
| R15 | PDF bundle size | Chromium/Puppeteer would exceed the Vercel function limit | M17 | Use a pure-JS PDF library; check the built function stays under 250 MB | `architecture` §8.2, §11 item 8 |
| R16 | Gateway return cookies | The return may be a cross-site POST; a missing `SameSite=None; Secure` session loses the logged-in state | M4, M19, M22 | Verify the return method and cookie attributes; otherwise show the public “sign in to view” state | `architecture` §4.2, §6.6, §11 item 9 |
| R17 | Role model conflict | Business rules mention Finance and Super admin roles that the PRD/architecture role enum does not include | M5, M18, M23 | Resolve before admin RBAC ships; do not infer a fourth role in code | `business-rules` BR35–BR38 vs `PRD` §2, `architecture` §4.2 |
| R18 | Stale discovery report | It names Stripe and defers refunds, contradicting the approved stack | Planning only | Treat `PRD`/`architecture`/`api-specification` as authoritative; do not add Stripe work | `PROJECT_DISCOVERY_REPORT.md` line 24 |

---

## 12. Verification gates before implementation sign-off

These are the open items from the architecture and API documents, mapped to the module and gate they block. They are not new requirements; they are checks that must pass before the affected gate is declared done.

| Verification | Blocks | Gate | Source |
|---|---|---|---|
| Duplicate `tran_id` re-initiation behaviour | M13, M14 | G8 | `architecture` §11 item 1; `api-specification` §18 item 1 |
| Better Auth Mongo adapter IDs and model mapping | M4 | G2 | `architecture` §11 item 2; `api-specification` §18 item 6–7 |
| Next rewrite and `Set-Cookie` survival | M4, M19 | G2, G12 | `architecture` §11 item 3; `api-specification` §18 item 9 |
| JWKS cold-start and session fallback | M5 | G2 | `architecture` §11 item 4 |
| Cron plan (Vercel Pro 1/min or external 30 s) | M10 | G6 | `architecture` §11 item 5 |
| Segment fare proration decision | M7, M11 | G4, G6 | `architecture` §11 item 6 |
| Refund API access and identifiers | M16, M18 | G10, G11 | `architecture` §11 item 7; `api-specification` §18 item 4 |
| PDF library and bundle size | M17 | G10 | `architecture` §11 item 8 |
| Gateway return method and cookie attributes | M22 | G12 | `architecture` §11 item 9 |
| IPN 4xx retry behaviour | M14 | G9 | `api-specification` §18 item 2 |
| Gateway session TTL | M13, M15 | G8, G9 | `api-specification` §18 item 3 |
| Transaction Query API response mapping | M13, M15 | G8, G9 | `api-specification` §18 item 5 |
| `product_profile` acceptance | M13 | G8 | `api-specification` §18 item 8 |
| IPN IP allowlist availability | M14 | G9 | `api-specification` §18 item 10 |

---

## 13. Related documents

- `PROJECT_DISCOVERY_REPORT.md` — roles, MVP flows, deferred features. Older provider/refund statements are superseded; see §1.
- `docs/PRD.md` — objectives, functional requirements, MVP scope, acceptance criteria.
- `docs/workflows.md` — passenger, payment, cancellation, and admin flows.
- `docs/business-rules.md` — BR1–BR39.
- `docs/seat-allocation.md` — concurrency goals and the seven test cases; its locking algorithm is superseded by `docs/database-design.md` §7.
- `docs/architecture.md` — module layout, auth, domain flows, deployment, supersessions, verification items.
- `docs/database-design.md` — collections, indexes, status transitions, transactional finalization.
- `docs/api-specification.md` — endpoint contract, permissions, errors, payment semantics.
- `docs/ui-ux.md` — routes, screens, and client states that consume the API.
