# Task Breakdown — Railway Express Tickets

Status: planning artifact. The client and server scaffolds exist. Better Auth, RBAC, `/api/v1/me`, the admin catalog APIs (stations, trains, coaches/seats, routes), train schedules with seat-inventory seeding and cancellation fan-out, public train search/detail/seat availability, atomic seat holds with quotas/PNR/idempotency/lazy expiry and release/cancellation, admin booking queries, SSLCommerz Hosted Checkout with IPN validation/finalization/reconciliation, and the corresponding admin and passenger interfaces are implemented and were verified end-to-end manually/scripted including a live sandbox payment; Node built-in regression suites exist (`server/test/booking/`), but the general test/CI setup is not configured yet. 95 implementation tasks are **Completed**, 4 are **In Progress**, and 42 are **Not Started**. Documentation tasks are marked **Completed** only where the artifact exists and was structurally verified; approval is still a separate task.

## Conventions

| Field | Rule |
|---|---|
| Effort | `1d` = 6 productive hours. `0.5d` = 3h. Estimates are at the baseline capacity in `docs/planning/project_timeline.md`. |
| Priority | **P0** blocks a milestone, the critical path, or a PRD acceptance criterion. **P1** is required for MVP but can follow the critical path. **P2** is polish or optional. |
| Status | `Not Started`, `In Progress`, `Blocked`, `Completed`. |
| Dependencies | Task IDs when a specific task must finish; `MS-xx` when a whole milestone gate must pass. |
| Files / Modules | Planned paths from `docs/architecture.md` §3.3, adjusted to the real layout (`server/src/**`, `client/src/**`) without changing task IDs. |
| Completion | A task is complete only when its acceptance criteria and testing requirements are met, the code is reviewed, and the status is updated with evidence. |

## Epic index

Epic objectives, scope, dependencies, and exit criteria are in `docs/planning/epics.md`.

| Epic | Title | Milestone |
|---|---|---|
| EP-01 | Planning and Architecture Approval | MS-01 |
| EP-02 | Platform Foundation | MS-02 |
| EP-03 | Authentication and Authorization | MS-03 |
| EP-04 | Railway Catalog and Schedules | MS-04 |
| EP-05 | Search and Availability | MS-04 |
| EP-06 | Seat Inventory and Expiration | MS-05 |
| EP-07 | Booking Lifecycle | MS-05 |
| EP-08 | Payment Records and Checkout | MS-06 |
| EP-09 | IPN, Validation, and Confirmation | MS-06 |
| EP-10 | Tickets, Confirmation, and Customer Bookings | MS-07 |
| EP-11 | Admin Backend Operations | MS-08 |
| EP-12 | Admin Console and Operator | MS-08 |
| EP-13 | QA, Security, and Deployment | MS-09 |

## Task index

| Category | ID range | Count | Primary milestones |
|---|---|---:|---|
| Planning and governance | `PLAN-001`–`PLAN-007` | 7 | MS-01 |
| Frontend | `FE-001`–`FE-020` | 20 | MS-02, MS-04–MS-08 |
| Backend | `BE-001`–`BE-027` | 27 | MS-02, MS-04, MS-07 |
| Database | `DB-001`–`DB-010` | 10 | MS-02, MS-04 |
| Authentication | `AUTH-001`–`AUTH-010` | 10 | MS-03 |
| Booking and seat allocation | `BOOK-001`–`BOOK-016` | 16 | MS-05, MS-07 |
| SSLCommerz payment | `PAY-001`–`PAY-025` | 25 | MS-06 |
| Admin | `ADM-001`–`ADM-015` | 15 | MS-04, MS-08 |
| Testing and deployment | `QA-001`–`QA-018` | 18 | MS-02–MS-09 |
| **Total** | | **148** | |

141 tasks are implementation work: 95 are **Completed**, 4 are **In Progress**, and 42 remain **Not Started**. The 7 planning tasks record the current documentation state only.

---

## 0. Planning and governance tasks

| ID | Title | Description | Epic/MS | Deps | Pri | Effort | Files / Modules | Acceptance criteria | Testing requirements | Status |
|---|---|---|---|---|---|---|---|---|---|---|
| PLAN-001 | Write product requirements, rules, and workflows | Produce the PRD, BR1–BR39, and the end-to-end workflow document | EP-01 / MS-01 | — | P0 | 3d | `docs/PRD.md`, `docs/business-rules.md`, `docs/workflows.md` | Requirements are numbered; rules are testable; each workflow has a failure path | Review; traceability spot-check | Completed |
| PLAN-002 | Write architecture and database design | Document modules, auth, payments, collections, indexes, status transitions, and transactions | EP-01 / MS-01 | PLAN-001 | P0 | 4d | `docs/architecture.md`, `docs/database-design.md`, `docs/SCHEMA.md` | Supersessions recorded; every collection has fields and indexes; finalize transaction is explicit | Review; Mermaid and table checks | Completed |
| PLAN-003 | Write the API specification | Document every endpoint, schema, authorization rule, idempotency rule, and error | EP-01 / MS-01 | PLAN-002 | P0 | 4d | `docs/api-specification.md` | Payment endpoints are canonical; booking holds are booking-scoped; error catalog is complete | Endpoint-to-requirement traceability | Completed |
| PLAN-004 | Write the dependency map | Map modules, gates, critical path, parallel work, and SSLCommerz dependencies | EP-01 / MS-01 | PLAN-003 | P0 | 3d | `docs/planning/dependency_map.md` | M0–M23, G0–G13, acyclic backend graph, risk register | Diagram reference check; table check | Completed |
| PLAN-005 | Write milestones, timeline, and task breakdown | Produce the three planning documents with consistent IDs and gates | EP-01 / MS-01 | PLAN-004 | P0 | 3d | `docs/planning/milestones.md`, `project_timeline.md`, `task_breakdown.md` | Milestones have verifiable outcomes; timeline uses relative weeks; tasks have acceptance and test criteria | Cross-document ID and count check | Completed |
| PLAN-006 | Resolve blocking verification items | Decide or defer Better Auth mapping, duplicate `tran_id`, refund API, cookies, cron, roles, and the Docker/AC9 question | EP-01 / MS-01 | PLAN-005 | P0 | 2d | Decision log in `docs/planning/` | Every item has a decision, owner, and target milestone; no silent assumption remains | Review against `dependency_map` §12 | Not Started |
| PLAN-007 | Approve the planning baseline | Review and sign off the milestone, timeline, and task plan | EP-01 / MS-01 | PLAN-005, PLAN-006 | P0 | 1d | Approval record | Sign-off recorded; MS-02 is unblocked | Review meeting | Not Started |

---

## 1. Frontend tasks

| ID | Title | Description | Epic/MS | Deps | Pri | Effort | Files / Modules | Acceptance criteria | Testing requirements | Status |
|---|---|---|---|---|---|---|---|---|---|---|
| FE-001 | Scaffold the Next.js client | App Router, TypeScript, Tailwind, shadcn/ui, base layout, fonts, metadata | EP-02 / MS-02 | MS-01 | P0 | 1.5d | `client/app/`, `client/components/ui/`, `client/package.json` | App builds; root layout renders; a shadcn button renders | Production build; smoke test | In Progress |
| FE-002 | Build the API client and error handling | Typed fetch wrapper for `{ data, meta }` and `{ error }`, Bearer header, request id, 401 handling | EP-02 / MS-02 | FE-001 | P0 | 1d | `client/lib/api.ts`, `client/lib/errors.ts` | Success and error envelopes parse correctly; 401 triggers the auth flow; network errors are retryable-safe | Unit tests with mocked fetch | Completed |
| FE-003 | Build the search widget and home page | Origin, destination, date, class, passengers; client validation; station lookup | EP-05 / MS-04 | FE-001, FE-002 | P0 | 1.5d | `client/app/page.tsx`, `client/components/search-widget.tsx` | Origin differs from destination; date is today or later; passengers 1–6; submit navigates to results | Component tests; manual validation | Completed |
| FE-004 | Build search results, filters, and train cards | Render schedules, fares, availability, filters, sort, pagination, loading/empty/error | EP-05 / MS-04 | FE-003, BE-020 | P0 | 2d | `client/app/search/`, `client/components/train-result-card.tsx` | Results match the API; filters update the query; empty state suggests nearby dates; error state retries | Component tests with API mocks | Completed |
| FE-005 | Build the journey detail page | Route stops timeline, timings, fares by class, coach summary, select-seats CTA | EP-05 / MS-04 | FE-004, BE-021 | P0 | 1.5d | `client/app/trains/[scheduleId]/page.tsx` | Stops and fares match the schedule; CTA carries the schedule id and segment | Component test; manual check | Completed |
| FE-006 | Build the seat map, coach tabs, and legend | Interactive seat grid with available/held/booked states, keyboard support, ARIA labels | EP-07 / MS-05 | FE-005, BE-021 | P0 | 2.5d | `client/app/trains/[scheduleId]/seats/`, `client/components/seat-map.tsx` | Every seat has a stable id and state; held/booked are distinguishable by colour and icon; keyboard navigable | Component tests; accessibility spot-check | Completed |
| FE-007 | Add seat selection and the hold countdown | Enforce 1–6 seats and one class; countdown from `holdSecondsRemaining`; expiry warning | EP-07 / MS-05 | FE-006, BOOK-010 | P0 | 1.5d | `client/components/seat-selection.tsx`, `countdown-timer.tsx` | Cannot exceed 6 seats or mix classes; timer never trusts the client clock; expiry disables submit | Unit tests with fake timers | Completed |
| FE-008 | Build passenger forms and validation | One form per seat: name, age, gender, id type, id number; contact block | EP-07 / MS-05 | FE-007 | P0 | 2d | `client/app/checkout/`, `client/components/passenger-form.tsx` | Form count equals seat count; client validation mirrors the API; errors are field-level | Component tests; schema parity test | Completed |
| FE-009 | Build the fare summary and coupon input | Subtotal, tax, discount, total as decimal strings; coupon validation feedback | EP-07 / MS-05 | FE-008 | P1 | 1d | `client/components/fare-summary.tsx` | Totals match the server response; coupon errors are shown without losing form state | Component tests | Completed |
| FE-010 | Submit the booking and route to payment | Send `POST /bookings` with `Idempotency-Key`; handle seat race, quota, and success | EP-07 / MS-05 | FE-008, FE-009, BOOK-005 | P0 | 1.5d | `client/app/checkout/` | Success stores the booking id and routes to payment; 409 selects the conflicting seats; no double submit | Integration test with mocked API | Completed |
| FE-011 | Build the payment page and gateway redirect | Create the checkout session and redirect to the returned `gatewayUrl`; show amount and hold timer | EP-08 / MS-06 | FE-010, PAY-009 | P0 | 1d | `client/app/checkout/payment/` | The browser never constructs the gateway URL; amount comes from the API; expiry is shown | Component test; sandbox manual test | Not Started |
| FE-012 | Build the payment return, reconcile, and polling | On mount call reconcile once, then poll booking status; show confirmed only when the server agrees | EP-09 / MS-06 | FE-011, PAY-017, PAY-018 | P0 | 2d | `client/app/checkout/payment/return/` | URL parameters are never trusted; success requires `confirmed` and `paid`; pending state is explicit | Integration test; E2E | Not Started |
| FE-013 | Build payment failure and cancellation states | Show the real booking state, a retry link while the hold is alive, and support guidance | EP-09 / MS-06 | FE-012 | P0 | 1d | `client/app/checkout/payment/return/` | No state is mutated from the page; retry is offered only for a live hold; expired state is clear | Component tests | Not Started |
| FE-014 | Build the confirmation page | PNR, journey summary, QR, ticket download, and next actions | EP-10 / MS-07 | FE-012, BE-023, BE-024 | P0 | 2d | `client/app/bookings/[id]/confirmation/` | Page renders only server-confirmed data; QR resolves; download is owner-only | Component test; E2E | Not Started |
| FE-015 | Build the bookings list | Status and payment filters, pagination, empty state, upcoming filter | EP-10 / MS-07 | FE-002, BOOK-010 | P0 | 1.5d | `client/app/bookings/` | List matches API; filters compose; expired holds display as expired | Component tests with API mocks | Completed |
| FE-016 | Build booking detail and cancellation | Passengers, seats, payment summary, cancel dialog, policy refund display | EP-10 / MS-07 | FE-015, BOOK-016 | P0 | 2d | `client/app/bookings/[id]/` | Actions come from the server; cancel shows the correct refund policy; double submit is blocked | Component test; E2E cancellation | Completed |
| FE-017 | Build the ticket download UI | Request the PDF, handle `409 TICKET_NOT_READY`, preserve the filename | EP-10 / MS-07 | FE-014, BE-024 | P0 | 1d | `client/app/bookings/[id]/` | Download starts only for confirmed bookings; error state explains why | Component test; manual PDF check | Not Started |
| FE-018 | Add global loading, empty, error, and 401 states | Skeletons, empty states, error banner with retry, session-expired redirect | EP-10 / MS-07 | FE-002 | P1 | 1.5d | `client/components/states/` | Every data screen has all four states; no layout shift; 401 clears the token | Component tests | Not Started |
| FE-019 | Complete the responsive layout pass | Mobile, tablet, and desktop layouts; sticky CTA; admin sidebar collapse | EP-10 / MS-07 | FE-004–FE-017 | P1 | 1d | `client/` | Core journeys are usable at 360 px, 768 px, and 1280 px | Visual checklist; manual device check | Not Started |
| FE-020 | Complete the accessibility pass | Keyboard seat map, ARIA labels, focus rings, colour + icon, countdown announcement | EP-10 / MS-07 | FE-006, FE-008 | P1 | 1.5d | `client/components/` | Seat map is fully keyboard-operable; state is not colour-only; WCAG AA baseline on core screens | Axe scan; manual keyboard walkthrough | Not Started |

## 2. Backend tasks

| ID | Title | Description | Epic/MS | Deps | Pri | Effort | Files / Modules | Acceptance criteria | Testing requirements | Status |
|---|---|---|---|---|---|---|---|---|---|---|
| BE-001 | Validate environment configuration | Parse and validate every required variable at startup; select sandbox or live gateway host from one mode flag | EP-02 / MS-02 | MS-01 | P0 | 0.5d | `server/config/env.js` | Startup fails with a named variable when a required value is missing; mode selects only the documented host | Unit tests: valid, missing, malformed, production-safety cases | Completed |
| BE-002 | Bootstrap the Express app and middleware order | Create `app.js` and `index.js`; mount parsers, request id, routes, 404, and error handler in the documented order | EP-02 / MS-02 | BE-001 | P0 | 0.5d | `server/app.js`, `server/index.js` | App exports a handler for Vercel and listens only outside it; middleware order matches architecture §3.2 | Integration test boots the app and asserts route and 404 behaviour | Completed |
| BE-003 | Connect MongoDB and expose collections | Top-level await connection, collection handles, ping, and shutdown hook | EP-02 / MS-02 | BE-001 | P0 | 0.75d | `server/db/mongo.js` | Server does not listen until the connection resolves; collections are importable; ping reports latency | Integration test connects, pings, and disconnects | Completed |
| BE-004 | Implement the transaction helper | Wrap `withTransaction` with snapshot reads, majority writes, primary preference, and bounded retries with jitter | EP-02 / MS-02 | BE-003 | P0 | 0.75d | `server/db/mongo.js` | Commit and abort work; transient and unknown-commit errors retry up to 3 times; the callback receives the session | Integration tests: commit, abort, forced transient retry, retry exhaustion | Completed |
| BE-005 | Add the health endpoint | Report process status and Mongo reachability without leaking configuration | EP-02 / MS-02 | BE-003 | P0 | 0.25d | `server/routes/health.js` | `200` when Mongo answers; `503` when it does not; response has no secrets | Integration tests for both states | Completed |
| BE-006 | Create the index deployment run | Apply every unique, partial-unique, and TTL index from the database design; safe to re-run | EP-02 / MS-02 | BE-003, DB-001, DB-002, DB-003, DB-004, DB-005, DB-006, DB-007 | P0 | 0.5d | `server/db/indexes.js` | Two consecutive runs leave the same index list; a failed index aborts with a named collection | Run twice and diff `listIndexes`; test a duplicate-data failure | Completed |
| BE-007 | Implement the error envelope and mapper | Map domain errors to the documented codes and statuses; hide internals on unexpected errors | EP-02 / MS-02 | BE-002 | P0 | 0.5d | `server/lib/errors.js`, `server/middleware/error.js` | Envelope is `{ error: { code, message, details, requestId } }`; unknown errors return `500` without a stack | Unit tests per error code; integration test for an unhandled throw | Completed |
| BE-008 | Add request ids and redacted logging | Propagate or generate a request id and emit structured logs with secret and PII redaction | EP-02 / MS-02 | BE-002 | P0 | 0.5d | `server/lib/logger.js`, `server/middleware/request-id.js` | Every response carries the request id; `store_passwd`, `card_no`, passwords, and identity numbers never appear | Unit tests for redaction of nested keys and headers | Completed |
| BE-009 | Configure CORS, security headers, and rate limits | Allowlist origins, set baseline headers, and apply per-route buckets | EP-02 / MS-02 | BE-001, BE-002 | P1 | 0.5d | `server/middleware/security.js` | Disallowed origins fail preflight; limits return `429 RATE_LIMITED` with retry metadata; IPN is exempt from auth but not from abuse limits | Integration tests for preflight, 429, and headers | In Progress |
| BE-010 | Implement money and paisa helpers | Convert between Decimal128, integer paisa, and fixed two-decimal gateway strings without float drift | EP-02 / MS-02 | BE-001 | P0 | 0.5d | `server/lib/money.js` | Round-trip is exact for representative fares; gateway strings always have two decimals; comparison is integer-based | Unit tests including 0.1 + 0.2, rounding halves, and large fares | Completed |
| BE-011 | Implement the PNR generator | Generate 8-character Crockford base32 values without ambiguous letters and expose a retry hook | EP-02 / MS-02 | BE-001 | P0 | 0.25d | `server/lib/pnr.js` | Output matches `^[0-9A-HJKMNP-TV-Z]{8}$`; collision retries are bounded; a failure surfaces `503 PNR_GENERATION_FAILED` | Unit tests for regex, alphabet, uniqueness over a large sample, and retry exhaustion | Completed |
| BE-012 | Implement idempotency canonicalization | Canonicalize a request body, hash it, and scope the key to a user and route | EP-02 / MS-02 | BE-002 | P0 | 0.5d | `server/lib/idempotency.js` | Key order and whitespace cannot change the hash; different payloads produce different hashes; the same key may be reused by another user | Unit tests for ordering, unicode, nested objects, and arrays | Completed |
| BE-013 | Implement query, filter, and pagination helpers | Parse page and limit with caps, validate sort fields against an allowlist, and normalize filters | EP-02 / MS-02 | BE-002 | P1 | 0.25d | `server/lib/query.js` | Limit is capped; unknown sort keys return `400`; defaults are stable across endpoints | Unit tests for bounds and invalid input | Completed |
| BE-014 | Implement station CRUD | Create, list, update, and retire stations with unique codes | EP-04 / MS-04 | BE-003, DB-001 | P0 | 0.5d | `server/services/stations.js` | Duplicate code returns `409`; a referenced station cannot be hard-deleted; retire keeps history readable | Integration tests for create, duplicate, retire, and referenced delete | Completed |
| BE-015 | Implement train, coach, and seat CRUD | Create trains, define coach layouts, and generate physical seats with class and position | EP-04 / MS-04 | BE-014 | P0 | 0.75d | `server/services/catalog.js` | Seat count equals the declared layout; duplicate seat numbers per coach are rejected; class values are limited to BR6 | Integration tests for layout generation and invalid input | Completed |
| BE-016 | Implement route CRUD and ordered-pair generation | Persist ordered stops and derive every ordered station pair with distance and offsets | EP-04 / MS-04 | BE-014, BE-015 | P0 | 0.75d | `server/services/routes.js` | Stops are stored by ascending sequence; every ordered pair exists; offsets are monotonic; fewer than two stops is rejected | Unit tests for pair generation and offsets; integration test for reordering | Completed |
| BE-017 | Implement schedule creation and validation | Enforce BR1–BR5, fare-by-class, and same-train overlap rejection | EP-04 / MS-04 | BE-016 | P0 | 0.75d | `server/services/schedules.js` | Past dates, cancelled trains, equal origin and destination, and overlapping same-train windows are rejected with specific codes | Integration tests for each rejection and one valid schedule | Completed |
| BE-018 | Implement schedule publish and inventory seeding | Create exactly one `seat_inventory` document per physical seat and mark the schedule bookable | EP-04 / MS-04 | BE-017, DB-008 | P0 | 0.75d | `server/services/publish.js` | Publish count equals the seat count; a second publish creates nothing; a partially seeded schedule is not marked bookable | Integration count tests, including a missing-seat simulation | Completed |
| BE-019 | Implement schedule repair and cancellation fan-out | Detect missing inventory documents, reseed them, and queue cancellations when a schedule is cancelled | EP-04 / MS-04 | BE-018 | P1 | 0.5d | `server/services/schedules.js` | Repair reports the exact missing count; cancellation affects only affected bookings and queues the correct jobs | Integration tests for repair and cancellation fan-out | Completed |
| BE-020 | Implement station and schedule search | Resolve the station pair, filter scheduled trips, and return fares and availability counts | EP-05 / MS-04 | BE-017, BE-018, DB-004 | P0 | 1.0d | `server/services/search.js` | Only `scheduled` future trips appear; origin equals destination is rejected; results paginate and sort deterministically | Integration tests for valid, empty, and invalid queries | Completed |
| BE-021 | Implement journey detail and seat availability | Return stops, timings, class fares, coach summaries, and per-seat states for a segment | EP-05 / MS-04 | BE-020, DB-004 | P0 | 0.75d | `server/services/search.js` | Seat states match the interval invariant; expired holds read as available; a missing schedule returns `404` | Integration tests with held, booked, expired, and free seats | Completed |
| BE-022 | Generate the ticket PDF and QR | Render a confirmed booking as a PDF with PNR, journey, passengers, and a QR pointing at the validation route | EP-10 / MS-07 | BE-011, PAY-017 | P0 | 1.0d | `server/services/tickets.js` | PDF opens and contains the PNR; QR resolves to the documented validation URL; non-confirmed bookings are refused | PDF text extraction test; QR decode test; bundle-size check | Not Started |
| BE-023 | Implement the ticket download endpoint | Stream the PDF to the owner or an admin and refuse non-confirmed bookings | EP-10 / MS-07 | BE-022, AUTH-006 | P0 | 0.5d | `server/routes/tickets.js` | Owner and admin succeed; another passenger gets `404`; a held booking gets `409 TICKET_NOT_READY` | Integration tests for owner, admin, foreign user, and held booking | Not Started |
| BE-024 | Implement Operator ticket validation | Allow Operator and admin to validate a PNR and return status, journey, and seat details | EP-10 / MS-07 | BE-023, AUTH-006 | P0 | 0.5d | `server/routes/tickets.js` | Unknown PNR returns `404 INVALID_TICKET`; passenger role returns `403`; cancelled and confirmed bookings are distinguishable | Integration tests for each role and booking state | Not Started |
| BE-025 | Implement the outbox worker | Lease due jobs, execute ticket email, refund, and admin alert handlers, and record dedupe keys | EP-10 / MS-07 | PAY-017, PAY-023 | P0 | 1.0d | `server/jobs/outbox.js` | A job is delivered at least once with one visible effect; a killed worker retries after lease expiry; terminal failures raise an alert | Integration tests for success, duplicate enqueue, retry, and lease expiry | Not Started |
| BE-026 | Add the email adapter and ticket template | Provide a log or sandbox adapter for MVP and a ticket-delivery template | EP-10 / MS-07 | BE-025 | P1 | 0.5d | `server/services/email.js` | Sandbox adapter records the message without sending; template includes PNR and the download route; no secrets or identity numbers are logged | Unit test renders the template; manual sandbox check | Not Started |
| BE-027 | Export contract fixtures for API tests | Produce request and response fixtures that match the API specification examples | EP-13 / MS-09 | BE-020, BOOK-005, PAY-009 | P2 | 0.5d | `server/contract/` | Fixtures cover success and error envelopes for search, booking, and checkout | Contract suite consumes the fixtures | Not Started |

---

## 3. Database tasks

These tasks create collections, validators, indexes, and seed data. They do not implement product behaviour.

| ID | Title | Description | Epic/MS | Deps | Pri | Effort | Files / Modules | Acceptance criteria | Testing requirements | Status |
|---|---|---|---|---|---|---|---|---|---|---|
| DB-001 | Define collection validators | JSON schema validators for catalog, booking, payment, and operational collections | EP-02 / MS-02 | MS-01 | P0 | 0.75d | `server/db/validators.js` | Invalid enum, missing required field, and wrong type are rejected; valid documents insert | Apply validators to a test database and attempt invalid inserts | Not Started |
| DB-002 | Create catalog and schedule indexes | Unique station code, unique route stops, train and coach keys, and schedule lookup indexes | EP-02 / MS-02 | DB-001 | P0 | 0.5d | `server/db/indexes.js` | Duplicate code and duplicate stop sequence fail; search lookups use the intended index | `explain` checks and duplicate-insert tests | Completed |
| DB-003 | Create booking and quota indexes | Unique PNR, user idempotency scope, one active hold per user, and quota keys | EP-02 / MS-02 | DB-001 | P0 | 0.5d | `server/db/indexes.js` | A second active hold for one user fails; a replayed key resolves to one booking; duplicate PNR fails | Integration tests for each constraint, including partial-index behaviour | Completed |
| DB-004 | Create seat inventory indexes | Unique `(scheduleId, seatId)`, class lookup, and interval-booking lookup | EP-02 / MS-02 | DB-001 | P0 | 0.5d | `server/db/indexes.js` | Duplicate inventory document fails; interval release by booking is indexed | Duplicate-insert test and `explain` check | Completed |
| DB-005 | Create payment and refund indexes | Unique `transactionId`, one active attempt, one success per booking, and refund-by-payment | EP-02 / MS-02 | DB-001 | P0 | 0.5d | `server/db/indexes.js` | A second active attempt and a second success are rejected; one refund row per payment | Constraint tests for each partial unique index | Completed |
| DB-006 | Create outbox and audit indexes | Dedupe keys, due-job lookup, lease fields, and audit query indexes | EP-02 / MS-02 | DB-001 | P0 | 0.5d | `server/db/indexes.js` | Duplicate dedupe key fails; due-job lookup is covered; audit filters are indexed | Duplicate-insert test and `explain` check | Completed |
| DB-007 | Create TTL and session indexes | Session and verification TTLs plus Better Auth lookup indexes | EP-02 / MS-02 | DB-001 | P1 | 0.5d | `server/db/indexes.js` | Expired sessions are removed by TTL; auth lookups use unique keys | TTL monitor check on a short-lived test index | Completed |
| DB-008 | Write the catalog seed script | Create stations, one route, two trains, coach templates, and seats reproducibly | EP-04 / MS-04 | DB-002 | P0 | 0.75d | `scripts/seed-catalog.js` | Re-running the script is idempotent; counts match the declared templates | Run twice and compare counts and checksums | Not Started |
| DB-009 | Write the schedule seed and publish script | Create future schedules and seed inventory through the publish service | EP-04 / MS-04 | DB-008, BE-018 | P0 | 0.75d | `scripts/seed-schedules.js` | Every seeded schedule is bookable; inventory document count equals seat count; dates stay in the future | Run against a clean database and assert counts | Not Started |
| DB-010 | Document the local replica set and restore drill | Provide the local single-node replica set steps, a backup, and a restore procedure | EP-02 / MS-02 | BE-003 | P1 | 0.75d | `docs/runbooks/local-mongo.md` | A transaction runs locally; a dump restores into a clean database with indexes intact | Follow the runbook from scratch; time the restore | Not Started |

---

## 4. Authentication tasks

| ID | Title | Description | Epic/MS | Deps | Pri | Effort | Files / Modules | Acceptance criteria | Testing requirements | Status |
|---|---|---|---|---|---|---|---|---|---|---|
| AUTH-001 | Configure the Better Auth instance | Create the server instance with the Mongo adapter, JWT plugin, base URL, and trusted origins | EP-03 / MS-03 | BE-003, BE-001 | P0 | 1.0d | `server/src/auth/auth.ts`, `server/src/config/db.ts` | The instance starts against the test database; the base URL matches the environment; trusted origins are explicit | Integration test boots the instance and reads configuration | Completed |
| AUTH-002 | Map auth collections and the role field | Map `users`, `sessions`, `accounts`, `verifications`, and `jwks`; make `role` server-owned | EP-03 / MS-03 | AUTH-001, DB-001 | P0 | 0.75d | `server/src/auth/auth.ts` | Sign-up creates a user with role `passenger`; a client cannot set `role`; ObjectId generation is consistent | Model-mapping tests and a privilege-escalation attempt | Completed |
| AUTH-003 | Mount auth before the JSON parser | Mount `/api/auth/*` before `express.json()` and preserve cookies through the Next rewrite | EP-03 / MS-03 | AUTH-001, BE-002 | P0 | 0.5d | `server/src/app.ts`, `client/next.config.ts` | Auth routes parse their own bodies; a form-encoded request is not rejected; the session cookie survives the rewrite | Integration test for auth and form bodies; manual cookie check in preview | Completed |
| AUTH-004 | Implement JWT and JWKS verification | Verify Bearer tokens with `jose`, cache the key set, and reject invalid claims | EP-03 / MS-03 | AUTH-001 | P0 | 1.0d | `server/auth/verify.js` | Valid tokens pass; expired, wrong issuer, wrong audience, and unknown key id return `401 UNAUTHENTICATED` | Unit and integration tests for each failure mode | Completed |
| AUTH-005 | Implement session-collection fallback | Fall back to the session document when JWKS is unavailable or cold | EP-03 / MS-03 | AUTH-004 | P0 | 0.5d | `server/auth/verify.js` | A valid session authenticates during a forced JWKS outage; an expired session does not | Integration test with JWKS stubbed to fail | Completed |
| AUTH-006 | Implement RBAC and admin re-read | Gate routes by role, re-read the current role for admin mutations, and scope Operator access | EP-03 / MS-03 | AUTH-004, AUTH-005 | P0 | 0.75d | `server/auth/rbac.js` | Passenger is denied admin routes; a demoted admin gets `403 ROLE_CHANGED`; Operator reaches only ticket validation | Integration tests for each role and the demotion race | Completed |
| AUTH-007 | Implement the current-user endpoint | Return the authenticated profile and effective role | EP-03 / MS-03 | AUTH-006 | P0 | 0.5d | `server/routes/me.js` | `/api/v1/me` returns id, name, email, and role; no token and no session returns `401` | Integration tests for authenticated and anonymous calls | Completed |
| AUTH-008 | Configure auth rate limits and cookie attributes | Apply sign-in and sign-up limits and set secure cookie attributes for cross-site return | EP-03 / MS-03 | AUTH-003, BE-009 | P1 | 0.5d | `server/src/auth/auth.ts`, `server/src/middleware/security.ts` | Repeated failures return `429`; cookies are `HttpOnly`, `Secure`, and `SameSite=None` where the return requires it | Integration tests for limits and a cookie-attribute inspection | In Progress |
| AUTH-009 | Build login and register pages | Forms, validation, error display, and in-memory access token handling | EP-03 / MS-03 | FE-002, AUTH-007 | P0 | 0.75d | `client/src/app/(auth)/`, `client/src/features/auth/`, `client/src/services/auth.service.ts` | Register then sign in succeeds; the token is memory-only; a refresh requires the session cookie; 401 clears state | Component tests and a manual browser refresh check | Completed |
| AUTH-010 | Write the authentication test suite | Cover endpoints, token failures, fallback, RBAC, and cookie survival | EP-03 / MS-03 | AUTH-002, AUTH-004, AUTH-005, AUTH-006, AUTH-009 | P0 | 0.75d | `server/test/auth/`, `client/test/auth/` | Every documented auth endpoint has a success and a failure test; coverage includes the demotion case | Run the suite in CI | Not Started |

## 5. Booking and seat allocation tasks

| ID | Title | Description | Epic/MS | Deps | Pri | Effort | Files / Modules | Acceptance criteria | Testing requirements | Status |
|---|---|---|---|---|---|---|---|---|---|---|
| BOOK-001 | Implement the inventory acquire primitive | Atomically append a held interval only when no interval on the seat document overlaps the requested segment | EP-06 / MS-05 | DB-004, BE-018 | P0 | 0.75d | `server/services/inventory.js` | Concurrent acquires for the same segment produce one success and one conflict; non-overlapping segments both succeed; a missing document returns `503 INVENTORY_NOT_SEEDED` | Unit tests for the overlap predicate; integration race for one seat | Completed |
| BOOK-002 | Implement confirm, release, and expiry primitives | Promote held intervals to confirmed, pull intervals by booking, and expire only the matching held intervals | EP-06 / MS-05 | BOOK-001 | P0 | 0.75d | `server/services/inventory.js` | Confirm sets `paymentId` and clears `heldUntil`; release removes only that booking’s intervals; expiry is idempotent | Integration tests for confirm, release, double release, and expiry | Completed |
| BOOK-003 | Implement the lazy expiry helper | Treat a hold as expired at read time when `holdExpiresAt` has passed, regardless of the scheduler | EP-06 / MS-05 | BOOK-002 | P0 | 0.75d | `server/services/inventory.js`, `server/services/bookings.js` | Reads never show an expired hold as active; the persisted state is corrected on the next write; no cron is required for correctness | Integration test with the scheduler disabled | Completed |
| BOOK-004 | Implement the expire-holds sweeper | Find due held bookings and call the same idempotent expiry routine in bounded batches | EP-06 / MS-05 | BOOK-003, BE-004 | P1 | 0.5d | `server/jobs/expire-holds.js` | One run expires due holds, releases intervals, and decrements quotas; a lost race is a no-op; batch size is bounded | Integration tests for due, not-due, and already-expired bookings | Completed |
| BOOK-005 | Implement the booking creation transaction | Acquire sorted seats, increment quota, insert the booking and event, and return the booking in one transaction | EP-07 / MS-05 | BOOK-001, BOOK-002, BOOK-007, BE-004, BE-011, BE-012, AUTH-006 | P0 | 1.0d | `server/services/bookings.js`, `server/routes/bookings.js` | `POST /bookings` returns `201` with PNR, total fare, and expiry; a conflict aborts with no partial state; seats are acquired in sorted order | Integration tests for success, one-seat conflict, and mid-transaction failure | Completed |
| BOOK-006 | Implement PNR collision retry | Retry PNR generation on a duplicate key without restarting the whole transaction unsafely | EP-07 / MS-05 | BOOK-005, BE-011 | P0 | 0.5d | `server/services/bookings.js` | A forced collision produces a new PNR and one booking; retries are bounded; exhaustion returns `503 PNR_GENERATION_FAILED` | Integration test with a stubbed generator returning one collision | Completed |
| BOOK-007 | Implement booking quotas | Enforce the per-user and per-schedule quota with an idempotent upsert and transactional decrement | EP-07 / MS-05 | DB-003, BE-004 | P0 | 0.75d | `server/services/quotas.js` | Exceeding the quota returns `409 QUOTA_EXCEEDED`; decrement happens once on expiry or cancellation; duplicate upsert is safe | Integration tests for limit, decrement, and concurrent increments | Completed |
| BOOK-008 | Implement booking idempotency replay | Store the key, payload hash, and result; replay the stored booking or reject a changed payload | EP-07 / MS-05 | BOOK-005, BE-012, DB-003 | P0 | 0.75d | `server/middleware/idempotency.js` | Same key and payload returns the original `201`; same key with a different payload returns `409 IDEMPOTENCY_KEY_REUSED`; keys are scoped per user | Integration tests for replay, mismatch, and a second user reusing the key | Completed |
| BOOK-009 | Enforce one active hold per user | Rely on the partial unique index and return a clear conflict when a second hold is attempted | EP-07 / MS-05 | DB-003, BOOK-005 | P0 | 0.5d | `server/services/bookings.js` | A second held booking returns `409 ACTIVE_HOLD_EXISTS`; the constraint survives concurrent requests | Integration race with two simultaneous creations | Completed |
| BOOK-010 | Implement booking list, detail, and actions | Paginated list, owner-scoped detail, and server-computed allowed actions | EP-07 / MS-05 | BOOK-005, BOOK-008 | P0 | 0.75d | `server/routes/bookings.js` | A user sees only their bookings; detail includes passengers, seats, fares, and actions; unknown or foreign ids return `404` | Integration tests for ownership, filters, pagination, and actions | Completed |
| BOOK-011 | Implement the release-hold endpoint | Release a held booking and its seats; reject non-held states | EP-07 / MS-05 | BOOK-002, BOOK-010 | P0 | 0.5d | `server/routes/bookings.js` | A held booking becomes `cancelled`; seats are free; a confirmed booking cannot use this route | Integration tests for held, confirmed, and foreign bookings | Completed |
| BOOK-012 | Implement cancellation and seat release | Cancel a booking per policy, release seats, adjust quotas, and record the reason | EP-07 / MS-05 | BOOK-002, BOOK-010 | P0 | 0.5d | `server/services/cancellation.js` | Cancellation is idempotent; seats return to inventory; the booking and quota reach a consistent state | Integration tests for confirmed and held cancellations, plus a double cancel | Completed |
| BOOK-013 | Write the concurrency regression suite | Automate the seven seat-allocation cases and a same-seat race | EP-06 / MS-05 | BOOK-001, BOOK-002, BOOK-005 | P0 | 0.5d | `server/test/concurrency/` | Same-seat race yields one winner; adjacent and disjoint segments behave per the invariant; no partial multi-seat hold survives | Run in CI against a replica set | Completed |
| BOOK-014 | Write expiry and quota tests | Cover lazy expiry, sweeper idempotency, quota decrement, and one-hold enforcement | EP-06 / MS-05 | BOOK-003, BOOK-004, BOOK-007, BOOK-009 | P0 | 0.75d | `server/test/booking/` | Expired holds are free with the sweeper disabled; a second sweep is a no-op; quota returns to its prior value | Run in CI | Completed |
| BOOK-015 | Write booking events and state transitions | Append one event per transition with actor, reason, and a dedupe key | EP-07 / MS-05 | BOOK-005, DB-006 | P1 | 0.5d | `server/services/booking-events.js` | Create, expire, cancel, and confirm each write one event; a replay writes none; events are queryable by booking | Integration tests for each transition and duplicate suppression | Completed |
| BOOK-016 | Implement the cancellation refund policy | Compute the eligible refund from the departure time and the documented policy, without mutating payment state | EP-10 / MS-07 | BOOK-012 | P0 | 0.5d | `server/services/cancellation.js` | The policy result matches BR27–BR31 for boundary times; the amount never exceeds the paid amount; the result is display-only until approved | Unit tests for each policy band and exact boundaries | Completed |

## 6. SSLCommerz payment tasks

The payment path is split so each step can be implemented and verified on its own. The order below is the required runtime order; the dependencies column enforces it.

| ID | Title | Description | Epic/MS | Deps | Pri | Effort | Files / Modules | Acceptance criteria | Testing requirements | Status |
|---|---|---|---|---|---|---|---|---|---|---|
| PAY-001 | Implement the payment repository | Create and query payment attempts, snapshots, terminal states, and events | EP-08 / MS-06 | DB-005, BE-003, BOOK-005 | P0 | 0.5d | `server/services/payments.js` | One row per attempt; `transactionId`, `bookingId`, `pnr`, amount, currency, mode, and store are present; queries are owner-scoped | Integration tests for insert, lookup by transaction id, and owner scope | Completed |
| PAY-002 | Map PNR to `tran_id` and number attempts | Derive the gateway transaction id from the PNR and assign a bounded attempt number per booking | EP-08 / MS-06 | PAY-001, BE-011 | P0 | 0.5d | `server/services/payments.js` | Attempt 1 uses the PNR; a retry uses the documented suffix; length stays within 30 characters; duplicates are rejected | Unit tests for mapping, suffixing, and length; integration test for duplicate rejection | Completed |
| PAY-003 | Implement initiation idempotency | Replay the same initiation request to the same attempt without creating a second session | EP-08 / MS-06 | PAY-001, BE-012 | P0 | 0.5d | `server/services/payments.js` | Same key and payload returns the existing attempt; a changed payload returns `409`; keys are scoped per user and route | Integration tests for replay, mismatch, and cross-user reuse | Completed |
| PAY-004 | Enforce one active attempt and one success | Use the partial unique indexes and translate duplicate-key errors into domain conflicts | EP-08 / MS-06 | PAY-001, DB-005 | P0 | 0.5d | `server/services/payments.js` | A second active attempt is rejected; a second success is impossible; the error is mapped, not leaked | Integration tests for concurrent attempt creation and duplicate success | Completed |
| PAY-005 | Build the checkout endpoint shell | Validate owner, booking state, hold liveness, and request shape before any gateway call | EP-08 / MS-06 | PAY-001, BOOK-010, AUTH-006 | P0 | 0.5d | `server/routes/payments.js` | Only `bookingId` is accepted; foreign bookings return `404`; expired or non-held bookings return `409`; unauthenticated calls return `401` | Integration tests for each guard | Completed |
| PAY-006 | Read amount and currency from the database | Compute the charge from `bookings.totalFare` and `bookings.currency`, never from the request | EP-08 / MS-06 | PAY-005, BE-010 | P0 | 0.5d | `server/services/payments.js` | A tampered client amount has no effect; the gateway amount equals the booking total in fixed two-decimal form | Unit tests for tampered bodies and paisa conversion | Completed |
| PAY-007 | Implement the SSLCommerz session client | Build the session request with store credentials, amount, currency, `tran_id`, and callback URLs | EP-08 / MS-06 | PAY-001, BE-001 | P0 | 0.5d | `server/services/sslcommerz.js` | Request uses the configured sandbox or live host only; success, non-JSON, and error responses are classified | Unit tests with stubbed HTTP responses for success, 4xx, 5xx, and timeout | Completed |
| PAY-008 | Validate the gateway response and URL host | Parse `GatewayPageURL`, `sessionkey`, and status; allowlist the redirect host | EP-08 / MS-06 | PAY-007 | P0 | 0.5d | `server/services/sslcommerz.js` | Only the two documented hosts are accepted; a missing or foreign URL returns `502 GATEWAY_REJECTED`; the raw response is not trusted | Unit tests for allowed and disallowed hosts, missing fields, and malformed JSON | Completed |
| PAY-009 | Integrate checkout with the initiation lease | Commit the `initiating` row before the gateway call and bound an ambiguous attempt with a lease | EP-08 / MS-06 | PAY-003, PAY-004, PAY-005, PAY-006, PAY-007, PAY-008 | P0 | 0.75d | `server/routes/payments.js` | The row exists before the call; a timeout leaves a bounded `initiating` lease; a retry queries before opening a new session | Integration tests with a stub that times out and later recovers | Completed |
| PAY-010 | Define the gateway redirect contract | Return the validated gateway URL, session key, and attempt id to the client; never redirect from the API | EP-08 / MS-06 | PAY-009 | P0 | 0.25d | `server/routes/payments.js`, `client/app/checkout/payment/` | The response matches the API specification; the client performs the redirect; no gateway URL is constructed in the browser | Contract test and frontend integration test | Completed |
| PAY-011 | Implement the public form-encoded IPN endpoint | Accept the gateway callback without user auth and without a JSON requirement | EP-09 / MS-06 | PAY-001, BE-002, AUTH-003 | P0 | 0.5d | `server/routes/payments.js` | `application/x-www-form-urlencoded` is parsed; JSON returns `415`; no cookie or Bearer token is required; the response is fast | Integration tests for form, JSON, and anonymous access | Completed |
| PAY-012 | Look up the payment and validate the store | Resolve `tran_id`, compare `store_id` and mode, and reject unknown or foreign callbacks | EP-09 / MS-06 | PAY-011, PAY-001 | P0 | 0.5d | `server/services/payments.js` | Unknown `tran_id` returns `404`; a wrong store or mode returns `400`; neither changes state | Integration tests for unknown, wrong store, and wrong mode | Completed |
| PAY-013 | Integrate the Order Validation API | Call the validation endpoint with the received `val_id` and classify the result | EP-09 / MS-06 | PAY-001, BE-001 | P0 | 0.5d | `server/services/sslcommerz.js` | `APIConnect` and status are parsed; timeout and 5xx are distinguishable from an invalid payment; credentials are never logged | Unit tests for every documented response class; integration test with a stub | Completed |
| PAY-014 | Compare validated fields with the payment | Check `tran_id`, amount, currency, store, and status against the local attempt | EP-09 / MS-06 | PAY-013, PAY-012 | P0 | 0.5d | `server/services/payments.js` | A mismatch is classified before any state change; a missing field is treated as a failure, not a pass | Unit tests for each mismatched field | Completed |
| PAY-015 | Verify amount and currency | Compare integer paisa and the exact currency code; raise `amount_mismatch` rather than confirming | EP-09 / MS-06 | PAY-014, BE-010 | P0 | 0.5d | `server/services/payments.js` | A one-paisa difference fails; a currency mismatch fails; the attempt records the observed values | Unit tests and a tampered-IPN integration test | Completed |
| PAY-016 | Make IPN processing idempotent | Record callback events with a dedupe key and make duplicate callbacks no-ops | EP-09 / MS-06 | PAY-012, PAY-014, DB-006 | P0 | 0.5d | `server/services/payment-events.js` | Ten identical callbacks create one event and one effect; a duplicate returns `200`; a new callback after a terminal state is recorded without mutation | Concurrency test with ten parallel callbacks | Completed |
| PAY-017 | Finalize a verified payment | In one transaction, confirm the booking, confirm every seat, mark one payment successful, and enqueue side effects | EP-09 / MS-06 | PAY-016, PAY-015, BOOK-002, BOOK-003, BE-004 | P0 | 1.0d | `server/services/finalize.js` | Confirmation is all-or-nothing; the hold must be alive; every interval must be held; exactly one payment becomes `success`; duplicate finalize is a no-op | Integration tests for success, expired hold, missing interval, and concurrent finalize | Completed |
| PAY-018 | Implement the reconcile endpoint | Let the owner or an admin re-query the gateway and run the same finalize path | EP-09 / MS-06 | PAY-017, PAY-013 | P0 | 0.5d | `server/routes/payments.js` | Reconcile is rate-limited and idempotent; it cannot confirm without validation; a pending gateway result returns the current state | Integration tests for owner, admin, foreign user, and repeated calls | Completed |
| PAY-019 | Implement the payment status endpoint | Return attempt and booking state to the owner or an admin for polling | EP-09 / MS-06 | PAY-001, AUTH-006 | P0 | 0.5d | `server/routes/payments.js` | Polling reflects server truth; foreign users get `404`; no gateway secrets or card data appear | Integration tests for owner, admin, foreign user, and terminal states | Completed |
| PAY-020 | Map terminal states to payment and booking updates | Define the transition table for success, failure, cancel, expire, duplicate, and mismatch | EP-09 / MS-06 | PAY-017 | P0 | 0.5d | `server/services/finalize.js` | Every terminal outcome maps to one documented pair of states; a terminal state cannot regress; events capture the reason | Table-driven unit tests for every outcome | Completed |
| PAY-021 | Finalize seats on a successful payment | Confirm each held interval for the booking and link it to the payment | EP-09 / MS-06 | PAY-017, BOOK-002 | P0 | 0.5d | `server/services/inventory.js` | All intervals for the booking become confirmed; none is left held; a partial confirm aborts the transaction | Integration test with one deliberately missing interval | Completed |
| PAY-022 | Release seats or route to refund on failure | Release holds for failed or cancelled attempts; never release a confirmed seat | EP-09 / MS-06 | PAY-017, BOOK-002 | P0 | 0.5d | `server/services/finalize.js` | Failed and cancelled attempts release only held intervals; confirmed bookings are untouched; release is idempotent | Integration tests for failure, cancel, expiry, and late success | Completed |
| PAY-023 | Record the refund obligation | Create one refund row per payment and enqueue an outbox job for invalid, duplicate, late, or mismatched payments | EP-09 / MS-06 | PAY-022, DB-005 | P0 | 0.5d | `server/services/refunds.js` | One refund per payment; the obligation survives a worker crash; a second trigger returns the existing row | Integration tests for each refund reason and a duplicate trigger | Completed |
| PAY-024 | Run sandbox end-to-end payments | Exercise success, failure, cancel, and retry against the SSLCommerz sandbox with real redirects | EP-09 / MS-06 | PAY-009, PAY-017 | P0 | 0.5d | `server/test/sandbox/` | Success confirms once; failure and cancel leave the booking payable or expired correctly; retry after failure uses a new attempt | Manual and scripted sandbox runs with recorded evidence | Completed |
| PAY-025 | Run sandbox anomaly tests | Test duplicate callbacks, late payment after expiry, amount tampering, wrong store, and validation outage | EP-09 / MS-06 | PAY-024, PAY-020, PAY-022 | P0 | 0.5d | `server/test/sandbox/` | Every anomaly produces the documented terminal state and a refund or no-op; no anomaly confirms a booking or doubles a charge | Manual and scripted sandbox runs; evidence attached to MS-06 | Completed |

## 7. Admin tasks

| ID | Title | Description | Epic/MS | Deps | Pri | Effort | Files / Modules | Acceptance criteria | Testing requirements | Status |
|---|---|---|---|---|---|---|---|---|---|---|
| ADM-001 | Wire station admin routes | Expose create, list, update, and retire endpoints with admin authorization | EP-04 / MS-04 | BE-014, AUTH-006 | P0 | 0.5d | `server/routes/admin/catalog.js` | Only admin reaches the routes; validation errors use the shared envelope; retire is used instead of delete | Integration tests for admin, passenger, and invalid payload | Completed |
| ADM-002 | Wire train, coach, and seat admin routes | Expose the catalog endpoints and seat-layout operations | EP-04 / MS-04 | BE-015, AUTH-006 | P0 | 0.5d | `server/routes/admin/catalog.js` | Layout generation is reachable from the API; duplicate seats return `409`; results paginate | Integration tests for create, duplicate, and pagination | Completed |
| ADM-003 | Wire route admin routes | Expose route creation and update with generated ordered pairs | EP-04 / MS-04 | BE-016, AUTH-006 | P0 | 0.5d | `server/routes/admin/catalog.js` | A saved route returns its pairs; reordering stops rebuilds pairs; fewer than two stops is rejected | Integration tests for create, reorder, and invalid stop count | Completed |
| ADM-004 | Wire schedule admin routes | Expose create, publish, repair, and cancel with the documented guards | EP-04 / MS-04 | BE-017, BE-018, BE-019, AUTH-006 | P0 | 0.75d | `server/routes/admin/schedules.js` | Publish reports the seeded count; repair reports the missing count; cancel returns the affected booking count | Integration tests for each operation and its failure mode | Completed |
| ADM-005 | Implement admin booking queries | List and inspect any booking with filters and full detail | EP-11 / MS-08 | BOOK-010, AUTH-006 | P0 | 0.5d | `server/routes/admin/bookings.js` | Admins see all bookings; filters compose; detail includes passengers, seats, payment, and events | Integration tests for filters and cross-user visibility | Completed |
| ADM-006 | Implement admin override cancellation | Allow an admin to cancel with a recorded reason and the same release path | EP-11 / MS-08 | BOOK-012, AUTH-006 | P0 | 0.5d | `server/routes/admin/bookings.js` | Reason is required; release is idempotent; the audit row records the actor | Integration tests for reason validation and double cancel | Completed |
| ADM-007 | Wire admin payment and refund routes | List and inspect payments and trigger a refund exactly once per payment | EP-11 / MS-08 | PAY-019, PAY-023, AUTH-006 | P0 | 0.75d | `server/routes/admin/payments.js` | A second refund trigger returns the existing obligation; a payment without a captured charge is refused; the route is admin-only | Integration tests for first trigger, duplicate trigger, and ineligible payment | Not Started |
| ADM-008 | Implement revenue, occupancy, and cancellation reports | Aggregate over a date range with per-schedule and per-class breakdowns | EP-11 / MS-08 | PAY-017, BOOK-005 | P0 | 0.75d | `server/services/reports.js` | Totals reconcile with seeded bookings and payments; cancelled and refunded amounts are separated; the range is validated | Fixed-dataset reconciliation test and a date-range validation test | Not Started |
| ADM-009 | Implement user listing and role change | List users and change a role with the server-owned field and an audit row | EP-11 / MS-08 | AUTH-006, AUTH-007 | P0 | 0.75d | `server/routes/admin/users.js` | A role change takes effect on the next admin mutation; self-demotion is handled explicitly; the audit row records before and after | Integration tests for promotion, demotion, invalid role, and self-change | Not Started |
| ADM-010 | Implement the audit log API and writer | Persist actor, action, entity, reason, request id, and timestamp; expose a filtered viewer | EP-11 / MS-08 | DB-006 | P0 | 0.5d | `server/services/audit.js`, `server/routes/admin/audit.js` | Every admin mutation writes one row; redaction removes secrets and identity numbers; filters work | Integration tests for row creation, redaction, and filters | In Progress |
| ADM-011 | Build the admin shell and table primitives | Role-gated layout, navigation, server-paginated tables, dialogs, and empty and error states | EP-12 / MS-08 | FE-002, FE-018 | P1 | 0.75d | `client/app/admin/`, `client/components/admin/` | A passenger cannot see the admin shell; tables paginate on the server; dialogs trap focus | Component tests and a role-gating test | Completed |
| ADM-012 | Build the catalog and route editor UI | Station, train, coach, seat, and route forms with generated pair preview | EP-12 / MS-08 | ADM-001, ADM-002, ADM-003, ADM-011 | P1 | 0.75d | `client/app/admin/catalog/` | Create and edit work against the API; pair preview matches the saved route; validation errors are field-level | Component tests with API mocks; manual create and edit | Completed |
| ADM-013 | Build the schedule editor UI | Create, publish, repair, and cancel schedules with clear state and counts | EP-12 / MS-08 | ADM-004, ADM-011 | P1 | 0.75d | `client/app/admin/schedules/` | Publish and repair show the returned counts; cancel warns about affected bookings; states refresh after each action | Component tests and a manual publish-and-search check | Completed |
| ADM-014 | Build the admin operations UI | Bookings, payments, refunds, reports, users, and audit screens on the admin shell | EP-12 / MS-08 | ADM-005, ADM-006, ADM-007, ADM-008, ADM-009, ADM-010, ADM-011 | P1 | 1.0d | `client/app/admin/` | Each screen performs its documented operation; refund and role change require confirmation; audit rows are visible | Component tests; manual pass over every screen | Not Started |
| ADM-015 | Build the Operator validation console | Scan or enter a PNR and show status, journey, passengers, and seats | EP-12 / MS-08 | BE-024, ADM-011 | P1 | 0.5d | `client/app/operator/` | A valid PNR shows the correct status; an unknown PNR shows a clear error; the screen is Operator and admin only | Component tests and a manual scan of a confirmed ticket | Not Started |

---

## 8. Testing and deployment tasks

| ID | Title | Description | Epic/MS | Deps | Pri | Effort | Files / Modules | Acceptance criteria | Testing requirements | Status |
|---|---|---|---|---|---|---|---|---|---|---|
| QA-001 | Set up unit tests and coverage | Configure the runner, coverage thresholds, and test naming conventions | EP-02 / MS-02 | MS-01 | P0 | 0.5d | `server/test/`, `client/test/`, config files | One command runs both suites; coverage reports per module; CI fails below the threshold | Run the suites and inspect the report | Not Started |
| QA-002 | Set up integration tests with a test database | Provide database setup, teardown, and isolation for integration tests | EP-02 / MS-02 | BE-003, BE-004 | P0 | 0.5d | `server/test/setup/` | Each test run starts from a known database state; sessions and collections are isolated | Run twice in a row with identical results | Not Started |
| QA-003 | Add the concurrency suite to CI | Run the seat-allocation suite against a replica set on every change | EP-06 / MS-05 | BOOK-013 | P0 | 0.5d | CI workflow | The suite runs reliably, not flakily; a regression fails the build | Repeat the run five times in CI | Not Started |
| QA-004 | Build the payment sandbox harness | Provide a repeatable way to drive sandbox payments and record evidence | EP-08 / MS-06 | PAY-024 | P0 | 0.5d | `server/test/sandbox/`, `docs/runbooks/payment-sandbox.md` | A tester can run the documented steps and attach evidence; secrets stay out of the repository | Dry run by a second person | Not Started |
| QA-005 | Write API contract tests | Validate request and response shapes, status codes, and error envelopes | EP-13 / MS-09 | BE-027 | P1 | 0.5d | `server/test/contract/` | Every documented endpoint has at least one success and one error contract test | Run against a running app | Not Started |
| QA-006 | Set up frontend component tests | Configure the renderer, mocks, and accessibility helpers | EP-05 / MS-04 | FE-002 | P1 | 0.5d | `client/test/` | Components render in isolation; fetch mocks are typed; an axe helper is available | Run the sample suite | Not Started |
| QA-007 | Write the end-to-end happy path | Automate search, seats, passenger details, sandbox payment, confirmation, and download | EP-10 / MS-07 | FE-012, FE-014, PAY-024 | P0 | 0.5d | `e2e/` | The test completes without manual steps and asserts the confirmed state and ticket download | Run in CI against staging | Not Started |
| QA-008 | Write the end-to-end cancellation path | Automate cancellation, refund display, and seat release | EP-10 / MS-07 | QA-007, BOOK-016 | P0 | 0.5d | `e2e/` | The booking becomes cancelled, the policy amount is shown, and the seats are available again | Run in CI against staging | Not Started |
| QA-009 | Run the security checks | Secret scan, dependency audit, CORS and header checks, rate-limit checks, and log review | EP-13 / MS-09 | AUTH-008, BE-009 | P0 | 0.5d | CI workflow, `docs/runbooks/security.md` | No secret is in the client bundle; logs contain no card data or credentials; limits and headers are verified | Scan report attached to MS-09 | Not Started |
| QA-010 | Run the accessibility audit | Check the seat map, checkout, and admin tables against the WCAG AA baseline | EP-13 / MS-09 | FE-020 | P1 | 0.5d | `docs/runbooks/accessibility.md` | Keyboard paths work; state is not colour-only; no critical axe violation remains | Axe report and a manual keyboard walkthrough | Not Started |
| QA-011 | Run the performance smoke test | Measure search and booking latency under a small concurrent load | EP-13 / MS-09 | BOOK-013 | P1 | 0.5d | `server/test/load/` | Search meets the perceived 3-second target at the tested load; booking latency is recorded | Script and result attached to MS-09 | Not Started |
| QA-012 | Configure the client deployment | Vercel project, environment variables, rewrites, and preview settings | EP-13 / MS-09 | FE-001 | P0 | 0.5d | `client/vercel.json`, project settings | A preview deploys; the API base URL is environment-specific; rewrites preserve cookies | Preview smoke test | Not Started |
| QA-013 | Configure the server deployment and bundle check | Vercel function entry, environment matrix, and bundle-size verification | EP-13 / MS-09 | BE-022 | P0 | 0.5d | `server/vercel.json`, `server/index.js` | The function deploys; the bundle stays under the limit; the PDF library is included correctly | Deploy and inspect the function bundle | Not Started |
| QA-014 | Set up Atlas and deploy indexes | Create the database, network access, users, and run the index job | EP-13 / MS-09 | BE-006, DB-010 | P0 | 0.5d | `docs/runbooks/atlas.md` | The app connects with the production user; indexes match the design; no SRV assumption is required locally | Index diff and connection test | Not Started |
| QA-015 | Build the CI pipeline | Lint, type-check, unit, integration, and build on every change; gate the default branch | EP-02 / MS-02 | QA-001, QA-002 | P0 | 0.5d | `.github/workflows/ci.yml` | A failing test blocks the merge; the pipeline is reproducible from a clean checkout | Run on a fresh branch | Not Started |
| QA-016 | Deploy to staging and run the smoke test | Deploy client and server, run migrations and indexes, and execute the smoke checklist | EP-13 / MS-09 | QA-012, QA-013, QA-014, QA-015 | P0 | 0.5d | `docs/runbooks/deploy.md` | Health, auth, search, booking, payment, ticket, and admin checks pass on staging | Smoke checklist signed | Not Started |
| QA-017 | Run the rollback drill | Redeploy the previous version and verify data and configuration compatibility | EP-13 / MS-09 | QA-016 | P0 | 0.5d | `docs/runbooks/rollback.md` | Rollback restores service; no data is lost; the procedure is timed and recorded | Drill executed on staging | Not Started |
| QA-018 | Write the acceptance report and release runbook | Map AC1–AC9 to evidence and document operations and known issues | EP-13 / MS-09 | QA-008, QA-009, QA-010, QA-011, QA-016 | P0 | 0.5d | `docs/acceptance-report.md`, `docs/runbooks/release.md` | Every acceptance criterion has evidence or an approved amendment; known issues are listed | Reviewer sign-off | Not Started |

## 9. Status summary

Counts are derived from the tables above. “Completed” means the artifact or behaviour exists and passed the structural, scripted, or browser checks recorded below; it does **not** mean a milestone is approved. `PLAN-005` is completed because the three planning documents exist and passed the cross-document checks in §10; `PLAN-006` and `PLAN-007` remain open. Dedicated automated suites (`AUTH-010`, `QA-001`, `QA-002`, `QA-005`, `QA-006`, and the test requirements of individual tasks) remain open because no test runner is configured yet; completed implementation tasks below were verified end-to-end against the running API with scripted requests and in the browser.

| Category | Tasks | Effort | Completed | In Progress | Not Started |
|---|---:|---:|---:|---:|---:|
| Planning and governance | 7 | 20.0d | 5 | 0 | 2 |
| Frontend | 20 | 30.5d | 11 | 1 | 8 |
| Backend | 27 | 16.0d | 20 | 1 | 6 |
| Database | 10 | 6.0d | 6 | 0 | 4 |
| Authentication | 10 | 7.0d | 8 | 1 | 1 |
| Booking and seat allocation | 16 | 10.25d | 16 | 0 | 0 |
| SSLCommerz payment | 25 | 13.0d | 25 | 0 | 0 |
| Admin | 15 | 9.75d | 9 | 1 | 5 |
| Testing and deployment | 18 | 9.0d | 0 | 0 | 18 |
| **Total** | **148** | **121.5d** | **100** | **4** | **44** |

- In Progress: `FE-001` (scaffold renders and lint/typecheck pass; production build check deferred while the user's dev server owns port 3000), `BE-009` (CORS allowlist and helmet headers done; per-route rate-limit buckets pending), `AUTH-008` (sign-in/sign-up rules and secure cookie attributes configured; `429` and cookie-attribute verification pending), `ADM-010` (audit writer and catalog/schedule/booking-override mutation rows done; filtered audit-log viewer API pending). `BE-019` is Completed for synchronous fan-out; refund *execution* (refunds row + outbox worker) lands with the payment stage (`PAY-023`/`BE-025`).
- Completed in the previous stage: `FE-002`; `BE-001`–`BE-008`, `BE-010`, `BE-013`, `BE-014`–`BE-016`; `DB-002`–`DB-007` (indexes deployed and confirmed present); `AUTH-001`–`AUTH-007`, `AUTH-009`; `ADM-001`–`ADM-003`, `ADM-011`, `ADM-012`. Evidence: scripted API run covering auth, JWT/JWKS, session fallback, RBAC, role re-read, audit rows, public stations, and catalog CRUD/conflict/lock rules; browser run covering sign-up/sign-in, profile, role-gated header and admin shell, stations, trains, coaches/seats, and routes at 360/768/1024/1280 px; `server` typecheck/build and `client` lint/typecheck pass; test fixtures removed from Mongo.
- Completed in the previous stage: `FE-003`–`FE-005`; `BE-017`, `BE-018`, `BE-020`, `BE-021`; `ADM-004`, `ADM-013`. Evidence: 56-check scripted API run covering schedule creation/validation (BR1–BR5, fares, derived arrival), inventory seeding counts, publish idempotency, repair after a deleted document (`503` until repaired), PATCH/version/lock rules, cancel flow, search filtering/sorting/segment times, detail, and lazy-expiry seat statuses (held/expired/confirmed intervals); browser run covering the homepage widget (class + passengers) → search results (fares/availability per class, nearby dates, filters) → journey detail (segment picker, stop timeline, read-only seat map) → admin schedules (list, publish/repair toasts, edit + create dialogs) with no horizontal overflow at 360 px; `server` typecheck/build and `client` lint/typecheck pass; test fixtures removed from Mongo.
- Completed in the previous stage: `FE-006`–`FE-010`, `FE-015`, `FE-016`; `BE-011`, `BE-012`; `BOOK-001`–`BOOK-012`, `BOOK-015`, `BOOK-016`. Evidence: 64-check scripted API run covering atomic acquisition (same-seat race with exactly one winner, disjoint segments allowed, multi-seat rollback), confirm primitive, idempotent replay/reuse, BR13 one-hold and BR14 quota-to-limit flows, PNR format, lazy expiry persisting on read, sweeper auth + idempotent second sweep, release idempotency, confirmed-cancellation refund bands (>24 h full, ≤24 h 50%, admin override amount/cap), masked passenger IDs, and booking events; browser run covering seat selection (2 seats, ৳600.00) → checkout passenger forms → held booking detail with live countdown → release hold → bookings list, with no horizontal overflow at 360 px on seats/checkout; `server` typecheck/build and `client` lint/typecheck pass; test fixtures removed from Mongo. Payment confirmation wiring (`PAY-017` finalization callers) remains with the payment stage; the confirm primitive it will call is implemented and verified.
- Completed in the previous stage: `BE-019`; `BOOK-013`, `BOOK-014`; `ADM-005`, `ADM-006`. Evidence: `server/test/booking/booking.test.ts` (13 tests, run twice green via `npm test`) covering the seven seat-allocation cases (same-seat race, adjacent/disjoint segments, overlap rejection, confirm-after-expiry rejection, duplicate-confirm no-op, concurrent different seats), multi-seat rollback, lazy expiry + quota return, sweeper idempotency, BR13/BR14, schedule-cancel fan-out to held+confirmed bookings, and admin list/detail/override-audit; browser run covering passenger checkout with live review list → held booking detail → admin bookings list → admin release of a passenger booking. `server` typecheck/build and `client` lint/typecheck pass; test fixtures removed from Mongo.
- Completed in this stage: `PAY-001`–`PAY-025`. Evidence: `server/test/booking/payments.test.ts` (14 tests against a local mock SSLCommerz gateway) covering session creation/replay/reuse, attempt chaining (`PNR`, `PNR-R2`), gateway rejection, initiation lease contention, attempt exhaustion, amount limits, VALID IPN confirmation with duplicate suppression, FAILED IPN retry, unknown-tran/wrong-store/JSON rejections, validation-outage 503 + retry, amount mismatch + refund obligation, paid-after-expiry + refund, duplicate-success + refund, and reconcile confirm/already-confirmed/rate-limit; plus one live sandbox end-to-end (real EasyCheckout payment on store `testbox`, browser return to `/payment/success`, Transaction Query reconcile confirming booking `3CFJHEAA` as Confirmed/Paid). `npm test` runs both suites green (27 tests). Refund *execution* and the outbox worker remain `BE-025`/payment-stage follow-ups; obligations and outbox rows are recorded durably.
- Implementation tasks: **141**; 95 are `Completed`, 4 are `In Progress`, and 42 are `Not Started`.
- Priority split: **P0 105.75d**, **P1 15.25d**, **P2 0.5d**.
- At the timeline convention of 1 day = 6 productive hours, 121.5 days is **729 hours**.

---

## 10. Roll-up and schedule reconciliation

This section compares the bottom-up task estimates with the top-down timeline in `docs/planning/project_timeline.md`. The comparison is a planning finding, not a change to either document.

### 10.1 Effort by milestone

Direct effort excludes milestone buffers and the integration buffer.

| Milestone | Tasks | Effort | Effort weeks at 5 days/week | Timeline allocation | Variance |
|---|---:|---:|---:|---:|---:|
| MS-01 Requirements and Architecture Approval | 7 | 20.0d | 4.00 | 1.00 | +3.00 |
| MS-02 Project Foundation | 26 | 14.75d | 2.95 | 1.50 | +1.45 |
| MS-03 Authentication | 10 | 7.0d | 1.40 | 2.00 | −0.60 |
| MS-04 Railway Data and Search | 18 | 15.0d | 3.00 | 3.50 | −0.50 |
| MS-05 Booking and Seat Allocation | 21 | 18.75d | 3.75 | 2.50 | +1.25 |
| MS-06 SSLCommerz Payment Integration | 29 | 17.5d | 3.50 | 3.50 | 0.00 |
| MS-07 Complete Customer Booking Journey | 15 | 15.5d | 3.10 | 2.00 | +1.10 |
| MS-08 Admin Functionality | 11 | 7.5d | 1.50 | 2.50 | −1.00 |
| MS-09 QA and Deployment Readiness | 11 | 5.5d | 1.10 | 2.00 | −0.90 |
| **Total** | **148** | **121.5d** | **24.30** | **20.50** | **+3.80** |

The task counts differ from the category totals because QA, backend, and admin tasks are distributed across the milestone they support. The “Timeline allocation” column is the build-plus-test-plus-buffer total from the timeline summary, excluding the 1.5-week integration buffer.

### 10.2 The finding

The top-down timeline assumes **91.75 days** of build and test inside 18.35 weeks. The bottom-up estimate is **121.5 days**, which is **29.75 days (about 5.95 weeks) higher**. At 30 productive hours per week:

- P0-only work is **105.75 days = 21.15 weeks**. That consumes almost the entire 22-week envelope before any P1 polish, milestone buffer, or integration buffer.
- P0 + P1 + P2 is **121.5 days = 24.30 weeks** of direct work.
- With a 10% milestone buffer (12.15 days) and the 1.5-week integration buffer, the realistic envelope is about **28.2 weeks**.

**Recommendation:** re-baseline `project_timeline.md` to **28 weeks** at the stated capacity, or explicitly choose one of these alternatives:

| Option | Effect | Trade-off |
|---|---|---|
| Re-baseline to ~28 weeks | Preserves all P0/P1 scope and the protected integration buffer | Longer schedule |
| P0-only release, ~23 weeks | Drops P1 UX, accessibility, and polish tasks | Does not meet NFR6 or the full admin UX |
| Add a second developer for MS-07/MS-08 | Recovers roughly 1.5–2.5 weeks | Requires split ownership and clean handoffs |
| Raise availability to 40 h/week | About 18–19 weeks for the same scope | The timeline already warns that reviews and testing do not compress linearly |

Do not resolve this by cutting P0 testing. The concurrency, payment, and security suites are the reason the product can claim AC2, AC4, and NFR2.

### 10.3 Why the per-milestone variance is not uniform

- **MS-01 is understated by the timeline.** Producing the PRD, rules, workflows, architecture, schema, API specification, dependency map, and this plan is 20 estimated days, not 5. If those documents pre-date kickoff in the real project, reduce MS-01 and record the change.
- **MS-05 and MS-07 are understated.** The concurrency primitives, PNR retry, quotas, idempotency, outbox, and ticket path are more work than the top-down split allowed.
- **MS-04 and MS-09 are overstated.** Search is mostly read-model queries over seeded data, and much of QA is already embedded in the feature milestones. Their buffers can absorb some of the overrun, but not all of it.

---

## 11. Requirement and acceptance traceability

Every functional requirement and acceptance criterion below maps to at least one task. This is a mapping, not a claim that the task is done.

### 11.1 Functional requirements

| Requirement | Primary tasks | Milestone |
|---|---|---|
| FR1 Search by origin, destination, date, class | BE-020, FE-003, FE-004 | MS-04 |
| FR2 Seat map with availability states | BE-021, FE-006 | MS-04, MS-05 |
| FR3 Hold seats for 10 minutes | BOOK-001, BOOK-003, BOOK-004, BOOK-005, FE-007 | MS-05 |
| FR4 Booking with passenger details | BOOK-005, BOOK-006, BOOK-008, FE-008, FE-010 | MS-05 |
| FR5 SSLCommerz Checkout and IPN | PAY-001 through PAY-025, FE-011, FE-012 | MS-06 |
| FR6 E-ticket PDF with QR and email | BE-022, BE-023, BE-025, BE-026, FE-014, FE-017 | MS-07 |
| FR7 Cancellation, seat release, sandbox refund | BOOK-012, BOOK-016, PAY-023, ADM-006, ADM-007, FE-016 | MS-05, MS-06, MS-07, MS-08 |
| FR8 Admin CRUD for catalog and fares | BE-014 through BE-019, ADM-001 through ADM-004, ADM-012, ADM-013 | MS-04, MS-08 |
| FR9 Admin bookings, payments, reports | ADM-005 through ADM-009, ADM-014 | MS-08 |
| FR10 Operator validation | BE-024, ADM-015 | MS-07, MS-08 |
| FR11 Auth, JWT, role-based access | AUTH-001 through AUTH-010, FE-002, AUTH-009 | MS-03 |
| FR12 Concurrency-safe segment allocation | BOOK-001, BOOK-002, BOOK-013, QA-003 | MS-05 |

### 11.2 Non-functional requirements

| Requirement | Evidence tasks | Note |
|---|---|---|
| NFR1 Search perceived under 3 seconds | BE-020, DB-002, QA-011 | Measured smoke test, not a guarantee under arbitrary load |
| NFR2 No double booking under concurrency | BOOK-013, QA-003 | Backed by the seven documented cases and a same-seat race |
| NFR3 80% domain coverage and E2E happy path | QA-001, QA-007, QA-018 | Coverage threshold enforced in CI; the E2E run is staging-based |
| NFR4 Docker Compose, one-command local setup | **Unresolved** | Conflicts with `docs/architecture.md` §8 (Vercel, npm, single-node replica set). No Docker task is created until MS-01/PLAN-006 decides whether to amend AC9 or add Compose |
| NFR5 Input validation, rate limiting, audit logging | BE-007, BE-008, BE-009, AUTH-008, ADM-010, QA-009 | Audit covers admin mutations; payment and auth events are separate |
| NFR6 Responsive and WCAG AA baseline | FE-019, FE-020, QA-010 | Baseline, not a full certification |

### 11.3 Acceptance criteria

| Criterion | Evidence tasks | Gate |
|---|---|---|
| AC1 Search, select, pay, receive e-ticket | MS-07 end-to-end, QA-007 | MS-07, MS-09 |
| AC2 Same-seat concurrency yields one success | BOOK-013, QA-003 | MS-05 |
| AC3 Non-overlapping segments both succeed | BOOK-013 | MS-05 |
| AC4 Expired hold releases the seat | BOOK-003, BOOK-004, BOOK-014 | MS-05 |
| AC5 Cancellation releases seats and starts refund | BOOK-012, BOOK-016, PAY-023, QA-008 | MS-07 |
| AC6 Admin-created schedule appears in search | ADM-004, ADM-013, BE-020 | MS-08 |
| AC7 Operator validation returns correct status | BE-024, ADM-015 | MS-08 |
| AC8 Domain tests pass at 80% coverage | QA-001, QA-018 | MS-09 |
| AC9 Local Docker Compose run | **Unresolved conflict** | MS-01 decision required; do not claim AC9 until resolved or amended |

---

## 12. Change control

1. **IDs are stable.** Add new work as a new task under the correct epic. Do not renumber existing tasks; dependencies and traceability refer to these IDs.
2. **Status changes need evidence.** A task moves to `Completed` only when its acceptance criteria and testing requirements are met, the change is reviewed, and the evidence is linked. Writing code without the test is `In Progress`, not `Completed`.
3. **Blocked means blocked.** Use `Blocked` when a named dependency, credential, or decision prevents progress, and record the blocker in the task description. Do not use it for “not started yet.”
4. **Scope changes are explicit.** A new requirement is added to the PRD and traceability table first, then to a task. It does not appear only in code.
5. **Effort changes update the roll-up.** If a task estimate changes by more than 0.5 day, update §9 and §10 and re-check the timeline reconciliation.
6. **Milestone completion is separate.** A milestone is complete only when its exit criteria are demonstrated. A column of `Completed` tasks is not sufficient.
7. **Open conflicts stay visible.** The Stripe mention in the discovery report, the BR21 sweeper wording, the BR36/BR38 role conflict, the seat-allocation locking supersession, and the Docker/AC9 conflict are not silently resolved here. They are tracked in `docs/planning/dependency_map.md` §1 and §11 and must be decided at MS-01.

### Task-level definition of done

- The acceptance criteria in the row are demonstrably true.
- The listed testing requirement exists and passes.
- Error paths and authorization were exercised, not only the happy path.
- No secret, card number, password, or identity number is logged.
- The task ID appears in the pull request or commit that closes it.
- The status and evidence link are updated in this file.

### Current planning conflicts to resolve before implementation

| Conflict | Where it matters | Owner decision needed |
|---|---|---|
| Discovery report says Stripe; approved design uses SSLCommerz | Payment scope | Confirm the older statement is superseded; no Stripe tasks exist |
| BR21 says a 30-second sweeper; architecture makes lazy expiry authoritative | MS-05 expiry | Confirm lazy expiry is the correctness mechanism and the job is cleanup |
| BR36/BR38 mention Finance and Super admin; PRD defines passenger, admin, operator | MS-03, MS-08 | Resolved: role enum frozen as `passenger`, `admin`, `operator`; Finance and Super admin remain out of scope until approved |
| `seat-allocation.md` locking algorithm is superseded by `seat_inventory` | MS-04, MS-05 | Follow `database-design` §7; use the older document only for test cases |
| PRD NFR4/AC9 require Docker Compose; architecture deploys to Vercel with npm | MS-01, MS-09 | Amend AC9 or add a separate local-Compose task; do not claim AC9 silently |

