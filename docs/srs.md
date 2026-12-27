# Software Requirements Specification — Railway Express Tickets

| Field | Value |
|---|---|
| Document ID | SRS-RAILWAY-001 |
| Version | 1.0 |
| Status | Draft for approval — baseline not frozen (`PLAN-007` open) |
| Date | 2026-12-05 |
| Scope | v1 MVP: passenger booking, sandbox payment, e-ticket, cancellation, admin, operator ticket validation |
| Source baseline | Approved project documents listed in §1.6 |

> This SRS restates approved requirements. It does not add product features. Where the
> source documents are missing, ambiguous, or contradictory, the issue is recorded in
> §13 and is not silently resolved. Planning identifiers (`EP-*`, `MS-*`, task IDs) are
> quoted from `docs/planning/`; no new identifiers are invented.

---

## Table of contents

1. [Introduction](#1-introduction)
2. [Overall description](#2-overall-description)
3. [System users and roles](#3-system-users-and-roles)
4. [Functional requirements](#4-functional-requirements)
5. [Payment requirements — SSLCommerz](#5-payment-requirements--sslcommerz)
6. [External interface requirements](#6-external-interface-requirements)
7. [Non-functional requirements](#7-non-functional-requirements)
8. [Data requirements](#8-data-requirements)
9. [Business rules and constraints](#9-business-rules-and-constraints)
10. [System states and workflows](#10-system-states-and-workflows)
11. [Acceptance criteria](#11-acceptance-criteria)
12. [Requirements traceability matrix](#12-requirements-traceability-matrix)
13. [Open questions and risks](#13-open-questions-and-risks)
14. [Validation record](#14-validation-record)

---

## 1. Introduction

### 1.1 Purpose

This document specifies the functional, non-functional, interface, data, and business
requirements for the Railway Express Tickets system. It is the reference for design,
implementation, testing, and acceptance of v1. It is written so that every mandatory
requirement can be verified independently.

### 1.2 Project scope

**In scope (v1 MVP):**

- Public train search by origin, destination, service date, and class.
- Segment-aware seat availability and temporary seat holds.
- Passenger booking with server-computed fares and PNR generation.
- SSLCommerz Hosted Checkout in sandbox mode, IPN handling, and server-side Order
  Validation.
- E-ticket PDF with QR, ticket download, and Operator validation.
- Booking history, cancellation, and sandbox refund workflow.
- Admin catalog, schedules, bookings, payments, refunds, reports, users, and audit.
- Three roles: `passenger`, `admin`, `operator`. Public visitors may search without an account.
- Next.js 15 client, Express API, MongoDB Atlas/local replica set, Vercel-compatible deployment.

**Out of scope (approved deferred features):**

- Waitlist auto-promotion, multi-leg or connecting journeys, dynamic pricing, advanced or
  partial refund policies beyond §9, native mobile apps, real railway API integration,
  Bangla localization, loyalty program.
- Live payment processing as a release criterion. Sandbox is the v1 acceptance mode;
  live configuration exists but is activated only after sandbox sign-off.
- Guest checkout. Booking requires an authenticated account; public search does not.

### 1.3 Intended audience

| Audience | Use of this document |
|---|---|
| Product owner / reviewer | Approve scope, priorities, and open decisions |
| Architect / backend engineer | Derive module, transaction, and API behavior |
| Frontend engineer | Derive screens, states, and client-side validation |
| QA engineer | Derive test cases and acceptance evidence |
| DevOps engineer | Derive environment, deployment, and operational checks |
| Security reviewer | Verify authentication, payment, and data-handling controls |

### 1.4 Document conventions

- **Shall** = mandatory. **Should** = expected unless an approved exception is recorded.
  **May** = permitted. **Must not** = prohibited.
- Requirement IDs are stable and unique: `FR-<MODULE>-<NNN>`, `NFR-<CATEGORY>-<NNN>`.
- Priority: **Must** = required for v1 acceptance; **Should** = planned for v1 but not a
  release blocker; **Could** = optional and only if already approved by a source document.
- `PNR`, `tran_id`, `val_id`, `seat_inventory`, and other terms are defined in §1.5.
- Money is a decimal string with exactly two decimals (`"1250.00"`), never a JSON number.
  Comparisons use integer paisa.
- Timestamps are ISO 8601 UTC. `date` values are Dhaka (UTC+6) service dates.
- "The system" means the combined Next.js client and Express API unless a component is named.
- Source citations use repository paths. Section numbers refer to the cited document.

### 1.5 Definitions, acronyms, and abbreviations

| Term | Definition |
|---|---|
| **Passenger** | Authenticated user who searches, books, pays, cancels, and downloads tickets. |
| **Guest** | Unauthenticated visitor who may search public schedules but cannot book. |
| **Admin** | User who manages catalog, schedules, bookings, payments, refunds, reports, users, and audit. |
| **Operator** | Ticket validation operator; read-only role allowed to validate a ticket by PNR. |
| **PNR** | Passenger Name Record. 8 uppercase Crockford base32 characters, unique per booking. |
| **Segment** | Travel interval `[fromIdx, toIdx)` between two route stop indexes; `fromIdx < toIdx`. |
| **Hold** | Temporary reservation of seat intervals for a booking, with a 10-minute TTL. |
| **`seat_inventory`** | One MongoDB document per `(scheduleId, seatId)` holding interval records. |
| **Interval** | A held or confirmed reservation entry inside `seat_inventory.intervals[]`. |
| **Quota** | Per-user, per-schedule booking counter enforcing BR14. |
| **SSLCommerz** | The only approved payment gateway. Hosted Checkout; no card data touches this system. |
| **`tran_id`** | Merchant transaction identifier sent to SSLCommerz. Attempt 1 is the PNR. |
| **`val_id`** | SSLCommerz validation identifier required by the Order Validation API. |
| **IPN** | Instant Payment Notification. Form-encoded server-to-server callback from SSLCommerz. |
| **Order Validation API** | SSLCommerz `validationserverAPI.php`; mandatory server-side verification. |
| **Paisa** | Integer hundredths of a BDT taka; used for exact money comparison. |
| **Active payment** | The single payment attempt per booking with `active: true`. |
| **Idempotency key** | Client-generated opaque key that makes booking and checkout creation safe to retry. |
| **Outbox** | Durable queue of side effects: ticket PDF, email, refund, admin alert. |
| **Dhaka service date** | Calendar date in Asia/Dhaka (UTC+6, no DST) used to select schedules. |
| **`ROLE_CHANGED`** | Error returned when an admin token's role no longer matches `users.role`. |

### 1.6 References

| Ref | Document | Role in this SRS |
|---|---|---|
| R1 | `PROJECT_DISCOVERY_REPORT.md` | Original discovery context; contains superseded payment and refund statements |
| R2 | `docs/PRD.md` | Objectives, roles, FR1–FR12, NFR1–NFR6, MVP scope, AC1–AC9 |
| R3 | `docs/workflows.md` | Passenger, admin, and failure workflows |
| R4 | `docs/business-rules.md` | BR1–BR39 |
| R5 | `docs/seat-allocation.md` | Concurrency goals, state transitions, test cases; locking algorithm superseded |
| R6 | `docs/architecture.md` | Module layout, auth, payments, seat locking, security, deployment |
| R7 | `docs/database-design.md` | Collections, indexes, status transitions, invariants, retention |
| R8 | `docs/api-specification.md` | Endpoint contracts, envelopes, error catalog, idempotency |
| R9 | `docs/ui-ux.md` | Routes, navigation, components, states, accessibility |
| R10 | `docs/SCHEMA.md` | Schema summary and non-negotiable rules |
| R11 | `docs/USER_JOURNEYS.md` | Journey detail and unresolved business questions |
| R12 | `docs/planning/dependency_map.md` | Modules M0–M23, gates G0–G13, dependencies |
| R13 | `docs/planning/epics.md` | Epics EP-01–EP-13 and exit criteria |
| R14 | `docs/planning/milestones.md` | Milestones MS-01–MS-09 |
| R15 | `docs/planning/project_timeline.md` | Assumptions and relative schedule |
| R16 | `docs/planning/task_breakdown.md` | Task IDs, acceptance criteria, traceability §11 |
| R17 | `AGENTS.md` | Repository conventions and operating constraints |

---

## 2. Overall description

### 2.1 Product perspective

Railway Express Tickets is a two-project web system backed by one MongoDB database:

```mermaid
flowchart LR
  G["Guest or passenger browser"] -->|HTTPS app origin| N["Next.js 15 client"]
  A["Admin / Operator browser"] -->|HTTPS app origin| N
  N -->|same-origin rewrite /api/auth/*, /api/v1/*, /api/payments/*| E["Express API (one Vercel Function)"]
  E -->|native MongoDB driver| M[("MongoDB Atlas or local replica set")]
  E -->|server-side session and validation| S["SSLCommerz Hosted Checkout"]
  S -->|form-encoded IPN| I["/api/payments/ipn"]
  I --> E
  C["Vercel Cron or external scheduler"] -->|expire holds| E
  S -->|browser redirect| B["/payment/{success,fail,cancel}"]
  B --> N
```

- The client owns rendering and interaction; it never owns prices, availability, roles, or
  payment state.
- The API owns authentication, business rules, transactions, gateway calls, and tickets.
- MongoDB is the only durable source of truth. No in-memory state is authoritative across
  invocations.
- The SSLCommerz IPN reaches the API directly and never passes through the browser.

### 2.2 Product objectives

| ID | Objective | Source |
|---|---|---|
| OBJ-01 | Digitize search → seat selection → payment → e-ticket → cancellation | R2 §1 |
| OBJ-02 | Provide one source of truth for schedules, inventory, pricing, and bookings | R2 §1 |
| OBJ-03 | Guarantee no double-booking under concurrent requests | R2 §1, §4 |
| OBJ-04 | Demonstrate production-grade auth, RBAC, testing, and deployment | R2 §1 |
| OBJ-05 | Keep payment confirmation server-verified and idempotent | R6 §9.1 |

### 2.3 Main product capabilities

- Public station lookup and schedule search with segment-aware availability.
- Interactive seat map with coach tabs and seat states.
- Atomic multi-seat holds with a 10-minute TTL.
- Booking creation with passenger details, server-computed fares, quotas, and PNR.
- SSLCommerz Hosted Checkout, IPN validation, reconciliation, and refunds.
- Confirmation page, e-ticket PDF with QR, and Operator validation.
- Passenger booking history, detail, cancellation, and refund display.
- Admin catalog, schedules, operations, reports, users, and audit.
- Health endpoint and Vercel-compatible deployment.

### 2.4 User classes and characteristics

| Class | Authentication | Frequency | Key needs |
|---|---|---|---|
| Guest | None | Occasional | Fast search, fares, availability, clear sign-in prompt to book |
| Passenger | Required for booking | Occasional | Accurate seats, transparent fare, reliable payment, retrievable ticket |
| Admin | Required, `admin` role | Daily operational | Dense tables, safe mutations, audit, refunds, reports |
| Operator | Required, `operator` role | Per journey | One-handed PNR/QR validation in poor light; read-only |
| Scheduler | Machine credential (`CRON_SECRET`) | Periodic | Idempotent hold expiry; no user session |

### 2.5 Operating environment

| Component | Environment |
|---|---|
| Client | Next.js 15 App Router, React 19, TypeScript, Tailwind CSS 4, shadcn `base-nova` (Base UI) |
| API | Node.js >= 20.19, Express 4, ESM, native MongoDB driver |
| Database | MongoDB 7; Atlas in production, single-node replica set locally |
| Auth | Better Auth inside Express; JWT/JWKS via `jose`; session-collection fallback |
| Payments | SSLCommerz Hosted Checkout; sandbox for v1 |
| Deployment | Two Vercel projects (`client/`, `server/`); one Function for the API |
| Local tools | npm per project; no root workspace or Docker requirement in the approved architecture |
| Time zone | UTC storage; Asia/Dhaka service dates |

### 2.6 Technology constraints

| ID | Constraint | Source |
|---|---|---|
| TC-01 | Next.js 15 App Router and TypeScript in `client/`. | R6 §3.1, R17 |
| TC-02 | Express 4 with ESM and `server/index.js` as the only entry. | R6 §3.3, R17 |
| TC-03 | Native MongoDB driver only; no Mongoose or Prisma. | R6 §5.1, R17 |
| TC-04 | Better Auth runs inside Express, not Next.js. | R6 §4.1 |
| TC-05 | SSLCommerz is the only payment gateway. | R6 §6.4, R8 §13 |
| TC-06 | JWT verification uses `jose` against `/api/auth/jwks`; session fallback allowed. | R6 §4.3 |
| TC-07 | Deployable as one Express Vercel Function with `app.listen` only when `!VERCEL`. | R6 §8 |
| TC-08 | Tailwind CSS 4 theme tokens live in `client/src/app/globals.css`; no `tailwind.config.*`. | R17 |
| TC-09 | Money is stored as `Decimal128` and exposed as decimal strings. | R8 §3, R7 §14.1 |
| TC-10 | Local Mongo must be a replica set for transactions; local URI must be non-SRV. | R6 §5.1 |

### 2.7 Design and implementation constraints

| ID | Constraint | Source |
|---|---|---|
| DC-01 | `server/app.js` owns middleware order; Better Auth mounts at `/api/auth` before `express.json()`. | R6 §4.2, R17 |
| DC-02 | Domain routers mount under `/api/v1`; payment callbacks keep the stable `/api/payments/*` alias. | R6 §3.3, R8 §2 |
| DC-03 | A hold is the `held` state of a booking; no standalone hold resource. | R8 §11 |
| DC-04 | Seat locking uses per-`(scheduleId, seatId)` atomic interval updates, not query-then-insert. | R6 §6.3, R7 §7 |
| DC-05 | Multi-document writes use `withTransaction` with bounded retries. | R6 §5.2 |
| DC-06 | Background work uses cron/external jobs plus lazy expiry and an outbox; not `setInterval`. | R6 §8, §9.3 |
| DC-07 | The API default-exports the app and listens only locally. | R6 §8, R17 |
| DC-08 | Admin mutations re-read `users.role` and write an audit row. | R6 §4.3, R8 §15.1 |
| DC-09 | Redirect pages never mutate payment or booking state. | R6 §6.6, §9.1 |
| DC-10 | Client API calls go through `client/src/services/api-client.ts`; components do not fetch directly. | R17 |

### 2.8 Assumptions and dependencies

| ID | Assumption or dependency | Impact if false |
|---|---|---|
| AS-01 | MongoDB supports transactions in every target environment (Atlas or local replica set). | Holds and confirmation cannot be atomic; MS-05 blocks. |
| AS-02 | SSLCommerz sandbox is reachable and credentials are valid. | Payment integration cannot be accepted; MS-06 blocks. |
| AS-03 | The Order Validation API remains available and returns `APIConnect: "DONE"`. | Confirmation cannot be trusted; payments stay unconfirmed. |
| AS-04 | `BETTER_AUTH_URL` is a stable app origin, not a per-deployment preview URL. | JWT issuer/audience and cookies break across deployments. |
| AS-05 | Vercel cron granularity is not 30 seconds; lazy expiry is authoritative. | BR21's 30-second wording cannot be met by Vercel Cron (see C-05). |
| AS-06 | The team accepts npm-per-project deployment over Docker Compose. | PRD NFR4/AC9 conflict remains open (see C-02). |
| AS-07 | Email delivery is provided by an outbox worker and an adapter. | Ticket email delivery cannot be verified; provider unspecified (OQ-07). |
| AS-08 | QR scanning is performed by the Operator client or camera; the API only validates PNR. | QR-specific acceptance cannot be automated server-side. |
| AS-09 | Phase 1 is a single developer at 30 productive hours per week. | Timeline, not requirements, changes. |
| AS-10 | No external load target or SLA has been approved. | Scalability and availability verification stay qualitative (OQ-05, OQ-06). |

---

## 3. System users and roles

### 3.1 Role definitions

| Role | Description | Approved source |
|---|---|---|
| Guest | Unauthenticated visitor. May view public pages, search stations and schedules, and view the seat map. Cannot hold seats, book, pay, or view personal data. | R2 §2, R8 §10 |
| Passenger (`passenger`) | Default role for every new account. May book, pay, view/cancel own bookings, and download own ticket. | R2 §2, R6 §4.2, R8 §5.2 |
| Administrator (`admin`) | Manages catalog, schedules, bookings, payments, refunds, reports, users, and audit. | R2 §2, R8 §5.2 |
| Operator (`operator`) | Read-only ticket validation by PNR. Cannot read payments or edit catalog. | R2 §2, R6 §4.3, R8 §5.2 |
| Scheduler (machine) | Calls the internal expiry job with `CRON_SECRET`; no user identity. | R6 §8.2, R8 §6 |

> **Conflict C-01:** `docs/business-rules.md` BR36 defines a `Finance` role and BR38 a
> `Super admin` role. The PRD, architecture, API specification, and dependency map freeze
> the three-role model above. The additional roles are not specified here as requirements;
> the conflict is recorded in §13.

### 3.2 Permission matrix

| Capability | Guest | Passenger | Admin | Operator |
|---|---|---|---|---|
| View public pages and search | Yes | Yes | Yes | Yes |
| View seat availability | Yes | Yes | Yes | Yes (public read) |
| Create booking and hold seats | No | Own only | No (admin does not book on behalf) | No |
| Pay for a booking | No | Own only | No | No |
| View booking | No | Own only | Any | No |
| Cancel booking | No | Own, per policy | Any, with reason/override | No |
| Download ticket | No | Own only | Any | No |
| Validate ticket by PNR | No | No | Yes | Yes |
| Manage catalog and schedules | No | No | Yes | No |
| View payments and refunds | No | Own payment status only | Yes | No |
| Change user roles | No | No | Yes | No |
| Read audit log | No | No | Yes | No |

### 3.3 Authorization requirements

| ID | Requirement |
|---|---|
| AR-01 | The system shall treat role as server-owned. Registration and profile input must never set `role`. |
| AR-02 | The system shall use the JWT `role` for coarse route gating and re-read `users.role` for every admin mutation. |
| AR-03 | The system shall return `401 UNAUTHENTICATED` when no valid JWT or session exists. |
| AR-04 | The system shall return `403 FORBIDDEN` when an authenticated caller lacks the role or ownership required for a write. |
| AR-05 | The system shall return `404 NOT_FOUND` instead of `403` on read endpoints where revealing resource existence would leak data. |
| AR-06 | The system shall restrict Operator to `GET /api/v1/tickets/validate/:pnr` and deny catalog, booking, and payment access. |
| AR-07 | The system shall provision the first admin by seed or migration, never by a public API call. |
| AR-08 | The system shall reject a stale admin claim with `403 ROLE_CHANGED` after a demotion. |
| AR-09 | The system shall require a Bearer JWT for API mutations; a session cookie alone must not authorize a mutation. |

---

## 4. Functional requirements

Each requirement is atomic and independently testable. "Expected result" describes the
observable outcome; acceptance criteria define the minimum evidence. Unless stated, the
actor is the authenticated caller and the component is the Express API.

### 4.1 User registration and authentication

#### FR-AUTH-001 — Register an account

- **Actor:** Guest.
- **Priority:** Must.
- **Preconditions:** No active session; the email is not already registered.
- **Requirement:** The system shall create an account through Better Auth `POST /api/auth/sign-up/email` with `name` (1–120 trimmed characters), `email` (RFC 5322, lowercased), and `password` (8–128 characters). The role shall default to `passenger` and shall not be accepted from input.
- **Expected result:** The account and credential record are created; a session cookie is set; the response identifies the user without exposing credentials.
- **Acceptance criteria:** AC1 valid input creates exactly one account and one credential record; AC2 a duplicate email is rejected; AC3 invalid field lengths and malformed emails are rejected with field details; AC4 a submitted `role` field is rejected or ignored and the stored role is `passenger`.
- **Source:** R8 §9.1; R6 §4.2; R3 §1.

#### FR-AUTH-002 — Sign in

- **Actor:** Guest with an existing account.
- **Priority:** Must.
- **Preconditions:** Account exists and is active.
- **Requirement:** The system shall authenticate `POST /api/auth/sign-in/email` with email and password, create a session, and set the session cookie. Invalid credentials shall return a generic failure that does not reveal whether the email exists. The route shall be limited to 10 attempts per 15 minutes per IP and email.
- **Expected result:** A valid sign-in returns the user and a session cookie; an invalid attempt returns an authentication error and no session.
- **Acceptance criteria:** AC1 valid credentials create a session; AC2 wrong password and unknown email return the same generic response shape; AC3 the 11th attempt within the window returns `429`; AC4 no password or hash appears in the response or logs.
- **Source:** R8 §6, §9; R6 §4.2.

#### FR-AUTH-003 — Sign out

- **Actor:** Authenticated user.
- **Priority:** Must.
- **Preconditions:** A session exists.
- **Requirement:** The system shall invalidate the current session through `POST /api/auth/sign-out` and clear the session cookie. The operation shall be idempotent.
- **Expected result:** The session can no longer be used; repeating sign-out succeeds without side effects.
- **Acceptance criteria:** AC1 the session lookup fails after sign-out; AC2 a second sign-out returns success; AC3 the cookie is cleared with the documented attributes.
- **Source:** R8 §8, §9; R6 §4.2.

#### FR-AUTH-004 — Read the current session

- **Actor:** Authenticated user.
- **Priority:** Must.
- **Preconditions:** A session cookie is present.
- **Requirement:** The system shall expose `GET /api/auth/get-session` to return the current user and session, or an unauthenticated result when none exists.
- **Expected result:** The client can determine session state without decoding the cookie itself.
- **Acceptance criteria:** AC1 a valid session returns the user and expiry; AC2 an absent or expired session returns no authenticated user; AC3 the response never includes a password hash or credential secret.
- **Source:** R8 §8, §9; R6 §4.2.

#### FR-AUTH-005 — Issue an API JWT

- **Actor:** Authenticated user.
- **Priority:** Must.
- **Preconditions:** A valid Better Auth session exists.
- **Requirement:** The system shall mint a short-lived JWT through `GET /api/auth/token` using the Better Auth JWT plugin. The token shall use EdDSA/Ed25519, expire in 15 minutes, and carry `sub`, `email`, `role`, `iss`, `aud`, `iat`, and `exp` (no additional personal data). The client shall keep it in memory only.
- **Expected result:** A signed JWT is returned to the caller; it is not written to `localStorage`, logged, or placed in a URL.
- **Acceptance criteria:** AC1 the token verifies against JWKS with the documented issuer and audience; AC2 `exp - iat` is 15 minutes; AC3 the claims contain exactly the approved set; AC4 the client clears the token on `401`.
- **Source:** R6 §4.2–4.3; R8 §5.1.

#### FR-AUTH-006 — Publish and verify JWKS

- **Actor:** Public verifier / API.
- **Priority:** Must.
- **Preconditions:** The JWT plugin is configured.
- **Requirement:** The system shall expose `GET /api/auth/jwks` and verify Bearer tokens with `jose` using a cached remote JWK set. The verifier shall refresh on an unknown `kid`, accept only asymmetric algorithms, reject `none` and HMAC confusion, and validate signature, `iss`, `aud`, and `exp` against `BETTER_AUTH_URL`.
- **Expected result:** Valid tokens are accepted; tampered, expired, or wrong-issuer tokens are rejected.
- **Acceptance criteria:** AC1 a valid token reaches a protected route; AC2 an expired token returns `401`; AC3 a token signed with the wrong key or `alg: none` is rejected; AC4 an unknown `kid` triggers one refresh, not an infinite loop.
- **Source:** R6 §4.2–4.3; R8 §5.1.

#### FR-AUTH-007 — Session-collection fallback

- **Actor:** API.
- **Priority:** Must.
- **Preconditions:** JWT is absent or invalid and a session cookie is present.
- **Requirement:** The system shall fall back to `auth.api.getSession({ headers: fromNodeHeaders(req.headers) })`, which reads and validates the `sessions` collection. A raw session lookup is permitted only as a last resort, must match Better Auth's token format, check `expiresAt`, and use constant-time comparison. If both paths fail, the system shall return `401`.
- **Expected result:** A valid session can authorize a request during a JWKS outage; an invalid session cannot.
- **Acceptance criteria:** AC1 with JWKS unavailable but a valid session, a protected read succeeds; AC2 an expired session returns `401`; AC3 a client-supplied role is never trusted; AC4 the fallback is server-side only.
- **Source:** R6 §4.3; R8 §5.1.

#### FR-AUTH-008 — Enforce role-based authorization

- **Actor:** API.
- **Priority:** Must.
- **Preconditions:** The request is authenticated.
- **Requirement:** The system shall authorize each route against the permission matrix in §3.2. Passenger routes require `passenger`; admin routes require `admin`; Operator routes require `operator` or `admin`; owner routes require `bookings.userId === caller.sub`. Ownership failures on writes shall return `403`; existence-hiding reads shall return `404`.
- **Expected result:** Each role can perform only its approved actions.
- **Acceptance criteria:** AC1 a passenger calling an admin route gets `403`; AC2 an operator calling a payment route gets `403`; AC3 a passenger reading another user's booking gets `404`; AC4 an admin can read any booking.
- **Source:** R8 §5.2–5.3; R6 §4.3.

#### FR-AUTH-009 — Re-read the admin role on mutation

- **Actor:** API.
- **Priority:** Must.
- **Preconditions:** An admin mutation is received with a Bearer JWT.
- **Requirement:** The system shall re-read `users.role` before writing. If the stored role is no longer `admin`, the system shall reject the request with `403 ROLE_CHANGED` and shall not write the mutation.
- **Expected result:** A demoted admin cannot use a 15-minute-old token.
- **Acceptance criteria:** AC1 demotion followed by an admin mutation returns `403 ROLE_CHANGED`; AC2 no audit row or business write is produced for the rejected mutation; AC3 a still-admin caller proceeds normally.
- **Source:** R6 §4.3; R8 §15.1; R13 EP-03, EP-11.

#### FR-AUTH-010 — Session cookies, CORS, and CSRF posture

- **Actor:** API / client.
- **Priority:** Must.
- **Preconditions:** Auth and browser requests are served through the app origin.
- **Requirement:** The system shall set the Better Auth session cookie as HTTP-only and `Secure`, with `SameSite=None` in production and `SameSite=Lax` on localhost, and a 7-day rolling lifetime. Application routes shall authenticate with a Bearer JWT, not the cookie. CORS shall allow only `APP_ORIGIN`. The IPN shall not accept cookies as identity.
- **Expected result:** Cross-site payment returns can read the session where required; cross-site requests cannot mutate with the cookie alone.
- **Acceptance criteria:** AC1 the cookie carries the documented attributes in each environment; AC2 a cross-origin request from a non-allowlisted origin is rejected; AC3 a cookie-only mutation is rejected; AC4 the IPN processes a valid form post without a session.
- **Source:** R6 §4.2, §9.2; R8 §5.4; R17.

### 4.2 User profile management

#### FR-PROFILE-001 — View the current profile

- **Actor:** Passenger, admin, or operator.
- **Priority:** Must.
- **Preconditions:** Authenticated.
- **Requirement:** The system shall expose `GET /api/v1/me` to return the caller's profile and server-owned role. It shall not return a password hash, credential secret, or full identity number.
- **Expected result:** The client can render the account menu and role-gated navigation.
- **Acceptance criteria:** AC1 the response contains the caller's id, name, email, and role; AC2 a changed role is reflected on the next read; AC3 no credential or secret field is present.
- **Source:** R8 §8, §5.1.

> Profile update and password-change endpoints are not specified in the approved API.
> They are recorded as OQ-01 rather than invented here.

### 4.3 Station management

#### FR-STATION-001 — Create a station

- **Actor:** Admin.
- **Priority:** Must.
- **Preconditions:** Authenticated as admin; role re-read passes.
- **Requirement:** The system shall create a station through `POST /api/v1/admin/stations` with `code` (3–5 uppercase A–Z, unique), `name` (1–120), `city` (1–120), and optional `active`. It shall return `201` with the station.
- **Expected result:** A new station is available for route authoring and public lookup.
- **Acceptance criteria:** AC1 a valid station is created with a unique code; AC2 a duplicate code returns a uniqueness conflict; AC3 invalid code or empty name/city returns `400 VALIDATION_ERROR`; AC4 the mutation is audit-logged.
- **Source:** R8 §15.2; R4 BR35; R13 EP-04.

#### FR-STATION-002 — Update a station

- **Actor:** Admin.
- **Priority:** Must.
- **Preconditions:** Station exists.
- **Requirement:** The system shall update `name`, `city`, and `active` through `PATCH /api/v1/admin/stations/:id`. `code` shall be immutable. The update shall support `If-Match` against `version`.
- **Expected result:** Editable fields change; the code cannot be changed; a stale version returns `409 VERSION_CONFLICT`.
- **Acceptance criteria:** AC1 a name/city update persists; AC2 an attempted code change is rejected; AC3 a stale `If-Match` returns `409`; AC4 the mutation is audit-logged.
- **Source:** R8 §15.1–15.2; R4 BR35.

#### FR-STATION-003 — Retire a station

- **Actor:** Admin.
- **Priority:** Must.
- **Preconditions:** Station exists.
- **Requirement:** The system shall retire or delete a station through `DELETE /api/v1/admin/stations/:id`. A station referenced by any route stop shall not be hard-deleted; it shall be retired with `active: false` and the system shall return `409 STATION_IN_USE` when deletion is refused.
- **Expected result:** Referenced stations cannot break routes; unreferenced stations may be deleted with `204`.
- **Acceptance criteria:** AC1 an unreferenced station returns `204`; AC2 a referenced station returns `409 STATION_IN_USE`; AC3 a retired station no longer appears in default public search; AC4 the mutation is audit-logged.
- **Source:** R8 §15.2; R7 §5; R4 BR35.

#### FR-STATION-004 — Search public stations

- **Actor:** Guest or authenticated user.
- **Priority:** Must.
- **Preconditions:** None.
- **Requirement:** The system shall expose `GET /api/v1/stations` with optional `q` (1–60 characters, case-insensitive prefix/substring over name, city, or code), `active` (default `true`), and `limit` (1–100, default 20). It shall return id, code, name, city, and active.
- **Expected result:** The client can populate origin and destination controls.
- **Acceptance criteria:** AC1 a known code or name returns matching active stations; AC2 an inactive station is excluded by default; AC3 invalid query values return `400 VALIDATION_ERROR`; AC4 the response is paginated or capped by `limit`.
- **Source:** R8 §10.1; R9 §3.

### 4.4 Train management

#### FR-TRAIN-001 — Create a train

- **Actor:** Admin.
- **Priority:** Must.
- **Preconditions:** Admin role.
- **Requirement:** The system shall create a train through `POST /api/v1/admin/trains` with `number`, `name`, and `operator`, and return `201` with the train.
- **Expected result:** The train can receive coaches and schedules.
- **Acceptance criteria:** AC1 valid input creates one train; AC2 missing or invalid fields return `400`; AC3 the mutation is audit-logged.
- **Source:** R8 §15.3; R4 BR35.

#### FR-TRAIN-002 — Update a train

- **Actor:** Admin.
- **Priority:** Must.
- **Preconditions:** Train exists.
- **Requirement:** The system shall update `name`, `operator`, and `active` through `PATCH /api/v1/admin/trains/:id`, with optional `If-Match` version control.
- **Expected result:** The train metadata changes without affecting existing bookings.
- **Acceptance criteria:** AC1 a partial update persists; AC2 a stale version returns `409`; AC3 the mutation is audit-logged.
- **Source:** R8 §15.1, §15.3.

#### FR-TRAIN-003 — Retire a train

- **Actor:** Admin.
- **Priority:** Must.
- **Preconditions:** Train exists.
- **Requirement:** The system shall retire or delete a train through `DELETE /api/v1/admin/trains/:id`. A train referenced by a schedule or booking shall not be hard-deleted; the system shall return `204` for an unreferenced train or `409 TRAIN_IN_USE` when referenced.
- **Expected result:** Referenced trains remain readable for historical bookings.
- **Acceptance criteria:** AC1 unreferenced deletion returns `204`; AC2 referenced deletion returns `409 TRAIN_IN_USE`; AC3 the mutation is audit-logged.
- **Source:** R8 §15.3; R7 §5.

### 4.5 Coach and seat management

#### FR-COACH-001 — Add a coach and generate seats

- **Actor:** Admin.
- **Priority:** Must.
- **Preconditions:** Train exists and is active.
- **Requirement:** The system shall add a coach through `POST /api/v1/admin/trains/:id/coaches` with `code` (unique per train), `class` in `{general, sleeper, ac, business}`, `seatCount` (1–120), and `layout` where `rows * columns >= seatCount`. In the same transaction it shall generate seat rows with `seatNumber`, `position`, `class`, `trainId`, and `coachId`; seat numbers shall follow `row + column letter` and be unique per coach.
- **Expected result:** The coach and its physical seats exist; seats are stock only and carry no availability state.
- **Acceptance criteria:** AC1 a valid coach creates exactly `seatCount` seats; AC2 a duplicate coach code or insufficient layout returns `400`/`409`; AC3 seat numbers and positions are unique; AC4 the operation is atomic.
- **Source:** R8 §15.3; R7 §5; R6 §6.3.

#### FR-COACH-002 — Update a coach

- **Actor:** Admin.
- **Priority:** Must.
- **Preconditions:** Coach exists.
- **Requirement:** The system shall update `active` and `layout` through `PATCH /api/v1/admin/coaches/:id`. `class` and `seatCount` shall be immutable once any schedule for the train has been published; an attempted change shall return `409 COACH_LAYOUT_LOCKED`.
- **Expected result:** Layout can be adjusted only while no published inventory depends on it.
- **Acceptance criteria:** AC1 updating an unused coach succeeds; AC2 changing `class` or `seatCount` after publish returns `409`; AC3 the mutation is audit-logged.
- **Source:** R8 §15.3.

#### FR-COACH-003 — Retire a coach

- **Actor:** Admin.
- **Priority:** Must.
- **Preconditions:** Coach exists.
- **Requirement:** The system shall retire a coach through `DELETE /api/v1/admin/coaches/:id`. A coach referenced by a schedule or booking shall not be hard-deleted; it shall be retired with `active: false`.
- **Expected result:** Historical seat and booking references remain valid.
- **Acceptance criteria:** AC1 an unreferenced coach returns `204`; AC2 a referenced coach is retired, not removed; AC3 the mutation is audit-logged.
- **Source:** R8 §15.3; R7 §5.

#### FR-COACH-004 — Preserve seat stock integrity

- **Actor:** System.
- **Priority:** Must.
- **Preconditions:** Seats exist for a coach.
- **Requirement:** The system shall treat `seats` as physical stock only. Availability shall never be stored on `seats`; it shall be derived from `seat_inventory.intervals[]` for the requested schedule and segment. Seat documents shall not be edited by booking, payment, or cancellation flows.
- **Expected result:** One source of availability exists, and historical bookings keep stable seat references.
- **Acceptance criteria:** AC1 no booking flow writes to `seats`; AC2 seat availability for the same seat differs by segment only through `seat_inventory`; AC3 deleting or retiring a referenced seat is refused.
- **Source:** R5 §2; R6 §6.3; R7 §5, §7.

### 4.6 Route management

#### FR-ROUTE-001 — Create a route with ordered stops

- **Actor:** Admin.
- **Priority:** Must.
- **Preconditions:** All referenced stations exist and are active.
- **Requirement:** The system shall create a route through `POST /api/v1/admin/routes` with `name` and at least two stops. Stops shall have unique `stationId`, strictly ascending `sequence` starting at 0, non-decreasing `distanceKm`, non-decreasing `arrivalOffsetMin`/`departureOffsetMin`, first `departureOffsetMin = 0`, and last `arrivalOffsetMin = departureOffsetMin`. The origin and destination shall differ. The system shall derive every ordered station pair and store it in `routes.pairs`; clients shall never send `pairs`.
- **Expected result:** The route is valid for schedule creation and segment search.
- **Acceptance criteria:** AC1 a valid 3-stop route generates all ordered pairs; AC2 fewer than two stops, duplicate stations, non-ascending sequence, or decreasing distance/time returns `400`; AC3 a client-supplied `pairs` field is rejected; AC4 the mutation is audit-logged.
- **Source:** R8 §15.4; R4 BR1, BR5; R6 §6.1.

#### FR-ROUTE-002 — Update a route

- **Actor:** Admin.
- **Priority:** Must.
- **Preconditions:** Route exists.
- **Requirement:** The system shall update `name` and `active` through `PATCH /api/v1/admin/routes/:id`. Stops shall be immutable once any schedule references the route; an attempted stop change shall return `409 ROUTE_IN_USE`. `pairs` shall be regenerated on every allowed write.
- **Expected result:** Referenced segment indexes cannot shift under existing bookings.
- **Acceptance criteria:** AC1 a name/active update succeeds; AC2 a stop change on a referenced route returns `409`; AC3 pairs remain consistent after an allowed write; AC4 the mutation is audit-logged.
- **Source:** R8 §15.4.

#### FR-ROUTE-003 — Retire a route

- **Actor:** Admin.
- **Priority:** Must.
- **Preconditions:** Route exists.
- **Requirement:** The system shall retire a route through `DELETE /api/v1/admin/routes/:id`, returning `204`. A route referenced by a schedule shall not be hard-deleted.
- **Expected result:** Historical schedules remain readable; new schedules cannot use a retired route.
- **Acceptance criteria:** AC1 an unreferenced route returns `204`; AC2 a referenced route is retired or refused without deleting history; AC3 the mutation is audit-logged.
- **Source:** R8 §15.4; R7 §5.

### 4.7 Schedule management

#### FR-SCHED-001 — Create a schedule and seed inventory

- **Actor:** Admin.
- **Priority:** Must.
- **Preconditions:** Train and route exist and are active.
- **Requirement:** The system shall create a schedule through `POST /api/v1/admin/schedules` with `trainId`, `routeId`, `date` (today or later in Dhaka time), `departureTime` (future), and `fareByClass` containing all four classes as positive decimal strings. It shall derive `arrivalTime` from the route's last `arrivalOffsetMin`, reject a train overlap (BR4) inside a transaction, create the schedule with `status: "scheduled"` and `version: 0`, and seed one `seat_inventory` document per active-coach seat keyed by `(scheduleId, seatId)` with `intervals: []`. Seeding shall use idempotent upserts in the same request.
- **Expected result:** The schedule is bookable only after all inventory documents exist; the response reports `inventorySeeded` and `inventorySeats`.
- **Acceptance criteria:** AC1 a valid schedule creates exactly one inventory document per seat; AC2 a second identical seed creates none; AC3 a past date, overlapping train, inactive train/route, missing class, or non-positive fare is rejected; AC4 a missing inventory document later returns `503 INVENTORY_NOT_SEEDED` on booking.
- **Source:** R8 §15.5; R4 BR1–BR5; R13 EP-04.

#### FR-SCHED-002 — Update a schedule

- **Actor:** Admin.
- **Priority:** Must.
- **Preconditions:** Schedule exists.
- **Requirement:** The system shall update `departureTime`, `arrivalTime`, `fareByClass`, or `status` through `PATCH /api/v1/admin/schedules/:id`. Before the first booking, times and fares may change. After any booking exists, only `status` may change through this endpoint, and fare edits shall return `409 SCHEDULE_LOCKED`. Changing `departureTime` shall re-check BR4.
- **Expected result:** Fares snapshotted into bookings cannot be rewritten.
- **Acceptance criteria:** AC1 a pre-booking update succeeds; AC2 a post-booking fare update returns `409 SCHEDULE_LOCKED`; AC3 an overlap after a time change returns `409`; AC4 `scheduled` ↔ `cancelled` is not performed here; cancellation uses FR-SCHED-004.
- **Source:** R8 §15.5; R4 BR4, BR7.

#### FR-SCHED-003 — Publish or repair schedule inventory

- **Actor:** Admin.
- **Priority:** Must.
- **Preconditions:** Schedule exists and is `scheduled`.
- **Requirement:** The system shall support `POST /api/v1/admin/schedules/:id/publish` and `POST /api/v1/admin/schedules/:id/repair-inventory`. Both shall re-run the idempotent seed for missing documents, leave existing documents and intervals untouched, and return `{ scheduleId, seatsExpected, seatsPresent, created }`. Publish shall not change the schedule status.
- **Expected result:** A partially seeded schedule can be repaired safely and repeatedly.
- **Acceptance criteria:** AC1 the first publish creates missing documents; AC2 a second publish creates zero; AC3 repair reports the exact missing count; AC4 an already-cancelled schedule returns `409 SCHEDULE_NOT_SCHEDULED`.
- **Source:** R8 §15.5; R13 EP-04.

#### FR-SCHED-004 — Cancel a schedule

- **Actor:** Admin.
- **Priority:** Must.
- **Preconditions:** Schedule exists and is not already cancelled.
- **Requirement:** The system shall cancel a schedule through `POST /api/v1/admin/schedules/:id/cancel` with a non-empty `reason`. It shall return `202` with a job summary. The worker shall cancel all non-terminal bookings, release seat intervals, mark payments `refund_pending`, and queue refunds through the outbox. The HTTP request shall not wait for gateway refunds. The operation shall be idempotent.
- **Expected result:** The schedule stops selling; affected bookings move to a terminal state; refunds are queued.
- **Acceptance criteria:** AC1 cancellation returns `202` with `jobId`, `confirmedBookings`, and `refundsQueued`; AC2 a second call returns the existing summary; AC3 affected seats become available; AC4 an empty reason returns `422 REASON_REQUIRED`.
- **Source:** R8 §15.5; R3 §10, Failure Paths; R4 BR3.

#### FR-SCHED-005 — Enforce schedule bookability

- **Actor:** API.
- **Priority:** Must.
- **Preconditions:** A booking or payment request references a schedule.
- **Requirement:** The system shall allow booking only when the schedule is `scheduled`, the departure is in the future, and the train and route are active. Past, cancelled, completed, or retired schedules shall return `409 SCHEDULE_NOT_BOOKABLE` and shall not appear in search.
- **Expected result:** No booking or payment can start against a non-bookable schedule.
- **Acceptance criteria:** AC1 a cancelled schedule is absent from search and rejected at booking; AC2 a past schedule is rejected; AC3 a payment request for a cancelled schedule returns `422 SCHEDULE_CANCELLED`.
- **Source:** R4 BR2–BR3; R8 §10.2, §13.2.

#### FR-SCHED-006 — Validate schedule domain rules

- **Actor:** API.
- **Priority:** Must.
- **Preconditions:** A schedule is created or changed.
- **Requirement:** The system shall enforce BR1 (origin ≠ destination), BR2 (date ≥ current Dhaka date), BR3 (status enum, only `scheduled` bookable), BR4 (no overlapping time range for the same train), and BR5 (ascending route stop sequence). Validation shall run inside the write path, not only in the client.
- **Expected result:** Invalid schedules are rejected with specific error codes before inventory is seeded.
- **Acceptance criteria:** AC1 each rule has a dedicated negative test; AC2 the overlap check uses a transactional range query, not only a unique index; AC3 no inventory is created for a rejected schedule.
- **Source:** R4 BR1–BR5; R8 §15.5.

### 4.8 Train search and filtering

#### FR-SEARCH-001 — Resolve stations

- **Actor:** Guest or authenticated user.
- **Priority:** Must.
- **Preconditions:** None.
- **Requirement:** The system shall resolve origin and destination station codes through `GET /api/v1/stations` or the search form's station lookup, accepting 3–5 uppercase station codes.
- **Expected result:** Only valid, active station codes can be submitted.
- **Acceptance criteria:** AC1 a valid code resolves to one station; AC2 an unknown or malformed code is rejected before search; AC3 inactive stations are excluded by default.
- **Source:** R8 §10.1–10.2; R9 §3.

#### FR-SEARCH-002 — Search schedules

- **Actor:** Guest or authenticated user.
- **Priority:** Must.
- **Preconditions:** Origin and destination differ; date is today or later in Dhaka time.
- **Requirement:** The system shall expose `GET /api/v1/schedules` with `origin`, `destination`, `date`, optional `class`, optional `passengers` (1–6), and pagination. It shall resolve the station pair through `routes.pairs`, join `schedules` with `status: "scheduled"` for the Dhaka service date, exclude departures in the past, filter by class when supplied, and compute segment-aware availability from `seat_inventory` for `[fromIdx, toIdx)` at request time.
- **Expected result:** A passenger receives only bookable trips with fares and availability.
- **Acceptance criteria:** AC1 only scheduled future trips appear; AC2 a pair not served by a route returns `400 INVALID_ROUTE`; AC3 `origin === destination` returns `400`; AC4 a past date returns `400 INVALID_DATE`; AC5 `passengers` filters trips without enough contiguous availability.
- **Source:** R8 §10.2; R6 §6.1; R4 BR2–BR3.

#### FR-SEARCH-003 — Return fares and availability in results

- **Actor:** API.
- **Priority:** Must.
- **Preconditions:** A search matches at least one schedule.
- **Requirement:** Each result shall include the schedule id, train number/name, route summary with `fromIdx`/`toIdx`, service date, departure/arrival times, duration, status, `fareByClass`, and advisory `availability` per class. Availability in search results shall be labelled advisory and may change before booking.
- **Expected result:** The client can compare trips without opening each detail page.
- **Acceptance criteria:** AC1 every result contains the documented fields; AC2 fares are decimal strings; AC3 availability matches the interval invariant at read time; AC4 the response does not claim availability is guaranteed.
- **Source:** R8 §10.2; R9 §1, §5.

#### FR-SEARCH-004 — Show schedule detail

- **Actor:** Guest or authenticated user.
- **Priority:** Must.
- **Preconditions:** Schedule exists and is not retired.
- **Requirement:** The system shall expose `GET /api/v1/schedules/:id` with the ordered stops, timings, distances, coach summary, `fareByClass`, currency, and status.
- **Expected result:** The journey detail page can render the stop timeline and class fares.
- **Acceptance criteria:** AC1 the stop order matches `routes.stops`; AC2 fares and currency match the schedule; AC3 an unknown id returns `404`; AC4 an invalid ObjectId returns `400`.
- **Source:** R8 §10.3; R9 §1.

### 4.9 Seat availability

#### FR-AVAIL-001 — Derive seat states for a segment

- **Actor:** Guest or authenticated user.
- **Priority:** Must.
- **Preconditions:** Schedule exists and is bookable; `fromIdx < toIdx`.
- **Requirement:** The system shall expose `GET /api/v1/schedules/:id/seats` with `fromIdx`, `toIdx`, and optional `class`. It shall return coaches and seats with `status` derived for the requested segment: `available` when no unexpired overlapping interval exists, `held` when a live hold overlaps, and `booked` when a confirmed interval overlaps. Each seat shall include its fare.
- **Expected result:** The seat map reflects the exact segment being purchased.
- **Acceptance criteria:** AC1 a seat free for the segment is `available`; AC2 a live hold overlap is `held`; AC3 a confirmed overlap is `booked`; AC4 an invalid segment returns `400 INVALID_SEGMENT`; AC5 a non-bookable schedule returns `409 SCHEDULE_NOT_BOOKABLE`.
- **Source:** R8 §10.4; R6 §6.3; R4 BR15–BR18.

#### FR-AVAIL-002 — Apply lazy hold expiry

- **Actor:** API.
- **Priority:** Must.
- **Preconditions:** A seat interval has `heldUntil <= now`.
- **Requirement:** The system shall ignore expired holds on every read and confirmation, even if the sweeper has not run. A booking whose `holdExpiresAt <= now` shall read as `expired` and shall not be confirmable.
- **Expected result:** Availability is correct without relying on a background job.
- **Acceptance criteria:** AC1 with the sweeper disabled, an expired hold reads as available; AC2 an expired booking cannot confirm; AC3 running the sweeper changes no business outcome, only persisted cleanup.
- **Source:** R6 §2, §6.3; R8 §10.4, §11.1; R5 §4.

#### FR-AVAIL-003 — Cache availability safely

- **Actor:** API.
- **Priority:** Should.
- **Preconditions:** A seat-map request is served.
- **Requirement:** The system shall send `Cache-Control: public, max-age=5` for anonymous seat-map requests and `private, no-store` when an `Authorization` header is present.
- **Expected result:** Public reads are briefly cacheable; authenticated reads are never cached.
- **Acceptance criteria:** AC1 the headers match the rule; AC2 an authenticated request is not stored by a shared cache; AC3 cached availability is never treated as authoritative at booking.
- **Source:** R8 §10.4.

### 4.10 Temporary seat reservation

#### FR-HOLD-001 — Acquire seats atomically with booking creation

- **Actor:** Passenger.
- **Priority:** Must.
- **Preconditions:** Authenticated passenger; schedule bookable; 1–6 distinct seats of one class.
- **Requirement:** The system shall acquire seat holds only through `POST /api/v1/bookings`. Inside one transaction it shall lock each requested interval `[fromIdx, toIdx)`, create the booking in `held`, enforce quotas, write a booking event, and commit. A standalone `/api/v1/holds` resource shall not exist; a request to it shall return `404`.
- **Expected result:** Either all requested seats and the booking are created, or no partial hold remains.
- **Acceptance criteria:** AC1 a successful request creates one booking and one interval per seat; AC2 a failure on any seat leaves no interval and no booking; AC3 `/api/v1/holds` returns `404`; AC4 seat ids are processed in sorted order.
- **Source:** R8 §11–12.2; R6 §6.3, §7; R5 §3.

#### FR-HOLD-002 — Enforce one active hold per user

- **Actor:** API / database.
- **Priority:** Must.
- **Preconditions:** The passenger already has a live held booking.
- **Requirement:** The system shall enforce BR13 with a partial unique index on `bookings.userId` where `status: "held"`. A second hold attempt shall return `409 ACTIVE_HOLD_EXISTS`.
- **Expected result:** One passenger cannot hold two bookings at once in v1.
- **Acceptance criteria:** AC1 the database rejects a second held booking even under concurrency; AC2 the API maps the conflict to `409 ACTIVE_HOLD_EXISTS`; AC3 expiring or cancelling the first hold permits a new one.
- **Source:** R4 BR13; R8 §11.1, §12.2.

#### FR-HOLD-003 — Set and expose the hold TTL

- **Actor:** API.
- **Priority:** Must.
- **Preconditions:** A booking is created.
- **Requirement:** The system shall set a 10-minute TTL. `bookings.holdExpiresAt` and every acquired interval's `heldUntil` shall be written from the same timestamp. Booking reads shall return `holdExpiresAt` and a server-computed `holdSecondsRemaining`; the client clock shall never be authoritative.
- **Expected result:** All seats in one booking expire together.
- **Acceptance criteria:** AC1 all timestamps match to the millisecond; AC2 the countdown is derived from the server value; AC3 the countdown reaches zero at the documented time; AC4 a client clock change does not extend the hold.
- **Source:** R8 §11.1, §12.1; R4 BR19; R7 §14.2.

#### FR-HOLD-004 — Release a hold

- **Actor:** Passenger owner or admin.
- **Priority:** Must.
- **Preconditions:** Booking status is `held`.
- **Requirement:** The system shall release a hold through `DELETE /api/v1/bookings/:id/hold`. In one transaction it shall transition `held → cancelled` with reason `hold_released`, pull the seat intervals, decrement the quota, and write an event. The operation shall be idempotent.
- **Expected result:** Seats return to availability and the booking becomes terminal without a refund.
- **Acceptance criteria:** AC1 the seats become available; AC2 a repeat call returns `200` with an empty `releasedSeatIds`; AC3 a confirmed booking returns `409 BOOKING_NOT_HELD`; AC4 an expired booking returns `409 BOOKING_EXPIRED`.
- **Source:** R8 §11.2; R4 BR20.

#### FR-HOLD-005 — Expire holds lazily and by sweeper

- **Actor:** API / scheduler.
- **Priority:** Must.
- **Preconditions:** `holdExpiresAt <= now`.
- **Requirement:** The system shall expire held bookings on read and by an idempotent sweeper/job. Expiry shall transition `held → expired`, release intervals, and decrement the quota once. Correctness shall not depend on the job firing on time.
- **Expected result:** Seats are sellable after expiry even during a scheduler outage.
- **Acceptance criteria:** AC1 a lazy read reports `expired`; AC2 the sweeper converges the persisted state; AC3 double expiry does not double-decrement the quota; AC4 an expired booking is never confirmed by a later payment.
- **Source:** R6 §2, §6.3; R4 BR19–BR21; R5 §4.

### 4.11 Passenger information

#### FR-PAX-001 — Enforce passenger count

- **Actor:** Passenger.
- **Priority:** Must.
- **Preconditions:** A booking request includes seats and passengers.
- **Requirement:** The system shall accept 1–6 passengers per booking and require `passengers.length === seats.length`. `passengers[i]` shall be assigned to `seats[i]`. All seats shall be on the same schedule and in the same class in v1.
- **Expected result:** Every seat has exactly one named passenger.
- **Acceptance criteria:** AC1 zero or seven passengers returns `400`/`422`; AC2 a count mismatch returns `400 VALIDATION_ERROR`; AC3 mixed classes return `422 CLASS_MISMATCH`; AC4 the seat–passenger assignment is stable in the response.
- **Source:** R8 §12.2; R4 BR11–BR12; R11 §3.

#### FR-PAX-002 — Validate passenger fields

- **Actor:** API.
- **Priority:** Must.
- **Preconditions:** Passenger data is submitted.
- **Requirement:** The system shall validate each passenger's `name` (1–120), `age` (integer 0–120), `gender` (`male`, `female`, `other`), `idType` (`nid`, `passport`, `birth_registration`), and `idNumber` (4–30 alphanumerics). It shall validate the contact block: `name`, a valid `email`, and `phone` matching `^\+?[0-9]{10,15}$`.
- **Expected result:** Invalid passenger or contact data is rejected before any seat is held.
- **Acceptance criteria:** AC1 each field boundary has a negative test; AC2 invalid identity types are rejected; AC3 invalid contact data returns field-level details; AC4 validation runs server-side, not only in the client.
- **Source:** R8 §12.2; R11 §5.

#### FR-PAX-003 — Protect passenger identity data

- **Actor:** API.
- **Priority:** Must.
- **Preconditions:** Passenger data is stored or returned.
- **Requirement:** The system shall return `idNumberMasked` (for example `******7890`) instead of the full identity number in every API response, including admin responses. It shall never log full identity numbers, and shall store only what the approved schema requires.
- **Expected result:** Identity numbers cannot be harvested from list, detail, ticket, or log surfaces.
- **Acceptance criteria:** AC1 booking and admin responses contain only the masked value; AC2 logs contain no full identity number; AC3 the ticket PDF shows only what is approved for passenger display; AC4 no endpoint returns the raw value.
- **Source:** R8 §12.1; R6 §9.2; R13 EP-11.

### 4.12 Booking creation and management

#### FR-BOOK-001 — Create a booking atomically

- **Actor:** Passenger.
- **Priority:** Must.
- **Preconditions:** Schedule bookable; valid segment; 1–6 available seats of one class; `Idempotency-Key` present.
- **Requirement:** The system shall create a booking through `POST /api/v1/bookings`. It shall validate the schedule, segment, seats, class, passenger count, and coupon; compute fares from `schedules.fareByClass`; acquire each seat interval; enforce the quota; insert the booking with a generated PNR; write a booking event; and commit in one transaction. It shall not accept a client-supplied fare or total.
- **Expected result:** `201` with the full booking object in `held` status, or no state change.
- **Acceptance criteria:** AC1 a valid request creates the booking and all holds; AC2 any seat conflict aborts the whole transaction; AC3 the response includes `pnr`, `holdExpiresAt`, `seats`, and `fareBreakdown`; AC4 a client-supplied amount field is rejected.
- **Source:** R8 §12.2; R6 §6.2–6.3; R4 BR8, BR11–BR18.

#### FR-BOOK-002 — Generate a unique PNR

- **Actor:** API.
- **Priority:** Must.
- **Preconditions:** A booking is being inserted.
- **Requirement:** The system shall generate an 8-character uppercase Crockford base32 PNR matching `^[0-9A-HJKMNP-TV-Z]{8}$`. The PNR shall be globally unique. On an `E11000` duplicate, the system shall regenerate and retry the transaction, up to 5 attempts, then return `503 PNR_GENERATION_FAILED`.
- **Expected result:** Every booking has one stable, human-readable PNR.
- **Acceptance criteria:** AC1 the format and length are correct; AC2 a forced collision causes a retry, not a duplicate; AC3 exhausting retries returns `503` with no booking; AC4 the first payment attempt uses this PNR as `tran_id`.
- **Source:** R8 §3, §12.2; R7 §9.3; R6 §6.4.

#### FR-BOOK-003 — Compute fares server-side

- **Actor:** API.
- **Priority:** Must.
- **Preconditions:** A booking request is valid.
- **Requirement:** The system shall compute each seat fare from the schedule's class fare and compute `subtotal`, `taxAmount`, `discount`, and `total` as `sum(seat fares) + tax − discount`. The tax rate shall be configurable with a default of `0%`. A coupon shall apply at most once per booking and shall not exceed the subtotal. `totalFare` shall be the authoritative payment amount. All money values shall be decimal strings.
- **Expected result:** The booking stores a reproducible fare breakdown that matches the payment amount.
- **Acceptance criteria:** AC1 the total equals the documented formula; AC2 a coupon larger than the subtotal cannot create a negative total; AC3 client-supplied prices are ignored or rejected; AC4 the payment amount equals `bookings.totalFare`.
- **Source:** R4 BR8–BR10; R8 §12.1–12.2; R7 §14.1.

#### FR-BOOK-004 — Enforce booking quotas

- **Actor:** API / database.
- **Priority:** Must.
- **Preconditions:** A passenger requests a booking.
- **Requirement:** The system shall enforce BR14: at most two bookings per user per schedule in v1, using `booking_quotas` and a transactional counter update. A third attempt shall return `409 BOOKING_LIMIT_REACHED`. Cancellation or expiry shall decrement the appropriate counter exactly once.
- **Expected result:** A user cannot hoard inventory beyond the approved limit.
- **Acceptance criteria:** AC1 the third booking is rejected; AC2 concurrent attempts cannot exceed the limit; AC3 cancel/expiry decrements once; AC4 the counter and bookings reconcile for a fixed dataset.
- **Source:** R4 BR14; R7 §6; R8 §12.2.

#### FR-BOOK-005 — Make booking creation idempotent

- **Actor:** Passenger.
- **Priority:** Must.
- **Preconditions:** `Idempotency-Key` is 8–64 characters matching `^[A-Za-z0-9._:-]+$`.
- **Requirement:** The system shall store a unique `(userId, idempotencyKey)` with a canonical payload hash on the booking. A replay with the same payload shall return `200` with the original booking and `meta.idempotentReplay: true`. A replay with a different payload shall return `409 IDEMPOTENCY_KEY_REUSED`. Keys shall never be recycled.
- **Expected result:** Network retries cannot create duplicate bookings or double-hold seats.
- **Acceptance criteria:** AC1 same key and payload returns the original booking; AC2 same key with different seats/passengers returns `409`; AC3 no second hold is created; AC4 the replay response is marked in `meta`.
- **Source:** R8 §3.1, §7, §12.2.

#### FR-BOOK-006 — Enforce seat and class limits

- **Actor:** API.
- **Priority:** Must.
- **Preconditions:** Seat ids are submitted.
- **Requirement:** The system shall require 1–6 distinct seat ids that belong to the schedule, are active, and share one class. It shall reject duplicates, seats from another schedule, seats from another class (`422 CLASS_MISMATCH`), and more than six seats.
- **Expected result:** A booking cannot mix inventory or exceed the per-booking limit.
- **Acceptance criteria:** AC1 duplicate ids return `400`; AC2 a foreign seat id returns `404`/`422`; AC3 mixed classes return `422 CLASS_MISMATCH`; AC4 seven seats return `400`.
- **Source:** R8 §12.2; R4 BR11–BR12.

#### FR-BOOK-007 — Return booking detail with server-computed actions

- **Actor:** Passenger owner or admin.
- **Priority:** Must.
- **Preconditions:** Booking exists.
- **Requirement:** The system shall expose `GET /api/v1/bookings/:id` with the full booking object and an `actions` object computed server-side from status, ownership, hold expiry, and schedule state: `canPay`, `canCancel`, `canDownloadTicket`, `canRetryPayment`. The client shall not derive permissions.
- **Expected result:** The UI shows only actions the server will allow.
- **Acceptance criteria:** AC1 a held booking with live hold returns `canPay: true`; AC2 a confirmed booking returns `canDownloadTicket: true`; AC3 an expired booking returns all pay/cancel actions false; AC4 a non-owner passenger receives `404`.
- **Source:** R8 §12.4; R9 §5.

#### FR-BOOK-008 — Record booking lifecycle events

- **Actor:** API.
- **Priority:** Must.
- **Preconditions:** A booking state changes.
- **Requirement:** The system shall append a `booking_events` row for creation, hold release, expiry, confirmation, cancellation, and refund-state changes, including actor, prior status, next status, reason, and timestamp. `booking_events` shall be append-only.
- **Expected result:** Every booking transition is reconstructable for support and audit.
- **Acceptance criteria:** AC1 each transition writes exactly one event; AC2 no event is updated or deleted by normal flows; AC3 an idempotent replay does not duplicate an event; AC4 events correlate with the booking id and request id.
- **Source:** R7 §6; R6 §9.3; R13 EP-07.

### 4.13 SSLCommerz payment initiation

#### FR-PAY-001 — Accept only a booking reference at checkout

- **Actor:** Passenger owner.
- **Priority:** Must.
- **Preconditions:** Booking is `held`; `Idempotency-Key` present.
- **Requirement:** The system shall expose `POST /api/payments/checkout` (also `/api/v1/payments/checkout`) with a strict body containing only `bookingId`. It shall reject any client-supplied amount, currency, PNR, `tran_id`, or unknown field. A non-owner shall receive `404 BOOKING_NOT_FOUND`.
- **Expected result:** No price or transaction identity can be injected by the client.
- **Acceptance criteria:** AC1 only `bookingId` is accepted; AC2 extra fields return `400 VALIDATION_ERROR`; AC3 a non-owner gets `404`; AC4 unauthenticated access returns `401`.
- **Source:** R8 §13.2; R6 §6.4, §9.1.

#### FR-PAY-002 — Source amount and currency from the database

- **Actor:** API.
- **Priority:** Must.
- **Preconditions:** A valid booking is loaded.
- **Requirement:** The system shall read `amount` from `bookings.totalFare` (Decimal128 converted to a 2-decimal string) and `currency` from the booking (`BDT` in v1). It shall enforce `10.00 <= amount <= 500000.00`, returning `422 AMOUNT_TOO_SMALL` or `422 AMOUNT_TOO_LARGE` outside the range.
- **Expected result:** The gateway amount always equals the persisted booking total.
- **Acceptance criteria:** AC1 the initiated amount equals `totalFare`; AC2 a booking below/above the gateway range is rejected; AC3 currency is `BDT`; AC4 no client value influences either field.
- **Source:** R8 §13.2; R6 §6.4; R4 BR22.

#### FR-PAY-003 — Guard checkout eligibility

- **Actor:** API.
- **Priority:** Must.
- **Preconditions:** Checkout is requested.
- **Requirement:** The system shall require `booking.status === "held"`, `holdExpiresAt > now`, schedule `scheduled`, and every seat interval still held by this booking. It shall reject a booking in any other state. A captured anomaly already under review shall return `409 PAYMENT_REVIEW_REQUIRED`.
- **Expected result:** Payment cannot start for an expired, cancelled, confirmed, or inconsistent booking.
- **Acceptance criteria:** AC1 an expired hold returns `409 BOOKING_EXPIRED`; AC2 a confirmed/cancelled booking returns `409 BOOKING_NOT_PAYABLE`; AC3 a lost seat interval prevents initiation; AC4 a cancelled schedule returns `422 SCHEDULE_CANCELLED`.
- **Source:** R8 §13.2; R6 §6.4; R4 BR24.

#### FR-PAY-004 — Create one active payment attempt

- **Actor:** API.
- **Priority:** Must.
- **Preconditions:** Checkout guards pass.
- **Requirement:** The system shall deactivate the previous active attempt and insert a payment row with `status: "initiating"`, `active: true`, and a 30-second lease **before** calling the gateway. A partial unique index shall enforce one `active` attempt per booking. A booking shall have at most five attempts; a sixth returns `409 PAYMENT_ATTEMPTS_EXHAUSTED`.
- **Expected result:** Concurrent checkout requests cannot open two live gateway sessions.
- **Acceptance criteria:** AC1 the payment row exists before the gateway call; AC2 two concurrent initiations produce one active row; AC3 a sixth attempt is rejected; AC4 the loser gets `409 PAYMENT_INITIATION_IN_PROGRESS` or the winner's session.
- **Source:** R8 §13.2; R7 §8, §11; R13 EP-08.

#### FR-PAY-005 — Create a hosted gateway session

- **Actor:** API.
- **Priority:** Must.
- **Preconditions:** An `initiating` payment row is committed.
- **Requirement:** The system shall call SSLCommerz `POST /gwprocess/v4/api.php` outside the MongoDB transaction with server-held credentials and form encoding. It shall require `status === "SUCCESS"` and a `GatewayPageURL` whose host is exactly `sandbox.sslcommerz.com` or `securepay.sslcommerz.com`. It shall persist `sessionKey`, `gatewayUrl`, `gatewaySessionExpiresAt` (about 30 minutes), set `status: "initiated"`, and clear the lease.
- **Expected result:** The client receives an allowlisted redirect URL and never constructs one.
- **Acceptance criteria:** AC1 a `FAILED` gateway response maps to `502 GATEWAY_REJECTED`; AC2 a non-allowlisted host is rejected; AC3 the persisted URL is the one returned to the client; AC4 credentials never appear in the response or logs.
- **Source:** R8 §13.2; R6 §6.4; R8 §13.1.

#### FR-PAY-006 — Map PNR and retry transaction ids

- **Actor:** API.
- **Priority:** Must.
- **Preconditions:** A payment attempt is created.
- **Requirement:** Attempt 1 shall use `transactionId = booking.pnr`. Attempt `n` shall use `"<pnr>-R<n>"` only when the gateway rejects re-initiation of the same `tran_id`. Every `transactionId` shall be globally unique and at most 30 characters. The mapping shall remain resolvable through `payments.bookingId` and `payments.pnr`.
- **Expected result:** Each attempt is traceable to exactly one booking.
- **Acceptance criteria:** AC1 attempt 1 equals the PNR; AC2 a retry id matches the documented pattern and length; AC3 duplicate `transactionId` is impossible; AC4 the payment row maps to the booking and PNR.
- **Source:** R8 §13.1–13.2; R6 §6.4; R7 §9.3.

#### FR-PAY-007 — Make checkout idempotent

- **Actor:** Passenger.
- **Priority:** Must.
- **Preconditions:** A checkout request is repeated with the same key.
- **Requirement:** The system shall store `(userId, idempotencyKey)` with a payload hash on the payment. A same-payload replay shall return `200` with the same `paymentId` and `gatewayUrl` and `meta.idempotentReplay: true`. A different payload shall return `409 IDEMPOTENCY_KEY_REUSED`.
- **Expected result:** Retries do not create a second attempt or session.
- **Acceptance criteria:** AC1 the replay returns the stored session; AC2 a changed payload returns `409`; AC3 no new payment row is created; AC4 the attempt count is unchanged.
- **Source:** R8 §7, §13.2.

#### FR-PAY-008 — Resolve ambiguous gateway outcomes

- **Actor:** API.
- **Priority:** Must.
- **Preconditions:** A gateway call times out or its outcome is unknown.
- **Requirement:** The system shall not retry blindly. After the 30-second initiation lease expires, it shall query the SSLCommerz Transaction Query API by `transactionId` before creating a replacement attempt. Two live gateway sessions for one booking shall be forbidden.
- **Expected result:** An ambiguous timeout cannot produce duplicate charges or duplicate sessions.
- **Acceptance criteria:** AC1 a timeout leaves the attempt `initiating` until the lease expires; AC2 the query runs before a new attempt; AC3 an existing session is reused when found; AC4 no two active sessions exist.
- **Source:** R8 §13.2; R6 §6.4.

#### FR-PAY-009 — Expose payment status and next action

- **Actor:** Passenger owner or admin.
- **Priority:** Must.
- **Preconditions:** A payment exists.
- **Requirement:** The system shall expose `GET /api/payments/:id/status` using the payment ObjectId, not the `tran_id`. It shall return the payment, booking summary, gateway state, and `nextAction` in `{poll, redirect_to_gateway, retry_payment, wait_for_admin, none}`. Only `reconcile-payment` and the IPN may change payment state.
- **Expected result:** The return page can poll or show the correct action without mutating state.
- **Acceptance criteria:** AC1 an initiated attempt with a live hold returns `redirect_to_gateway`; AC2 a terminal failed attempt with a live hold returns `retry_payment`; AC3 a `review` attempt returns `wait_for_admin`; AC4 an unknown or unowned payment returns `404`.
- **Source:** R8 §13.4–13.5; R9 §5–6.

#### FR-PAY-010 — Separate sandbox and live configuration

- **Actor:** Operator / API.
- **Priority:** Must.
- **Preconditions:** The service starts with payment configuration.
- **Requirement:** The system shall select the gateway base URL from `SSLCOMMERZ_IS_SANDBOX` (`true` = sandbox, `false` = live) and shall not accept an arbitrary gateway host. Credentials shall exist only in server environment variables. Startup shall fail fast if credentials are missing in a mode that requires payments. v1 acceptance shall use sandbox credentials only.
- **Expected result:** Sandbox and live cannot be mixed, and credentials cannot leak to the client.
- **Acceptance criteria:** AC1 `true` uses sandbox and `false` uses live; AC2 an unknown mode value fails validation; AC3 missing credentials stop startup when payments are enabled; AC4 the client bundle contains no `SSLCOMMERZ_*` value.
- **Source:** R6 §8.3, §9.1; R8 §13; R17.

### 4.14 Payment verification and IPN handling

#### FR-IPN-001 — Accept the IPN as an unauthenticated form post

- **Actor:** SSLCommerz gateway.
- **Priority:** Must.
- **Preconditions:** The route is publicly reachable.
- **Requirement:** The system shall expose `POST /api/payments/ipn` (also `/api/v1/payments/ipn`) accepting only `application/x-www-form-urlencoded` with a 64 KB body limit. It shall not require a session, accept JSON, or treat cookies as identity.
- **Expected result:** A gateway notification is parsed and routed without user authentication.
- **Acceptance criteria:** AC1 form posts are parsed; AC2 JSON returns `415`; AC3 oversized bodies return `413`; AC4 no session is required or trusted.
- **Source:** R8 §13.3; R6 §6.5.

#### FR-IPN-002 — Validate the store

- **Actor:** API.
- **Priority:** Must.
- **Preconditions:** The form contains `store_id`.
- **Requirement:** The system shall reject a `store_id` that does not match the configured store with `400 INVALID_STORE` and no state change.
- **Expected result:** Notifications from another merchant cannot affect this system.
- **Acceptance criteria:** AC1 the configured store proceeds; AC2 a different store returns `400`; AC3 no payment or booking row is modified on rejection.
- **Source:** R8 §13.3; R6 §6.5.

#### FR-IPN-003 — Resolve the payment idempotently

- **Actor:** API.
- **Priority:** Must.
- **Preconditions:** The form contains `tran_id`.
- **Requirement:** The system shall look up `payments` by `transactionId`. An unknown id shall return `404 UNKNOWN_TRANSACTION` with no state change. A payment already `success` shall return `200 { "status": "ok" }` without reprocessing.
- **Expected result:** Duplicate success notifications are harmless.
- **Acceptance criteria:** AC1 an unknown `tran_id` returns `404`; AC2 an already-success payment returns `200`; AC3 no second ticket, refund, or event is produced; AC4 the response echoes no booking or gateway data.
- **Source:** R8 §13.3; R4 BR25.

#### FR-IPN-004 — Record non-success IPN statuses

- **Actor:** API.
- **Priority:** Must.
- **Preconditions:** The IPN status is `FAILED`, `CANCELLED`, `EXPIRED`, or `UNATTEMPTED`.
- **Requirement:** The system shall apply a conditional terminal transition only from `initiated` or `initiating`, record `ipnState`, `ipnLastStatus`, `ipnReceivedAt`, and return `200`. The booking shall remain `held` until its TTL so the passenger can retry. A later `VALID` IPN for the same `tran_id` may still succeed while the hold is alive.
- **Expected result:** A failure notification does not strand the booking or release seats early.
- **Acceptance criteria:** AC1 the attempt becomes terminal; AC2 the booking remains `held`; AC3 a retry is allowed; AC4 a late `VALID` notification can still confirm while the hold is alive.
- **Source:** R8 §13.3; R4 BR24.

#### FR-IPN-005 — Call the Order Validation API

- **Actor:** API.
- **Priority:** Must.
- **Preconditions:** The IPN status is `VALID` and `val_id` is present.
- **Requirement:** The system shall call the SSLCommerz Order Validation API with `val_id`, `store_id`, `store_passwd`, `format=json`, and `v=1`, using a 5-second timeout and no redirects. `APIConnect` must be `DONE`; the validated status must be `VALID` or `VALIDATED`. A missing `val_id` shall return `400 VALIDATION_ERROR`. A timeout, network error, or 5xx shall return `503 VALIDATION_UNAVAILABLE` with `ipnState: "error"` and no state change. An `INVALID_TRANSACTION` result shall be recorded as `rejected` and return `200`.
- **Expected result:** Only a server-validated transaction can confirm a booking.
- **Acceptance criteria:** AC1 a valid `val_id` is validated; AC2 validation outage returns `503` and leaves state unchanged; AC3 an invalid transaction never confirms; AC4 the handler does not follow redirects or trust the IPN hash alone.
- **Source:** R8 §13.3; R6 §6.5, §9.1.

#### FR-IPN-006 — Compare validated fields with trusted data

- **Actor:** API.
- **Priority:** Must.
- **Preconditions:** The Order Validation response is available.
- **Requirement:** The system shall verify that the validated `tran_id` equals the IPN and stored `transactionId`; the validated amount equals `bookings.totalFare` in integer paisa; the currency is `BDT`; the stored `mode`/`storeId` snapshot still matches configuration. If `risk_level === 1`, the payment shall move to `review`, an admin shall be alerted, and no auto-confirmation shall occur.
- **Expected result:** A mismatched or risky transaction cannot confirm the booking.
- **Acceptance criteria:** AC1 an amount mismatch is detected in paisa; AC2 a currency mismatch is rejected; AC3 a store/mode drift is rejected; AC4 risk level 1 produces `review` and an alert.
- **Source:** R8 §13.3; R6 §9.1; R7 §14.1.

#### FR-IPN-007 — Finalize confirmation transactionally

- **Actor:** API.
- **Priority:** Must.
- **Preconditions:** All validation checks pass.
- **Requirement:** The system shall run one transaction that: conditionally updates the booking `held → confirmed` guarded by `holdExpiresAt > now` and `version`; moves the quota `heldCount → confirmedCount`; confirms every seat interval for the booking requiring `modifiedCount === 1` for each; marks the payment `success` only after the booking and seats are confirmed; and upserts booking events and the outbox ticket/email job by `dedupeKey`.
- **Expected result:** Confirmation is all-or-nothing, and the ticket is queued exactly once.
- **Acceptance criteria:** AC1 one missed seat interval aborts the transaction; AC2 the payment is not `success` if the transaction aborts; AC3 a duplicate finalize produces no second event or ticket; AC4 the booking and seats agree after commit.
- **Source:** R8 §13.3; R6 §7; R7 §9.3.

#### FR-IPN-008 — Handle duplicate, late, and mismatched payments

- **Actor:** API.
- **Priority:** Must.
- **Preconditions:** Validation passed but the booking state or amount is anomalous.
- **Requirement:** If the booking was already confirmed by a different payment, the system shall mark this payment `duplicate_success`, set `fundsCaptured: true`, queue a refund, and return `200`. If the booking is `expired` or `cancelled`, it shall mark `paid_after_expiry`, queue a refund, and never revive the booking. If amount/currency mismatches, it shall mark `amount_mismatch`, queue a refund when funds were captured, alert an admin, and return `200`. Terminal bookings shall never be confirmed.
- **Expected result:** Money is refunded where required and state remains consistent.
- **Acceptance criteria:** AC1 a second success refunds and does not confirm twice; AC2 a paid-after-expiry booking stays terminal; AC3 an amount mismatch queues a refund; AC4 every anomaly returns `200` with no sensitive data.
- **Source:** R8 §13.3; R6 §7, §9.1; R4 BR26.

#### FR-IPN-009 — Guarantee IPN idempotency and concurrency safety

- **Actor:** API / database.
- **Priority:** Must.
- **Preconditions:** Multiple identical or concurrent IPNs arrive.
- **Requirement:** The system shall enforce a unique `payments.transactionId`, conditional status writes, unique `payment_events.dedupeKey` and `outbox.dedupeKey` upserts, and serialization on the booking row. At most one confirmation may commit; a loser shall observe `success` and return `200`. The database, not the handler, shall be the arbiter.
- **Expected result:** Replays, bursts, and races cannot double-confirm, double-refund, or double-send.
- **Acceptance criteria:** AC1 concurrent identical IPNs produce one success; AC2 dedupe keys prevent duplicate outbox jobs; AC3 a duplicate update matching zero rows is treated as processed; AC4 the IPN payload alone never marks a booking paid.
- **Source:** R8 §13.3; R7 §13; R4 BR25.

### 4.15 Ticket confirmation and retrieval

#### FR-TICKET-001 — Generate a ticket only after confirmation

- **Actor:** API / outbox worker.
- **Priority:** Must.
- **Preconditions:** Booking is `confirmed` and `paymentStatus = paid`.
- **Requirement:** The system shall generate the e-ticket PDF asynchronously after confirmation through the outbox, with bounded retries. A ticket-generation failure shall not change the confirmed booking state. A non-confirmed booking shall not produce a downloadable ticket.
- **Expected result:** Tickets exist only for paid, confirmed bookings.
- **Acceptance criteria:** AC1 a confirmed booking queues exactly one ticket job; AC2 a failed render retries without unconfirming; AC3 a held/cancelled/expired booking cannot download; AC4 retries are idempotent by `dedupeKey`.
- **Source:** R4 BR32; R6 §6.8, §9.3; R5 §4.

#### FR-TICKET-002 — Include approved ticket content

- **Actor:** API.
- **Priority:** Must.
- **Preconditions:** A ticket is generated.
- **Requirement:** The ticket shall contain the PNR, a QR code that resolves to the Operator validation route, journey details (train, origin, destination, date, departure, class, coach, seats), passenger names, and the fare. It shall be generated from the immutable booking snapshot, not from mutable catalog data.
- **Expected result:** The ticket remains accurate even if the catalog changes later.
- **Acceptance criteria:** AC1 all listed fields are present; AC2 the QR resolves to the validation path with the PNR; AC3 later catalog edits do not alter an issued ticket; AC4 no full identity number appears.
- **Source:** R4 BR33; R6 §6.8; R8 §12.7.

#### FR-TICKET-003 — Serve the ticket to the owner or admin

- **Actor:** Passenger owner or admin.
- **Priority:** Must.
- **Preconditions:** Booking is confirmed and `ticketAvailable = true`.
- **Requirement:** The system shall serve `GET /api/v1/bookings/:id/ticket` as `application/pdf` with `Content-Disposition: attachment; filename="ticket-<pnr>.pdf"`. It shall return `409 TICKET_NOT_READY` when the ticket is not available and `503 TICKET_RENDER_FAILED` on a render failure.
- **Expected result:** Only authorized users can download a generated ticket.
- **Acceptance criteria:** AC1 the owner receives a PDF; AC2 a non-owner gets `404`/`403`; AC3 a held booking gets `409`; AC4 the filename contains the PNR.
- **Source:** R8 §12.7; R4 BR32.

#### FR-TICKET-004 — Deliver the ticket link by email

- **Actor:** Outbox worker.
- **Priority:** Should.
- **Preconditions:** A ticket has been generated.
- **Requirement:** The system shall queue a confirmation email containing the PNR and a link to the ticket through the outbox. The email adapter/provider is an external dependency; delivery shall be retried with bounded attempts and deduplicated.
- **Expected result:** The passenger receives a retrievable ticket link after confirmation.
- **Acceptance criteria:** AC1 a confirmed booking queues one email job; AC2 the job is deduplicated with the ticket job; AC3 retries are bounded; AC4 a delivery failure does not unconfirm the booking.
- **Source:** R2 FR6; R3 §8; R6 §9.3; R11 §8.

### 4.16 Booking history

#### FR-HIST-001 — List the passenger's bookings

- **Actor:** Passenger.
- **Priority:** Must.
- **Preconditions:** Authenticated.
- **Requirement:** The system shall expose `GET /api/v1/bookings` for the caller's bookings with optional `status`, `paymentStatus`, `upcoming`, `page`, and `limit` (max 50). Results shall be newest first and include id, PNR, status, payment status, journey, total fare, currency, hold expiry, departure time, and creation time. Expired holds shall read as `expired` even before the sweeper persists the transition.
- **Expected result:** The passenger can find current and past bookings.
- **Acceptance criteria:** AC1 only the caller's bookings are returned; AC2 filters compose; AC3 pagination metadata is correct; AC4 an expired hold displays as expired.
- **Source:** R8 §12.3; R9 §1.

#### FR-HIST-002 — Show booking detail and allowed actions

- **Actor:** Passenger owner or admin.
- **Priority:** Must.
- **Preconditions:** Booking exists.
- **Requirement:** The system shall return the full booking, payment summary, and server-computed `actions` on `GET /api/v1/bookings/:id`, as specified in FR-BOOK-007.
- **Expected result:** The detail page can render passengers, seats, payment, status history, and the correct primary action.
- **Acceptance criteria:** AC1 all approved fields are present; AC2 action flags match the booking state; AC3 a non-owner passenger gets `404`; AC4 payment attempts do not leak another user's data.
- **Source:** R8 §12.4; R9 §1.

#### FR-HIST-003 — Let admins search all bookings

- **Actor:** Admin.
- **Priority:** Must.
- **Preconditions:** Admin role.
- **Requirement:** The system shall expose `GET /api/v1/admin/bookings` with filters `pnr`, `status`, `paymentStatus`, `scheduleId`, `userId`, `from`, `to` (maximum range 366 days), `page`, and `limit` (max 100). Results shall include passenger count, seat numbers, payment status, and total fare.
- **Expected result:** Support staff can locate and inspect any booking.
- **Acceptance criteria:** AC1 each filter works alone and combined; AC2 a range longer than 366 days returns `400`; AC3 pagination is capped at 100; AC4 admin detail uses the owner-or-admin booking route.
- **Source:** R8 §15.6; R9 §7.

### 4.17 Cancellation and refunds

#### FR-CANCEL-001 — Cancel a held booking

- **Actor:** Passenger owner or admin.
- **Priority:** Must.
- **Preconditions:** Booking is `held`.
- **Requirement:** The system shall cancel a held booking through `POST /api/v1/bookings/:id/cancel`, release its seat intervals, decrement the quota, set `status: cancelled`, and leave `paymentStatus` unchanged. No refund shall be created.
- **Expected result:** Seats return to inventory without a financial side effect.
- **Acceptance criteria:** AC1 the seats become available; AC2 no refund row or gateway call is produced; AC3 repeating the cancel returns `200` with the current state; AC4 the reason is recorded when supplied.
- **Source:** R8 §12.5; R4 BR30.

#### FR-CANCEL-002 — Apply the passenger refund policy

- **Actor:** Passenger owner.
- **Priority:** Must.
- **Preconditions:** Booking is `confirmed` with a successful payment.
- **Requirement:** The system shall compute the refund from `bookings.totalFare`: full refund when departure is more than 24 hours away; 50% when departure is 0–24 hours away; `422 AFTER_DEPARTURE` after departure. The policy shall be recorded on the cancellation and the refund shall be queued asynchronously.
- **Expected result:** The refund matches the approved policy and is visible to the passenger.
- **Acceptance criteria:** AC1 more than 24 hours yields 100%; AC2 within 24 hours yields 50%; AC3 after departure returns `422`; AC4 the response includes policy and amount.
- **Source:** R4 BR27–BR29; R8 §12.5; R11 §9.

#### FR-CANCEL-003 — Allow admin override cancellation

- **Actor:** Admin.
- **Priority:** Must.
- **Preconditions:** Admin role re-read passes; reason supplied.
- **Requirement:** The system shall allow an admin to cancel any booking with a 3–500 character `reason` and `override: true`. The admin may supply `refundAmount` as a decimal string `>= 0` that does not exceed the captured amount. Overrides shall be audit-logged.
- **Expected result:** Support can resolve exceptions without bypassing the audit trail.
- **Acceptance criteria:** AC1 a non-owner cancellation without override is rejected; AC2 an override with reason succeeds; AC3 a refund above the captured amount returns `422 REFUND_EXCEEDS_CAPTURED`; AC4 the audit row records the reason and amount.
- **Source:** R8 §12.5, §15.6; R4 BR31; R13 EP-11.

#### FR-CANCEL-004 — Apply cancellation side effects atomically

- **Actor:** API.
- **Priority:** Must.
- **Preconditions:** Cancellation is eligible.
- **Requirement:** In one transaction the system shall conditionally transition the booking, terminally close any non-terminal payment attempt so a later IPN becomes `paid_after_expiry`, pull the seat intervals, decrement the quota, set `paymentStatus` to `refund_pending` (or `refunded` for zero refund), and upsert the refund row and outbox job.
- **Expected result:** A cancellation cannot release seats without recording the refund obligation.
- **Acceptance criteria:** AC1 all side effects commit together; AC2 a late IPN after cancellation cannot confirm; AC3 a zero refund marks `refunded` without a gateway call; AC4 a partial failure leaves the booking unchanged.
- **Source:** R8 §12.5; R6 §7; R7 §9.1.

#### FR-CANCEL-005 — Process refunds idempotently

- **Actor:** Outbox worker / API.
- **Priority:** Must.
- **Preconditions:** A refund obligation exists.
- **Requirement:** The system shall move `refundStatus` through `none → pending → processing → refunded`, or `processing → failed → processing` with bounded retries. A unique `refunds.paymentId` and deterministic `refundTranId` shall make repeated triggers return the existing refund. The cancellation request shall not wait for the gateway.
- **Expected result:** Each payment is refunded at most once and retries converge.
- **Acceptance criteria:** AC1 a repeated trigger returns the existing refund; AC2 the worker retries bounded failures; AC3 the booking shows `refund_pending` until success; AC4 no refund exceeds the captured amount.
- **Source:** R8 §7, §12.5; R7 §9.2; R4 BR30.

#### FR-CANCEL-006 — Report cancellation errors consistently

- **Actor:** API.
- **Priority:** Must.
- **Preconditions:** A cancellation is invalid or a dependency is unavailable.
- **Requirement:** The system shall return `409 NOT_CANCELLABLE` when the booking state forbids cancellation, `422 AFTER_DEPARTURE` after departure, `422 REFUND_EXCEEDS_CAPTURED` for an invalid override, and `503 REFUND_QUEUE_UNAVAILABLE` when the refund cannot be queued. A repeated cancellation of a terminal booking shall return `200` with the current state.
- **Expected result:** The client can distinguish terminal success, policy rejection, and retryable failure.
- **Acceptance criteria:** AC1 each code is reachable; AC2 idempotent repeat returns `200`; AC3 a `503` does not partially cancel; AC4 error responses use the standard envelope.
- **Source:** R8 §12.5; R8 §4.2.

### 4.18 Admin dashboard and management

#### FR-ADMIN-001 — Enforce admin authorization on every route

- **Actor:** Admin.
- **Priority:** Must.
- **Preconditions:** An admin route is called.
- **Requirement:** The system shall require `role = admin` and re-read `users.role` on every mutation. A demoted admin shall receive `403 ROLE_CHANGED`; a non-admin shall receive `403 FORBIDDEN`.
- **Expected result:** Admin capabilities cannot be retained after demotion or obtained by a passenger.
- **Acceptance criteria:** AC1 a passenger gets `403`; AC2 a demoted admin gets `403 ROLE_CHANGED`; AC3 the check runs before any write; AC4 read routes also require admin.
- **Source:** R8 §15.1; R6 §4.3; R13 EP-11.

#### FR-ADMIN-002 — Audit every admin mutation

- **Actor:** API.
- **Priority:** Must.
- **Preconditions:** An admin mutation is accepted.
- **Requirement:** The system shall write an `audit_logs` row with actor, role, action, entity type/id, redacted before/after values, reason (required for overrides), request id, and timestamp. Identity numbers, secrets, and card data shall not appear.
- **Expected result:** Every administrative change is attributable and reviewable.
- **Acceptance criteria:** AC1 each mutation writes exactly one row; AC2 the row contains the required fields; AC3 no PII or secret is present; AC4 a rejected mutation writes no business audit row.
- **Source:** R4 BR39; R8 §15.1; R6 §9.2.

#### FR-ADMIN-003 — Manage payments and refunds

- **Actor:** Admin.
- **Priority:** Must.
- **Preconditions:** Admin role.
- **Requirement:** The system shall expose `GET /api/v1/admin/payments`, `POST /api/v1/admin/payments/:id/refund`, and `GET /api/v1/admin/refunds`. Refunds shall require a reason, be idempotent per payment, and never exceed the captured amount.
- **Expected result:** An admin can resolve captured anomalies and inspect refund state.
- **Acceptance criteria:** AC1 payments list filters and paginates; AC2 a refund is idempotent; AC3 an over-refund is rejected; AC4 the action is audit-logged.
- **Source:** R8 §15.1, §15.7; R13 EP-11.

#### FR-ADMIN-004 — Provide revenue and occupancy reports

- **Actor:** Admin.
- **Priority:** Must.
- **Preconditions:** Admin role.
- **Requirement:** The system shall expose `GET /api/v1/admin/reports/revenue` and `GET /api/v1/admin/reports/occupancy` with a date range. Reports shall reconcile with the underlying bookings and payments for a fixed dataset. Cancellation reporting shown in the UI shall use the same data sources; its endpoint is not specified (OQ-09).
- **Expected result:** An admin can review revenue and occupancy for a period.
- **Acceptance criteria:** AC1 a fixed dataset produces the documented totals; AC2 a date range is validated; AC3 the figures reconcile with bookings/payments; AC4 the UI has a table equivalent for charts.
- **Source:** R2 FR9; R8 §15.8; R9 §7; R16 §11.

#### FR-ADMIN-005 — Manage users and roles

- **Actor:** Admin.
- **Priority:** Must.
- **Preconditions:** Admin role.
- **Requirement:** The system shall expose `GET /api/v1/admin/users` and `PATCH /api/v1/admin/users/:id/role`. The role shall be one of `passenger`, `admin`, or `operator`. An admin shall not change their own role (`409 SELF_ROLE_CHANGE_FORBIDDEN`) and the last remaining admin shall not be demoted (`409 LAST_ADMIN`). The change shall be audit-logged.
- **Expected result:** An admin can grant or revoke access without editing the database, and cannot remove the final administrator.
- **Acceptance criteria:** AC1 the list paginates; AC2 invalid roles return `422 INVALID_ROLE`; AC3 self-change returns `409 SELF_ROLE_CHANGE_FORBIDDEN`; AC4 demoting the last admin returns `409 LAST_ADMIN`; AC5 the change is audit-logged and takes effect on the next request.
- **Source:** R8 §15.9; R9 §7; R4 BR35, BR38.

#### FR-ADMIN-006 — Read the audit log

- **Actor:** Admin.
- **Priority:** Must.
- **Preconditions:** Admin role.
- **Requirement:** The system shall expose `GET /api/v1/admin/audit-logs` as a read-only, filterable list by actor, action, and date, with pagination.
- **Expected result:** An admin can investigate changes without modifying audit data.
- **Acceptance criteria:** AC1 filters work; AC2 no update/delete route exists; AC3 results include actor, action, entity, and timestamp; AC4 sensitive values are redacted.
- **Source:** R8 §15.10; R9 §7.

#### FR-ADMIN-007 — Support optimistic concurrency on admin edits

- **Actor:** Admin.
- **Priority:** Must.
- **Preconditions:** A `PATCH` includes `If-Match`.
- **Requirement:** The system shall compare the supplied version with the resource `version`. Missing header means last-write-wins with a version increment; a stale version shall return `409 VERSION_CONFLICT`.
- **Expected result:** Two administrators cannot silently overwrite each other.
- **Acceptance criteria:** AC1 a matching version succeeds and increments; AC2 a stale version returns `409`; AC3 a missing header still increments; AC4 the conflict response identifies the resource.
- **Source:** R8 §3.1, §15.1.

#### FR-ADMIN-008 — Preserve referenced catalog entities

- **Actor:** Admin / API.
- **Priority:** Must.
- **Preconditions:** A delete is requested.
- **Requirement:** The system shall retire, not hard-delete, any catalog entity referenced by a route, schedule, booking, or payment. Hard deletion is allowed only for an unreferenced entity and returns `204`. Referenced deletion shall return the documented conflict code (`STATION_IN_USE`, `TRAIN_IN_USE`, `ROUTE_IN_USE`, `COACH_LAYOUT_LOCKED`).
- **Expected result:** Historical bookings and tickets never lose their references.
- **Acceptance criteria:** AC1 each referenced entity type is protected; AC2 an unreferenced entity returns `204`; AC3 a retired entity is excluded from new schedules/search; AC4 the mutation is audit-logged.
- **Source:** R8 §15.1–15.5; R7 §5.

### 4.19 Operator ticket validation

#### FR-OPR-001 — Validate a ticket by PNR

- **Actor:** Operator or admin.
- **Priority:** Must.
- **Preconditions:** Authenticated with `operator` or `admin`.
- **Requirement:** The system shall expose `GET /api/v1/tickets/validate/:pnr` with an 8-character PNR matching the documented pattern. It shall return `valid: true` only when the booking is `confirmed`, `paymentStatus = paid`, and departure is within the allowed window (default 4 hours before to 2 hours after departure). Outside that window, it shall return `200` with `valid: false` and a reason.
- **Expected result:** An operator can distinguish a valid ticket from an invalid, used, cancelled, or out-of-window one.
- **Acceptance criteria:** AC1 a confirmed paid in-window ticket is valid; AC2 a cancelled or unpaid ticket is invalid with a reason; AC3 an out-of-window ticket is invalid with a reason; AC4 a malformed PNR returns `400`.
- **Source:** R8 §14.1; R4 BR34; R2 FR10.

#### FR-OPR-002 — Minimize validation data

- **Actor:** API.
- **Priority:** Must.
- **Preconditions:** A validation request is processed.
- **Requirement:** The response shall include only the PNR, validity, booking/payment status, journey summary, passenger names with seat and coach, and `checkedAt`. It shall not include payment details, contact data, identity numbers, or the ticket PDF. An unknown PNR shall return `404 INVALID_TICKET`.
- **Expected result:** The Operator sees enough to inspect the ticket and nothing financially sensitive.
- **Acceptance criteria:** AC1 no payment or identity field is present; AC2 an unknown PNR returns `404`; AC3 a passenger cannot call the route; AC4 the response is small and stable.
- **Source:** R8 §14.1–14.2; R6 §4.3.

#### FR-OPR-003 — Audit validation attempts and keep Operator read-only

- **Actor:** API.
- **Priority:** Must.
- **Preconditions:** A validation attempt occurs.
- **Requirement:** The system shall audit-log the actor, PNR, result, and timestamp. Operator shall have no route to edit catalog, bookings, payments, or refunds.
- **Expected result:** Validation is traceable and cannot change inventory.
- **Acceptance criteria:** AC1 each attempt writes an audit row; AC2 Operator write routes return `403`; AC3 no booking or payment state changes on validation; AC4 marking a ticket as used is not implemented unless approved (OQ-11).
- **Source:** R8 §14.1; R6 §4.3; R11 §Operator Workflow.

### 4.20 Platform and API behavior

#### FR-SYS-001 — Use the standard response envelopes

- **Actor:** API.
- **Priority:** Must.
- **Preconditions:** Any application route responds.
- **Requirement:** Success responses shall use `{ data, meta }`, where `meta` includes `requestId`. Errors shall use `{ error: { code, message, details, requestId, retryable } }`. Better Auth routes may keep Better Auth's `{ code, message }` shape. HTTP status usage shall follow the approved table (`200`, `201`, `202`, `204`, `400`, `401`, `403`, `404`, `409`, `413`, `415`, `422`, `429`, `500`, `502`, `503`, `504`).
- **Expected result:** The client can parse every response in one way.
- **Acceptance criteria:** AC1 every application success has `data` and `meta.requestId`; AC2 every application error has a stable `code`; AC3 `retryable` is true only for safe retries; AC4 `204` has no body.
- **Source:** R8 §4; R17.

#### FR-SYS-002 — Validate requests strictly

- **Actor:** API.
- **Priority:** Must.
- **Preconditions:** A request is parsed.
- **Requirement:** The system shall reject unknown fields, wrong enums, malformed ids, and wrong content types with `400 VALIDATION_ERROR` or `415`. JSON bodies shall be limited to 1 MB and IPN forms to 64 KB. Field names shall be `camelCase`; enum values shall be lowercase `snake_case`.
- **Expected result:** Typos and injected fields cannot silently alter behavior.
- **Acceptance criteria:** AC1 an unknown field is rejected; AC2 an oversized body returns `413`; AC3 a form sent to a JSON route returns `415`; AC4 validation details name the field path.
- **Source:** R8 §3, §4.2.

#### FR-SYS-003 — Paginate and filter consistently

- **Actor:** API.
- **Priority:** Must.
- **Preconditions:** A list endpoint responds.
- **Requirement:** List endpoints shall use 1-based `page` (default 1, max 10000) and `limit` (default 20, max 100 unless a tighter endpoint cap applies), and return `meta.page`, `limit`, `total`, `totalPages`, and `hasNext`. Sorting shall be fixed per endpoint; v1 shall not accept an arbitrary `sort` parameter.
- **Expected result:** Large lists are bounded and predictable.
- **Acceptance criteria:** AC1 metadata is correct; AC2 oversized limits are clamped or rejected; AC3 filters compose; AC4 an unsupported `sort` is rejected or ignored consistently.
- **Source:** R8 §3.2.

#### FR-SYS-004 — Apply rate limits

- **Actor:** API.
- **Priority:** Must.
- **Preconditions:** A request is received.
- **Requirement:** The system shall apply the approved limits, including sign-in 10/15 min per IP+email, sign-up 5/hour per IP, schedule search 60/min, seat map 120/min, booking 10/min, checkout 5/min, payment status 120/min, reconcile 3/min per booking, cancel 5/min, IPN 300/min per IP, and admin mutations 60/min. Exceeding a limit shall return `429 RATE_LIMITED` with `Retry-After`. Rate limits shall not replace database guards.
- **Expected result:** Abuse is throttled while the database remains the correctness authority.
- **Acceptance criteria:** AC1 each group returns `429` at its threshold; AC2 `Retry-After` is present; AC3 limits are per user or IP as documented; AC4 disabling the limiter does not allow double-booking.
- **Source:** R8 §6; R6 §9.2.

#### FR-SYS-005 — Expose a health endpoint

- **Actor:** Operator / monitor.
- **Priority:** Must.
- **Preconditions:** The API process is running.
- **Requirement:** The system shall expose `GET /health` outside `/api/v1` with `status`, `mongo`, `version`, and `uptimeSeconds`. It shall return `200` when a lightweight Mongo ping succeeds and `503` otherwise.
- **Expected result:** Deployment and monitoring can distinguish a live API from a disconnected one.
- **Acceptance criteria:** AC1 a healthy instance returns `200`; AC2 an unreachable Mongo returns `503`; AC3 the body contains the documented fields; AC4 the route requires no auth and is not proxied by Next.js.
- **Source:** R6 §9.3; R17.

#### FR-SYS-006 — Enforce money and time conventions

- **Actor:** API.
- **Priority:** Must.
- **Preconditions:** Money or time is accepted, stored, compared, or returned.
- **Requirement:** Money shall be a decimal string with two decimals in JSON, stored as `Decimal128`, and compared in integer paisa. JSON numbers shall be rejected for money fields. Timestamps shall be ISO 8601 UTC with milliseconds and `Z`. `date` parameters shall be `YYYY-MM-DD` Dhaka service dates. A local-day query shall map to `[local midnight − 6h, next midnight − 6h)`.
- **Expected result:** No float rounding or timezone drift affects fares or bookings.
- **Acceptance criteria:** AC1 a JSON number for money returns `400`; AC2 paisa comparison passes boundary tests; AC3 a Dhaka date resolves to the documented UTC range; AC4 all returned timestamps end in `Z`.
- **Source:** R8 §3; R7 §14; R6 §5.4.

#### FR-SYS-007 — Apply security headers, CORS, and redacted logging

- **Actor:** API.
- **Priority:** Must.
- **Preconditions:** A request is handled.
- **Requirement:** The system shall apply Helmet-style headers, allow only `APP_ORIGIN` via CORS, assign or echo `X-Request-Id`, and write structured logs with `requestId`, `bookingId`, `paymentId`, `tranId`, and `outcome` where applicable. It shall redact `card_no`, `cus_*`, `store_passwd`, `verify_sign`, passwords, full identity numbers, and raw IPN payloads.
- **Expected result:** Operational logs are useful without exposing secrets or PII.
- **Acceptance criteria:** AC1 security headers are present; AC2 a non-allowlisted origin is rejected; AC3 the request id appears in the response and logs; AC4 a seeded secret/PII scan of logs finds none.
- **Source:** R6 §9.2–9.3; R8 §5.4.

#### FR-SYS-008 — Preserve API versioning and payment aliases

- **Actor:** API.
- **Priority:** Must.
- **Preconditions:** A client calls the API.
- **Requirement:** Domain routes shall be mounted under `/api/v1`. Payment routes shall be available at both `/api/payments/*` and `/api/v1/payments/*` with identical payloads; the unversioned alias is the stable gateway/return contract. `/api/v1/holds` shall not exist and shall return `404`.
- **Expected result:** Gateway configuration survives version changes, and no second hold resource appears.
- **Acceptance criteria:** AC1 both payment paths return the same result; AC2 `/api/v1/holds` returns `404`; AC3 domain routes are not exposed unversioned; AC4 the Next rewrite proxies all three approved prefixes.
- **Source:** R8 §2, §8; R6 §3.3; R17.

---

## 5. Payment requirements — SSLCommerz

This section consolidates the approved payment behavior. Requirement IDs in §4.13–4.14
remain the normative statements; this section explains the end-to-end contract.

### 5.1 Approved flow

```mermaid
sequenceDiagram
  actor P as Passenger
  participant W as Next.js
  participant A as Express API
  participant DB as MongoDB
  participant G as SSLCommerz
  participant V as Order Validation API

  P->>W: Pay for held booking
  W->>A: POST /api/payments/checkout { bookingId }
  A->>DB: load booking, seats, totalFare
  A->>DB: insert payment (initiating, active, lease)
  A->>G: create session (form, server credentials)
  G-->>A: SUCCESS + GatewayPageURL
  A->>DB: store session, status initiated
  A-->>W: gatewayUrl
  W-->>P: redirect to gateway
  G->>A: POST /api/payments/ipn (form)
  A->>DB: find payment by tran_id
  A->>V: validate val_id
  V-->>A: VALID/VALIDATED + amount + currency
  A->>DB: tx: booking confirmed + seats confirmed + payment success
  A-->>G: 200 { status: ok }
  G-->>P: redirect /payment/success?bookingId=...
  P->>W: open return page
  W->>A: reconcile-payment (once)
  A-->>W: confirmed + paid
  W-->>P: confirmation + ticket
```

### 5.2 Payment requirements

| Area | Requirement | IDs |
|---|---|---|
| Initiation | Authenticated owner, `{ bookingId }` only, `Idempotency-Key` required | FR-PAY-001, FR-PAY-007 |
| Trusted amount | Amount/currency/PNR/`tran_id` from the database, never the client | FR-PAY-002, FR-PAY-006 |
| Eligibility | Held booking, live hold, scheduled trip, all intervals still held | FR-PAY-003 |
| Attempt control | One active attempt, 30-second lease, five-attempt cap, row before gateway | FR-PAY-004 |
| Gateway session | `SUCCESS` required, allowlisted `GatewayPageURL`, persisted session | FR-PAY-005 |
| Retry safety | Query the Transaction Query API after an ambiguous timeout; no blind retry | FR-PAY-008 |
| Status | `GET /api/payments/:id/status` with `nextAction`; read-only | FR-PAY-009 |
| IPN intake | Public form post, 64 KB, no session, store check, `tran_id` lookup | FR-IPN-001–003 |
| Failure states | Non-`VALID` statuses recorded; booking stays held for retry | FR-IPN-004 |
| Validation | Order Validation API mandatory; 5-second timeout; no state change on outage | FR-IPN-005 |
| Field checks | `tran_id`, amount in paisa, `BDT`, store/mode, risk level | FR-IPN-006 |
| Finalization | One transaction: booking, seats, payment, quota, events, outbox | FR-IPN-007 |
| Anomalies | Duplicate success, paid-after-expiry, and amount mismatch refund and never confirm twice | FR-IPN-008 |
| Idempotency | Unique `transactionId`, conditional writes, unique dedupe keys | FR-IPN-009 |
| Sandbox/live | `SSLCOMMERZ_IS_SANDBOX` selects the host; credentials server-only | FR-PAY-010 |

### 5.3 Payment status semantics

| `payments.status` | Booking effect | Terminal | Required behavior |
|---|---|---|---|
| `initiating` | None | No | Row committed; gateway call or lease in flight |
| `initiated` | None | No | `gatewayUrl` available |
| `success` | `confirmed` / `paid` | Yes | Exactly one per booking |
| `failed` | Stays `held` | Yes | Retry allowed while the hold is alive |
| `cancelled` | Stays `held` | Yes | Passenger cancelled at the gateway |
| `expired` | Stays `held` | Yes | Gateway session expired |
| `amount_mismatch` | Unchanged | Yes | Refund if captured; admin alert |
| `duplicate_success` | Unchanged | Yes | Another attempt confirmed; refund |
| `paid_after_expiry` | Stays `expired`/`cancelled` | Yes | Refund; never revive |
| `review` | Unchanged | No | Manual resolution required |

### 5.4 Payment security requirements

| ID | Requirement |
|---|---|
| PR-01 | Never trust a frontend payment status or a success redirect. |
| PR-02 | Never confirm a booking from a success redirect alone. |
| PR-03 | Never expose SSLCommerz credentials to the client bundle, logs, or errors. |
| PR-04 | Validate every transaction with the Order Validation API before confirmation. |
| PR-05 | Compare amounts in integer paisa and currency as `BDT`. |
| PR-06 | Prevent duplicate processing with a unique `tran_id`, conditional updates, and dedupe keys. |
| PR-07 | Allowlist the gateway redirect host; never accept an arbitrary URL from the gateway response. |
| PR-08 | Treat high-risk (`risk_level = 1`) payments as manual review, not success. |
| PR-09 | Refund duplicate or post-expiry captures; never confirm twice. |
| PR-10 | Keep `payments.status`, `bookings.paymentStatus`, and `refundStatus` separate but consistent. |

---

## 6. External interface requirements

### 6.1 User interface

| Route | Page | Primary actor | Required states |
|---|---|---|---|
| `/` | Home and search | Guest/passenger | Default, validation error |
| `/dashboard` | Passenger dashboard | Passenger | Loading, empty journeys, session missing |
| `/search` | Results and filters | Guest/passenger | Loading, empty, error, partial |
| `/trains/[scheduleId]` | Journey detail | Guest/passenger | Loading, not found, cancelled |
| `/trains/[scheduleId]/seats` | Seat selection | Passenger | Loading, sold out, seat race, hold expiry |
| `/checkout` | Passenger details and fare | Passenger | Validation, expired hold, fare change |
| `/checkout/payment` | Gateway handoff | Passenger | Pending, expired hold, error |
| `/payment/success` | Return reconciliation | Passenger | Checking, confirmed, session missing |
| `/payment/fail` | Return reconciliation | Passenger | Failed, retry, expired |
| `/payment/cancel` | Return reconciliation | Passenger | Cancelled, retry, expired |
| `/bookings/[id]/confirmation` | Confirmation and e-ticket | Passenger | Confirmed, ticket not ready |
| `/bookings` | My bookings | Passenger | Loading, empty, error, filtered empty |
| `/bookings/[id]` | Booking detail | Passenger | Actions by state, cancel dialog |
| `/login`, `/register` | Authentication | Guest | Validation, credential error, loading |
| `/profile` | Profile | Passenger | Loading, saved, error |
| `/admin` | Dashboard | Admin | Loading, empty, error |
| `/admin/**` | Catalog and operations | Admin | Loading, empty, error, filtered empty, version conflict |
| `/operator/validate` | Ticket validation | Operator | Idle, valid, invalid, not found, network error |

UI requirements:

| ID | Requirement | Source |
|---|---|---|
| UI-01 | The layout shall be responsive at 360 px, 768 px, 1024 px, and 1280 px, with no horizontal scroll. | R9 §4 |
| UI-02 | Mobile checkout shall use a sticky bottom action that does not cover fields or the footer. | R9 §4 |
| UI-03 | Every data screen shall provide loading, empty, error, and success states. | R9 §6 |
| UI-04 | Seat states shall use color plus icon plus text, never color alone. | R9 §8 |
| UI-05 | The seat map shall be keyboard navigable with ARIA labels per seat. | R9 §8 |
| UI-06 | The hold countdown shall be announced and shall warn at two minutes and at expiry. | R9 §8 |
| UI-07 | Payment return pages shall render from server state, not URL parameters. | R6 §6.6 |
| UI-08 | Admin tables shall provide search, filters, pagination, and row actions. | R9 §7 |
| UI-09 | Charts shall have a table equivalent for accessibility. | R9 §8 |
| UI-10 | Print styles shall keep the e-ticket legible on A4. | R9 §6 |

### 6.2 Software interfaces

| Interface | Provider / consumer | Contract |
|---|---|---|
| Next.js → Express | `client` → `server` | Same-origin `/api/*`; rewrites for `/api/auth/*`, `/api/v1/*`, `/api/payments/*`; Bearer JWT on application calls |
| Express → MongoDB | `server` → MongoDB | Native driver, `withTransaction`, idempotent indexes, `Decimal128` money |
| Express → Better Auth | `server` internal | `mongodbAdapter`, `/api/auth/*` mounted before `express.json()` |
| Express → SSLCommerz Checkout | `server` → gateway | Form-encoded `POST /gwprocess/v4/api.php`; server credentials |
| SSLCommerz → Express IPN | gateway → `server` | Form-encoded `POST /api/payments/ipn`, 64 KB, public |
| Express → Order Validation API | `server` → gateway | `GET validationserverAPI.php` with `val_id`, 5-second timeout, no redirects |
| Express → outbox worker | internal | Durable jobs for ticket, email, refund, alert |
| Scheduler → Express | external/Vercel Cron | Internal expiry route protected by `CRON_SECRET` |

### 6.3 Communication interfaces

| Topic | Requirement |
|---|---|
| Transport | HTTPS in all deployed environments. |
| API style | REST over JSON; UTF-8; `camelCase` fields; lowercase `snake_case` enum values. |
| IPN | `application/x-www-form-urlencoded` only; no JSON; no cookies. |
| Auth | Bearer JWT (EdDSA, 15 min) plus Better Auth session cookie for auth routes. |
| Money | Decimal strings, exactly two decimals. |
| Time | ISO 8601 UTC with milliseconds; Dhaka service dates for queries. |
| Errors | Standard envelope with stable `code`, `requestId`, `retryable`. |
| Redirects | Next.js rewrites `/api/auth/*`, `/api/v1/*`, and `/api/payments/*` to `API_ORIGIN`. |

### 6.4 Endpoint surface

The normative endpoint list is `docs/api-specification.md` §8. The system shall expose at
minimum the following groups: Better Auth (`/api/auth/*`), profile and public catalog
(`/api/v1/me`, `/api/v1/stations`, `/api/v1/schedules`, seat map), bookings
(`/api/v1/bookings/*`), payments (`/api/payments/*` and `/api/v1/payments/*`), tickets and
operator validation (`/api/v1/bookings/:id/ticket`, `/api/v1/tickets/validate/:pnr`), admin
(`/api/v1/admin/*`), and health (`/health`). No endpoint outside this surface shall be
assumed to exist.

---

## 7. Non-functional requirements

Measurable values are quoted only where an approved document provides them. Where a
quality attribute has no approved target, the requirement records the open question
instead of inventing a number.

### 7.1 Performance

| ID | Requirement | Measure / verification | Priority | Source |
|---|---|---|---|---|
| NFR-PERF-001 | Schedule search shall feel responsive. | Perceived response under 3 seconds in the approved smoke test; not a guarantee under arbitrary load. | Must | R2 NFR1; R16 §11.2 |
| NFR-PERF-002 | Seat availability shall be computed for the requested segment at request time. | p95 target is not approved; correctness is verified by the interval invariant. | Must | R8 §10.4 |
| NFR-PERF-003 | Order Validation calls shall be bounded. | 5-second timeout; no redirect following. | Must | R8 §13.3 |
| NFR-PERF-004 | Payment reconciliation shall be rate-limited and pollable. | 3 calls/minute/booking; status polling every 2 s for up to ~30 s. | Must | R8 §6, §13.4 |
| NFR-PERF-005 | No general API latency SLO is approved. | Open question OQ-05; no invented target. | Should | — |

### 7.2 Scalability

| ID | Requirement | Measure / verification | Priority | Source |
|---|---|---|---|---|
| NFR-SCALE-001 | Mongo connection pools shall stay small per function instance. | `maxPoolSize` 5–10; configurable via `MONGODB_MAX_POOL_SIZE`. | Must | R6 §5.1 |
| NFR-SCALE-002 | The API shall be stateless across invocations. | No authoritative in-memory state; warm instances may reuse the client. | Must | R6 §2 |
| NFR-SCALE-003 | List endpoints shall be bounded. | `limit` max 100 (some endpoints 50); `page` max 10000. | Must | R8 §3.2 |
| NFR-SCALE-004 | No throughput or concurrent-user target is approved. | Open question OQ-06. | Should | — |

### 7.3 Availability

| ID | Requirement | Measure / verification | Priority | Source |
|---|---|---|---|---|
| NFR-AVAIL-001 | Health shall reflect Mongo reachability. | `200` on ping success, `503` otherwise. | Must | R6 §9.3; R17 |
| NFR-AVAIL-002 | Hold expiry shall not depend on the scheduler. | Disable the sweeper; expired holds still read as available and cannot confirm. | Must | R6 §2 |
| NFR-AVAIL-003 | A validation outage shall fail closed. | `503 VALIDATION_UNAVAILABLE`; no payment or booking state change. | Must | R8 §13.3 |
| NFR-AVAIL-004 | No uptime SLO or RTO/RPO is approved. | Open question OQ-12. | Should | — |

### 7.4 Reliability

| ID | Requirement | Measure / verification | Priority | Source |
|---|---|---|---|---|
| NFR-REL-001 | Multi-document writes shall use transactions with bounded retries. | Retry `TransientTransactionError` and `UnknownTransactionCommitResult`; max 3 attempts. | Must | R6 §5.2 |
| NFR-REL-002 | Side effects shall be durable and retryable. | Ticket, email, refund, and alert jobs go through the outbox. | Must | R6 §9.3 |
| NFR-REL-003 | State-changing endpoints shall be idempotent where documented. | Booking, checkout, cancel, IPN, reconcile, refund. | Must | R8 §7 |
| NFR-REL-004 | Event and audit logs shall be append-only. | No update/delete path for `booking_events`, `payment_events`, or `audit_logs`. | Must | R6 §9.3 |
| NFR-REL-005 | Multi-seat acquisition shall leave no partial hold. | Abort on any seat conflict; verify with concurrency tests. | Must | R5 §3, §5 |
| NFR-REL-006 | IPN processing shall tolerate retries. | Validation outage returns `503`; duplicate success returns `200` with no side effect. | Must | R8 §13.3 |

### 7.5 Security

| ID | Requirement | Measure / verification | Priority | Source |
|---|---|---|---|---|
| NFR-SEC-001 | Gateway credentials shall exist only in server env. | Client bundle and logs contain no `SSLCOMMERZ_*` secret. | Must | R6 §9.1 |
| NFR-SEC-002 | JWTs shall live in memory only. | No `localStorage`, URL, or log contains a token; clear on `401`. | Must | R6 §4.3 |
| NFR-SEC-003 | Roles shall be server-owned and re-read for admin mutations. | Registration cannot set role; demotion yields `403 ROLE_CHANGED`. | Must | R6 §4.2–4.3 |
| NFR-SEC-004 | CORS shall allow only the app origin. | Non-allowlisted origin rejected. | Must | R6 §9.2 |
| NFR-SEC-005 | Approved rate limits shall be enforced. | Each route group returns `429` at its threshold. | Must | R8 §6 |
| NFR-SEC-006 | All input shall be schema-validated. | Unknown fields and invalid enums rejected. | Must | R6 §9.2 |
| NFR-SEC-007 | Logs shall be redacted. | No card data, `store_passwd`, `verify_sign`, password, or full identity number. | Must | R6 §9.2 |
| NFR-SEC-008 | Secret and hash comparisons shall be constant-time. | Code review and targeted tests. | Must | R6 §9.2 |
| NFR-SEC-009 | Transport shall be HTTPS in deployment. | Vercel terminates TLS; no plaintext callback URL. | Must | R6 §8 |
| NFR-SEC-010 | Session cookies shall use the approved attributes. | HTTP-only, `Secure`, `SameSite=None` production / `Lax` localhost, 7 days rolling. | Must | R6 §4.2 |
| NFR-SEC-011 | No secret shall be committed. | `.env` ignored; examples contain placeholders only. | Must | R17 |
| NFR-SEC-012 | Admin mutations shall be audited. | Every accepted mutation has an `audit_logs` row. | Must | R4 BR39 |
| NFR-SEC-013 | Passenger identity shall be masked. | API returns `idNumberMasked` only; logs contain no raw value. | Must | R8 §12.1 |

### 7.6 Data integrity

| ID | Requirement | Measure / verification | Priority | Source |
|---|---|---|---|---|
| NFR-DATA-001 | Money shall be exact. | `Decimal128` storage; integer-paisa comparison; no float equality. | Must | R7 §14.1 |
| NFR-DATA-002 | PNR and `transactionId` shall be unique. | Unique indexes; collision retry for PNR. | Must | R7 §9.3 |
| NFR-DATA-003 | A booking shall have at most one successful payment and one active attempt. | Partial unique indexes; invariant tests. | Must | R7 §9.3 |
| NFR-DATA-004 | Seat intervals shall obey the state invariants. | Confirmed interval has `heldUntil = null` and a `paymentId`; no overlapping active intervals. | Must | R7 §7, §9.3 |
| NFR-DATA-005 | Time shall be consistent. | UTC storage; Dhaka service-date mapping; hold timestamps from one `now`. | Must | R7 §14.2 |
| NFR-DATA-006 | Retention shall follow the approved schedule. | Sessions/verifications TTL; financial records retained; audit ≥ 2 years; outbox done rows 30 days. | Must | R7 §14.3 |
| NFR-DATA-007 | Index creation shall be idempotent. | Running the index job twice leaves the same set. | Must | R6 §5.3; R13 EP-02 |

### 7.7 Concurrency

| ID | Requirement | Measure / verification | Priority | Source |
|---|---|---|---|---|
| NFR-CONC-001 | Seat acquisition shall be atomic per seat. | `findOneAndUpdate` with an overlap filter on one `seat_inventory` document. | Must | R6 §6.3 |
| NFR-CONC-002 | Multi-seat locks shall be ordered. | Sort seat ids before locking to reduce deadlocks. | Must | R6 §5.2 |
| NFR-CONC-003 | PNR generation shall retry collisions. | Max 5 attempts; `503` after exhaustion. | Must | R8 §12.2 |
| NFR-CONC-004 | Concurrent IPNs shall serialize. | At most one confirmation commits; the loser returns `200`. | Must | R7 §13 |

### 7.8 Usability

| ID | Requirement | Measure / verification | Priority | Source |
|---|---|---|---|---|
| NFR-USA-001 | The UI shall be responsive-first. | Usable at 360, 768, 1024, and 1280 px. | Must | R9 §4 |
| NFR-USA-002 | Every data screen shall handle four states. | Loading, empty, error, success; no layout shift. | Must | R9 §6 |
| NFR-USA-003 | The hold countdown shall be server-derived. | Client clock changes cannot extend a hold. | Must | R8 §12.1 |
| NFR-USA-004 | Copy shall be plain and action-oriented. | Buttons name the action; errors state cause and next step. | Should | R9 §8 |

### 7.9 Accessibility

| ID | Requirement | Measure / verification | Priority | Source |
|---|---|---|---|---|
| NFR-A11Y-001 | The UI shall target WCAG 2.1 AA. | Contrast, labels, focus, and semantics audit. | Must | R2 NFR6; R9 §8 |
| NFR-A11Y-002 | The seat map shall be keyboard operable. | Arrow keys, Space, Enter; focus visible; ARIA labels. | Must | R9 §8 |
| NFR-A11Y-003 | Color shall not be the only signal. | Seat states and status badges include icon/text. | Must | R9 §8 |
| NFR-A11Y-004 | Reduced motion shall be respected. | `prefers-reduced-motion` disables non-essential motion. | Must | R9 §4 |
| NFR-A11Y-005 | Structure shall be semantic. | Skip link, one `h1`, ordered headings, landmarks. | Must | R9 §8 |
| NFR-A11Y-006 | Time limits shall be announced. | Hold warning at two minutes and at expiry via live region. | Must | R9 §8 |

### 7.10 Maintainability

| ID | Requirement | Measure / verification | Priority | Source |
|---|---|---|---|---|
| NFR-MAINT-001 | The projects shall pass their checks. | `client` lint/build; `server` lint/check. | Must | R17 |
| NFR-MAINT-002 | Server code shall follow the module layering. | `server/modules/README.md`; no cross-layer shortcuts. | Must | R6 §3.3; R17 |
| NFR-MAINT-003 | Client API access shall be centralized. | Components call services; services use `api-client.ts`. | Must | R17 |
| NFR-MAINT-004 | Requirements shall stay traceable. | This SRS §12 and `task_breakdown.md` §11 stay aligned. | Must | R16 §11 |
| NFR-MAINT-005 | Domain test coverage shall be at least 80%. | CI-enforced coverage; E2E happy path. | Must | R2 NFR3; R16 §11.2 |

### 7.11 Compatibility

| ID | Requirement | Measure / verification | Priority | Source |
|---|---|---|---|---|
| NFR-COMP-001 | Node.js shall be >= 20.19. | `engines` and CI runtime. | Must | R17 |
| NFR-COMP-002 | MongoDB shall support transactions. | Atlas or a single-node replica set; standalone is unsupported. | Must | R6 §5.1 |
| NFR-COMP-003 | Browser support shall be defined. | No approved browser matrix; open question OQ-13. | Should | — |
| NFR-COMP-004 | The API shall fit Vercel Function limits. | Body 4.5 MB platform limit; bundle < 250 MB; no durable local disk. | Must | R6 §1, §8 |

### 7.12 Deployment

| ID | Requirement | Measure / verification | Priority | Source |
|---|---|---|---|---|
| NFR-DEPLOY-001 | Client and server shall deploy as separate Vercel projects. | `client/` → app origin; `server/` → API origin, one Function. | Must | R6 §8.3 |
| NFR-DEPLOY-002 | Environments shall be separated. | Sandbox/preview uses sandbox credentials; production uses a stable app origin. | Must | R6 §8.3 |
| NFR-DEPLOY-003 | Sandbox and live shall be explicit. | `SSLCOMMERZ_IS_SANDBOX` only; no arbitrary host. | Must | R6 §8.3, §9.1 |
| NFR-DEPLOY-004 | Scheduling shall respect platform limits. | No 30-second Vercel cron assumption; lazy expiry is authoritative. | Must | R6 §1 |
| NFR-DEPLOY-005 | Rollback and backup procedures shall be documented. | Not specified in the approved docs; open question OQ-14. | Should | — |
| NFR-DEPLOY-006 | The deployment method shall match the approved architecture. | Vercel/npm baseline; Docker Compose is unresolved (C-02). | Must | R6 §8; R2 NFR4 |

---

## 8. Data requirements

Implementation detail lives in `docs/database-design.md`. This section states the
entities, relationships, constraints, and retention that requirements depend on.

### 8.1 Main entities

| Collection | Purpose | Key fields | Growth |
|---|---|---|---|
| `users` | Identity profile and role | `_id`, `name`, `email`, `role`, `emailVerified` | Low |
| `sessions` | Better Auth sessions | `token`, `userId`, `expiresAt`, `ipAddress`, `userAgent` | TTL |
| `accounts` | Credential/OAuth records | `userId`, `providerId`, `password` hash | Low |
| `verifications` | Email/OTP tokens | `identifier`, `value`, `expiresAt` | TTL |
| `jwks` | JWT signing keys | `kid`, public key material | Very low |
| `stations` | Station catalog | `code`, `name`, `city`, `active` | Low |
| `routes` | Ordered stops and pairs | `stops[]`, `pairs[]`, `active` | Low |
| `trains` | Train catalog | `number`, `name`, `operator`, `active` | Low |
| `coaches` | Coach layout per train | `trainId`, `code`, `class`, `seatCount`, `layout` | Low |
| `seats` | Physical seat stock | `trainId`, `coachId`, `seatNumber`, `class`, `position` | Low |
| `schedules` | Dated departures and fares | `trainId`, `routeId`, `date`, `departureTime`, `fareByClass`, `status` | Medium |
| `bookings` | Booking and embedded passengers | `pnr`, `userId`, `scheduleId`, `segments[]`, `status`, `paymentStatus`, `totalFare`, `holdExpiresAt` | High |
| `booking_quotas` | Per-user/per-schedule counters | `userId`, `scheduleId`, `heldCount`, `confirmedCount` | Medium |
| `booking_events` | Append-only booking audit | `bookingId`, `type`, `fromStatus`, `toStatus`, `actor`, `createdAt` | High |
| `seat_inventory` | Intervals per schedule+seat | `scheduleId`, `seatId`, `intervals[]`, `version` | High |
| `payments` | One row per gateway attempt | `bookingId`, `transactionId`, `amount`, `status`, `active`, `refundStatus` | High |
| `refunds` | Refund attempts | `paymentId`, `refundTranId`, `amount`, `status` | Medium |
| `payment_events` | Append-only payment/IPN audit | `paymentId`, `dedupeKey`, `type`, `payload` | High |
| `outbox` | Durable side effects | `dedupeKey`, `type`, `payload`, `status`, `attempts` | High |
| `audit_logs` | Admin mutation audit | `actor`, `action`, `entityType`, `entityId`, `before`, `after`, `reason` | Medium |

### 8.2 Relationships

```mermaid
erDiagram
  USERS ||--o{ BOOKINGS : places
  USERS ||--o{ SESSIONS : has
  USERS ||--o{ ACCOUNTS : has
  USERS ||--o{ BOOKING_QUOTAS : has
  USERS ||--o{ AUDIT_LOGS : acts_in
  TRAINS ||--o{ COACHES : owns
  COACHES ||--o{ SEATS : contains
  TRAINS ||--o{ SCHEDULES : runs
  ROUTES ||--o{ SCHEDULES : templates
  STATIONS }o--o{ ROUTES : "stops (embedded)"
  SCHEDULES ||--o{ BOOKINGS : sold_on
  SCHEDULES ||--o{ SEAT_INVENTORY : tracks
  SEATS ||--o{ SEAT_INVENTORY : stock
  BOOKINGS ||--o{ PASSENGERS : embeds
  BOOKINGS ||--o{ PAYMENTS : billed_by
  BOOKINGS ||--o{ BOOKING_EVENTS : emits
  PAYMENTS ||--o| REFUNDS : refunded_by
```

`PASSENGERS` is embedded in `bookings`; `routes.stops` and `seat_inventory.intervals` are
embedded arrays. They are not standalone collections in v1.

### 8.3 Required fields and validation

| Entity | Required validation |
|---|---|
| User | Name 1–120; email RFC 5322, unique, lowercased; password 8–128; role in `passenger/admin/operator` and server-owned |
| Station | Code 3–5 uppercase A–Z, unique; name/city 1–120; active boolean |
| Train | Number/name/operator required; active boolean |
| Coach | Code unique per train; class enum; seatCount 1–120; `rows * columns >= seatCount` |
| Seat | Seat number and position unique per coach; class matches coach; physical stock only |
| Route | At least 2 unique stops; sequence strictly ascending from 0; non-decreasing distance/time; first departure 0; last arrival = departure |
| Schedule | Train/route active; date today or later in Dhaka; departure future; ARRIVAL after departure; all four fares positive decimal strings; no train overlap |
| Booking | PNR 8 Crockford chars unique; userId/scheduleId/segment required; status enum; passenger count 1–6 and equal to seats; total equal to computed fare |
| Passenger | Name 1–120; age 0–120; gender enum; idType enum; idNumber 4–30 alphanumerics; masked in output |
| Contact | Name required; email valid; phone `^\+?[0-9]{10,15}$` |
| Seat inventory | One document per `(scheduleId, seatId)`; interval status `held/confirmed`; confirmed has `heldUntil = null` and `paymentId` |
| Payment | Booking/PNR/transactionId required; transactionId unique; amount equals booking total; status enum; one active and at most one success per booking |
| Refund | Unique paymentId; amount ≥ 0 and ≤ captured; status enum; deterministic `refundTranId` |
| Audit | Actor, action, entity, request id, timestamp, redacted before/after; reason required for overrides |

### 8.4 Integrity constraints and invariants

| ID | Constraint | Source |
|---|---|---|
| DI-01 | `bookings.status = confirmed` implies exactly one successful payment for that booking. | R7 §9.3 |
| DI-02 | `payments.status = success` implies the booking is confirmed or later cancelled with a refund obligation. | R7 §9.3 |
| DI-03 | At most one payment per booking has `status = success`. | R7 §9.3 |
| DI-04 | At most one payment per booking has `active = true`. | R7 §9.3 |
| DI-05 | A confirmed seat interval has `heldUntil = null` and a non-null `paymentId`. | R7 §9.3 |
| DI-06 | A booking is never confirmed unless every seat interval for it was confirmed in the same transaction. | R7 §9.3 |
| DI-07 | `transactionId` is globally unique and ≤ 30 characters; `pnr` is globally unique and 8 characters. | R7 §9.3 |
| DI-08 | A user has at most one `held` booking. | R4 BR13 |
| DI-09 | A user has at most two bookings per schedule. | R4 BR14 |
| DI-10 | No two active intervals on one seat overlap. | R4 BR15–BR18 |
| DI-11 | Fares and totals are server-computed and immutable once snapshotted into a booking. | R4 BR8; R8 §15.5 |

### 8.5 Required indexes

| Index | Type | Purpose |
|---|---|---|
| `users.email` | Unique | Identity |
| `sessions.token` | Unique + TTL on `expiresAt` | Session lookup |
| `bookings.pnr` | Unique | PNR identity |
| `bookings.(userId, idempotencyKey)` | Unique | Booking replay |
| `bookings.userId` where `status: "held"` | Partial unique | One active hold |
| `payments.transactionId` | Unique | IPN lookup and replay |
| `payments.(userId, idempotencyKey)` | Unique | Checkout replay |
| `payments.bookingId` where `active: true` | Partial unique | One active attempt |
| `payments.bookingId` where `status: "success"` | Partial unique | One success per booking |
| `seat_inventory.(scheduleId, seatId)` | Unique | One inventory document per seat |
| `booking_quotas.(userId, scheduleId)` | Unique | Quota counter |
| `refunds.paymentId` | Unique | Idempotent refund |
| `payment_events.dedupeKey` | Unique | Duplicate IPN suppression |
| `outbox.dedupeKey` | Unique | Duplicate side-effect suppression |
| `audit_logs.(actor, createdAt)` | Compound | Audit queries |

Index creation shall be idempotent and runnable more than once without changing the set.

### 8.6 Data retention

| Data | Retention |
|---|---|
| `sessions`, `verifications` | TTL via `expiresAt` |
| `bookings`, `payments`, `refunds`, `booking_events`, `payment_events` | No TTL; financial/audit record |
| `audit_logs` | At least 2 years |
| `outbox` | Delete `done` rows after 30 days |
| `seat_inventory` | Delete documents whose schedule completed more than 90 days ago and has no active intervals |
| Raw gateway metadata | Redacted only; no PAN, no store password |

### 8.7 Payment and booking consistency

- Payment status and booking status are separate; a payment may succeed while the booking
  cannot confirm, in which case a refund is mandatory.
- Confirmation touches the booking, quota, every seat interval, the payment, events, and
  the outbox in one transaction.
- Cancellation closes non-terminal payments so a late IPN becomes `paid_after_expiry`.
- No read path mutates payment state. Only the IPN and `reconcile-payment` may finalize.

---

## 9. Business rules and constraints

The table maps every approved business rule to where it is enforced. Rules are quoted in
substance, not duplicated verbatim.

| Rule | Summary | Enforced by |
|---|---|---|
| BR1 | Schedule origin ≠ destination | FR-SCHED-006, FR-ROUTE-001 |
| BR2 | Travel date ≥ current date | FR-SCHED-001, FR-SEARCH-002 |
| BR3 | Status `scheduled/cancelled/completed`; only `scheduled` bookable | FR-SCHED-005 |
| BR4 | No overlapping schedules for the same train | FR-SCHED-001, FR-SCHED-002 |
| BR5 | Route stops ordered by ascending sequence | FR-ROUTE-001 |
| BR6 | Classes `general/sleeper/ac/business` | FR-COACH-001 |
| BR7 | Fare per schedule per class | FR-SCHED-001, FR-BOOK-003 |
| BR8 | Total = seat fares + tax − discounts, server-side | FR-BOOK-003 |
| BR9 | Tax rate configurable, default 0% | FR-BOOK-003 |
| BR10 | Discount once per booking, never above subtotal | FR-BOOK-003 |
| BR11 | 1–6 passengers per booking | FR-PAX-001, FR-BOOK-006 |
| BR12 | All seats same class in v1 | FR-BOOK-006 |
| BR13 | At most one active hold per user | FR-HOLD-002 |
| BR14 | At most two bookings per user per schedule | FR-BOOK-004 |
| BR15 | Available iff no active overlapping reservation | FR-AVAIL-001 |
| BR16 | Segment `[fromStopIndex, toStopIndex)`, from < to | FR-AVAIL-001, FR-BOOK-001 |
| BR17 | Overlapping reservations on same seat+trip forbidden | FR-HOLD-001, NFR-CONC-001 |
| BR18 | Non-overlapping reservations allowed | FR-AVAIL-001, AC-06 |
| BR19 | Unpaid hold expires after 10 minutes | FR-HOLD-003, FR-HOLD-005 |
| BR20 | Expiry sets booking expired and seats available | FR-HOLD-005 |
| BR21 | Sweeper every 30 seconds | Partially superseded: lazy expiry is authoritative; Vercel cron cannot run every 30 s (C-05) |
| BR22 | Payment amount equals booking total, server-verified | FR-PAY-002, FR-IPN-006 |
| BR23 | IPN success confirms booking and seats | FR-IPN-007 |
| BR24 | Failure/cancel keeps booking held until TTL | FR-IPN-004 |
| BR25 | Duplicate IPN idempotent | FR-IPN-003, FR-IPN-009 |
| BR26 | Amount mismatch fails payment and alerts admin | FR-IPN-008 |
| BR27 | Cancel > 24 h before departure: full refund | FR-CANCEL-002 |
| BR28 | Cancel within 24 h: 50% refund | FR-CANCEL-002 |
| BR29 | No cancellation after departure | FR-CANCEL-002 |
| BR30 | Cancel sets cancelled, releases seats, initiates refund | FR-CANCEL-001, FR-CANCEL-004 |
| BR31 | Admin may cancel any booking, refund per policy or override with reason | FR-CANCEL-003 |
| BR32 | E-ticket only after confirmation | FR-TICKET-001 |
| BR33 | Ticket contains PNR, QR, passenger and journey details | FR-TICKET-002 |
| BR34 | Validation returns booking status; unknown PNR → 404 | FR-OPR-001, FR-OPR-002 |
| BR35 | Admin CRUD on catalog | FR-STATION/FR-TRAIN/FR-COACH/FR-ROUTE/FR-SCHED |
| BR36 | Finance role views payments/reports, cannot edit catalog | **Conflict C-01**: role not in approved three-role model |
| BR37 | Operator validates tickets only | FR-AUTH-008, FR-OPR-003 |
| BR38 | Super admin manages users/roles/config/audit | **Conflict C-01**: role not in approved three-role model; admin covers users/audit in the API |
| BR39 | All admin mutations audit-logged | FR-ADMIN-002 |

### 9.1 Non-negotiable constraints

- No real railway API integration; inventory is simulated.
- Sandbox payments are the v1 acceptance mode.
- No Mongoose or Prisma.
- No client-side price, availability, role, or payment authority.
- No synchronous gateway refund inside the cancellation request.
- No 30-second cron assumption on Vercel.
- No hardcoded gateway credentials or fallback store.
- No full identity number in any response, log, or audit payload.

### 9.2 Rules defined outside BR1–BR39

`docs/business-rules.md` does not restate every hard constraint. The following rules are
normative in the cited documents and are treated as requirements.

| Rule | Statement | Source | Enforced by |
|---|---|---|---|
| PNR-01 | PNR is exactly 8 Crockford base32 characters from `0123456789ABCDEFGHJKMNPQRSTVWXYZ`; uppercase only; no `-`. | R7 §6.3 | FR-BOOK-002 |
| PNR-02 | Collisions retry up to 5 times, then `503 PNR_GENERATION_FAILED`. | R7 §6.3 | FR-BOOK-002 |
| TXN-01 | `transactionId` = PNR for attempt 1, `PNR-R<n>` for later attempts, unique, ≤ 30 characters. | R8 §13.1 | FR-PAY-006 |
| INV-01 | One `seat_inventory` document per `(scheduleId, seatId)`; documents are created only by schedule seeding or repair. | R7 §7 | FR-SCHED-001, FR-SCHED-003 |
| INV-02 | A confirmed interval has `heldUntil = null` and a `paymentId`; a held interval has a future `heldUntil`. | R7 §7 | FR-IPN-007, NFR-DATA-004 |
| PAY-01 | The Order Validation API is mandatory; the IPN body and `verify_sign` are hints only. | R6 §9.1 | FR-IPN-005, PR-04 |
| PAY-02 | Redirect pages never mutate payment or booking state; only the IPN and `reconcile-payment` may. | R6 §6.6, §9.1 | FR-PAY-009, UI-07 |
| AUTH-01 | API mutations require a Bearer JWT; a session cookie alone cannot mutate. | R6 §9.2, R17 | AR-09, FR-AUTH-010 |
| AUTH-02 | Admin mutations re-read `users.role` and are audited. | R6 §4.3 | FR-AUTH-009, FR-ADMIN-002 |
| DATA-01 | Money is compared only in integer paisa; `parseFloat` equality is forbidden. | R7 §14.1 | FR-SYS-006, NFR-DATA-001 |

---

## 10. System states and workflows

### 10.1 Authentication and session lifecycle

```mermaid
stateDiagram-v2
  [*] --> anonymous
  anonymous --> authenticated: sign-up or sign-in
  authenticated --> token_active: GET /api/auth/token
  token_active --> token_active: API calls with Bearer JWT
  token_active --> authenticated: JWT expires, session cookie remains
  authenticated --> token_active: re-fetch token
  authenticated --> anonymous: sign-out or session expiry
  token_active --> anonymous: 401 and client clears token
```

Rules: the JWT is short-lived and in memory; the session cookie is the refresh mechanism;
a `401` clears the token and redirects to sign-in; no custom refresh endpoint exists.

### 10.2 Seat reservation lifecycle

```mermaid
stateDiagram-v2
  [*] --> available
  available --> held: booking transaction acquires interval
  held --> confirmed: verified payment before holdExpiresAt
  held --> available: expiry, hold release, or cancellation
  confirmed --> available: cancellation releases interval
  held --> held: overlapping segment on same seat is still allowed in another interval
```

Rules: one interval per booking per seat; no active overlap; expired holds are ignored on
read; confirmation requires every interval to move together.

### 10.3 Booking lifecycle

```mermaid
stateDiagram-v2
  [*] --> held: POST /bookings, seats locked
  held --> confirmed: verified payment before holdExpiresAt
  held --> expired: holdExpiresAt elapsed
  held --> cancelled: user/admin releases hold
  confirmed --> cancelled: cancellation with refund policy
  expired --> [*]
  cancelled --> [*]
```

`paymentStatus` moves independently: `pending → paid → refund_pending → refunded` or
`partially_refunded`; a failed attempt leaves it `pending`.

### 10.4 Payment lifecycle

```mermaid
stateDiagram-v2
  [*] --> initiating: checkout row committed
  initiating --> initiated: gateway session created
  initiating --> failed: gateway error or lease lost
  initiated --> success: validation passed and booking confirmed
  initiated --> failed: validation rejected or gateway FAILED
  initiated --> cancelled: customer cancelled
  initiated --> expired: gateway session expired
  failed --> success: late VALID IPN while hold alive
  cancelled --> success: late VALID IPN while hold alive
  expired --> success: late VALID IPN while hold alive
  initiated --> amount_mismatch: amount or currency differs
  initiated --> duplicate_success: booking already confirmed elsewhere
  initiated --> paid_after_expiry: booking expired or cancelled
  initiated --> review: risk level 1 or finalization exhausted
```

Only `success` confirms a booking. `failed`, `cancelled`, and `expired` may still become
`success` from a late valid IPN while the hold is alive. `review` requires manual action.

### 10.5 Refund lifecycle

```mermaid
stateDiagram-v2
  [*] --> none
  none --> pending: cancellation, duplicate, paid-after-expiry, mismatch
  pending --> processing: refund call starts
  processing --> refunded: gateway confirms
  processing --> failed: gateway or network error
  failed --> processing: bounded outbox retry
```

### 10.6 Ticket lifecycle

```mermaid
stateDiagram-v2
  [*] --> unavailable: booking held, cancelled, or expired
  unavailable --> queued: booking confirmed
  queued --> generated: outbox render succeeds
  queued --> queued: render fails and retries
  generated --> downloaded: owner/admin requests PDF
```

A ticket is never generated for a non-confirmed booking. A render failure does not
unconfirm the booking.

### 10.7 Payment and booking separation

| Situation | Booking | Payment | Required outcome |
|---|---|---|---|
| Valid payment before expiry | `confirmed` | `success` | Confirm once; queue ticket |
| Valid payment after expiry | `expired` | `paid_after_expiry` | Refund; never revive |
| Second valid payment | `confirmed` | `duplicate_success` | Refund the duplicate |
| Amount mismatch | Unchanged | `amount_mismatch` | Refund if captured; alert |
| Risk level 1 | Unchanged | `review` | Manual resolution |
| Validation outage | Unchanged | `initiated` + `ipnState: error` | `503`; gateway retries |

---

## 11. Acceptance criteria

System-level acceptance criteria consolidate PRD AC1–AC9 and the requirements above. They
are verified on a staging deployment unless stated.

| ID | Criterion | Traces to | Source |
|---|---|---|---|
| AC-01 | A guest can register, sign in, obtain a JWT, call a protected route, and sign out; invalid or expired tokens return `401`. | FR-AUTH-001–010 | R2 FR11, R13 EP-03 (no PRD AC covers auth) |
| AC-02 | A passenger can search by origin, destination, date, and class and see only scheduled future trips with fares and availability. | FR-SEARCH-001–004 | R2 AC1 |
| AC-03 | The seat map reflects `available`, `held`, and `booked` states for the requested segment, including lazy expiry. | FR-AVAIL-001–003 | R2 AC1, R4 BR15–BR18 |
| AC-04 | A passenger can hold 1–6 seats, enter passengers, create a booking with a unique PNR, and see a server-computed fare. | FR-HOLD-001–005, FR-PAX-001–003, FR-BOOK-001–008 | R2 AC1 |
| AC-05 | Two concurrent bookings for the same seat and segment produce exactly one success. | FR-HOLD-001, NFR-CONC-001 | R2 AC2 |
| AC-06 | Non-overlapping segment bookings on the same seat both succeed. | FR-AVAIL-001, NFR-CONC-001 | R2 AC3 |
| AC-07 | An expired hold releases its seat within the TTL plus sweeper window, and the seat is bookable even if the sweeper is disabled. | FR-HOLD-005, FR-AVAIL-002 | R2 AC4 |
| AC-08 | Checkout accepts only `bookingId`, uses the database total, creates one active attempt, and returns an allowlisted gateway URL. | FR-PAY-001–010 | R2 AC1, R6 §6.4 |
| AC-09 | A valid sandbox IPN confirms the booking, every seat, and exactly one payment; the confirmation is visible from server state. | FR-IPN-005–007 | R2 AC1, R6 §6.5 |
| AC-10 | A duplicate IPN returns `200` with no second confirmation, ticket, or refund. | FR-IPN-003, FR-IPN-009 | R2 AC2, R4 BR25 |
| AC-11 | A valid payment after expiry is refunded and never revives the booking. | FR-IPN-008 | R6 §7, §9.1 |
| AC-12 | A confirmed booking produces a PDF with a QR that resolves to the validation route; a non-confirmed booking cannot download. | FR-TICKET-001–004 | R2 AC1, R4 BR32–BR33 |
| AC-13 | Cancellation applies the 100%/50%/none policy, releases seats, and queues exactly one refund. | FR-CANCEL-001–006 | R2 AC5, R4 BR27–BR31 |
| AC-14 | An admin can create a station, route, train, coach, and published schedule that appears in search. | FR-STATION/FR-TRAIN/FR-COACH/FR-ROUTE/FR-SCHED | R2 AC6 |
| AC-15 | An operator can validate a confirmed ticket and receives status, journey, passengers, and seats; an unknown PNR returns `404`. | FR-OPR-001–003 | R2 AC7 |
| AC-16 | Demoted admins receive `403 ROLE_CHANGED`; passengers cannot reach admin or Operator routes; no mutation occurs on rejection. | FR-AUTH-008–009, FR-ADMIN-001 | R13 EP-03, EP-11 |
| AC-17 | No secret is in the client bundle; logs contain no credentials, card data, or full identity numbers. | NFR-SEC-001–013 | R6 §9.2 |
| AC-18 | The UI is usable at 360, 768, and 1280 px; the seat map is keyboard operable; WCAG AA contrast and focus pass. | NFR-USA-001–004, NFR-A11Y-001–006 | R2 NFR6, R9 §8 |
| AC-19 | `/health` returns `200` with Mongo reachable and `503` without it; staging deploys both projects and rollback is demonstrated. | FR-SYS-005, NFR-DEPLOY-001–006 | R6 §9.3, R2 AC9 |
| AC-20 | Every FR in §4 has a test or documented verification, and domain coverage is at least 80%. | NFR-MAINT-004–005 | R2 AC8, R16 §11 |

> PRD AC9 requires Docker Compose. The approved architecture uses Vercel and npm. This is
> conflict C-02; AC-19 verifies the approved deployment and records AC9 as unresolved.

---

## 12. Requirements traceability matrix

Task IDs and milestone IDs are quoted from `docs/planning/`; no identifier is invented.
Each row names the implementation and verification tasks that cover the requirement. The
acceptance criteria in §4 remain the definition of "verified"; a task ID is a pointer, not
proof.

### 12.1 Functional requirements

| Requirement ID | Requirement | Source | Epic / Milestone | Test / task reference |
|---|---|---|---|---|
| FR-AUTH-001 | Register account | R8 §9.1 | EP-03 / MS-03 | AUTH-001, AUTH-002, AUTH-009, AUTH-010 |
| FR-AUTH-002 | Sign in | R8 §9 | EP-03 / MS-03 | AUTH-001, AUTH-008, AUTH-009, AUTH-010 |
| FR-AUTH-003 | Sign out | R8 §9 | EP-03 / MS-03 | AUTH-001, AUTH-010 |
| FR-AUTH-004 | Read current session | R8 §9 | EP-03 / MS-03 | AUTH-001, AUTH-007, AUTH-010 |
| FR-AUTH-005 | Issue API JWT | R6 §4.2 | EP-03 / MS-03 | AUTH-001, AUTH-004, AUTH-009, AUTH-010 |
| FR-AUTH-006 | Publish and verify JWKS | R6 §4.3 | EP-03 / MS-03 | AUTH-004, AUTH-010 |
| FR-AUTH-007 | Session fallback | R6 §4.3 | EP-03 / MS-03 | AUTH-005, AUTH-010 |
| FR-AUTH-008 | Enforce RBAC | R8 §5.2 | EP-03 / MS-03 | AUTH-006, AUTH-010, QA-009 |
| FR-AUTH-009 | Re-read admin role | R6 §4.3 | EP-03 / MS-03 | AUTH-006, AUTH-010 |
| FR-AUTH-010 | Cookie/CORS/CSRF posture | R6 §4.2 | EP-03 / MS-03 | AUTH-003, AUTH-008, BE-009, QA-009 |
| FR-PROFILE-001 | View current profile | R8 §8 | EP-03 / MS-03 | AUTH-007 |
| FR-STATION-001 | Create station | R8 §15.2 | EP-04 / MS-04 | BE-014, ADM-001, ADM-012 |
| FR-STATION-002 | Update station | R8 §15.2 | EP-04 / MS-04 | BE-014, ADM-001, ADM-012 |
| FR-STATION-003 | Retire station | R8 §15.2 | EP-04 / MS-04 | BE-014, ADM-001, ADM-012 |
| FR-STATION-004 | Search public stations | R8 §10.1 | EP-05 / MS-04 | BE-014, BE-020, FE-003 |
| FR-TRAIN-001 | Create train | R8 §15.3 | EP-04 / MS-04 | BE-015, ADM-002, ADM-012 |
| FR-TRAIN-002 | Update train | R8 §15.3 | EP-04 / MS-04 | BE-015, ADM-002, ADM-012 |
| FR-TRAIN-003 | Retire train | R8 §15.3 | EP-04 / MS-04 | BE-015, ADM-002, ADM-012 |
| FR-COACH-001 | Add coach and generate seats | R8 §15.3 | EP-04 / MS-04 | BE-015, ADM-002, DB-008 |
| FR-COACH-002 | Update coach | R8 §15.3 | EP-04 / MS-04 | BE-015, ADM-002 |
| FR-COACH-003 | Retire coach | R8 §15.3 | EP-04 / MS-04 | BE-015, ADM-002 |
| FR-COACH-004 | Preserve seat stock integrity | R5 §2 | EP-04 / MS-04 | BE-015, DB-004, BOOK-001 |
| FR-ROUTE-001 | Create route with ordered stops | R8 §15.4 | EP-04 / MS-04 | BE-016, ADM-003, ADM-012 |
| FR-ROUTE-002 | Update route | R8 §15.4 | EP-04 / MS-04 | BE-016, ADM-003, ADM-012 |
| FR-ROUTE-003 | Retire route | R8 §15.4 | EP-04 / MS-04 | BE-016, ADM-003 |
| FR-SCHED-001 | Create schedule and seed inventory | R8 §15.5 | EP-04 / MS-04 | BE-017, BE-018, DB-009, ADM-004, ADM-013 |
| FR-SCHED-002 | Update schedule | R8 §15.5 | EP-04 / MS-04 | BE-017, ADM-004, ADM-013 |
| FR-SCHED-003 | Publish or repair inventory | R8 §15.5 | EP-04 / MS-04 | BE-018, BE-019, ADM-004 |
| FR-SCHED-004 | Cancel schedule | R8 §15.5 | EP-04 / MS-04 | BE-019, ADM-004, ADM-013 |
| FR-SCHED-005 | Enforce schedule bookability | R4 BR2–BR3 | EP-04 / MS-04 | BE-020, BE-021, PAY-005 |
| FR-SCHED-006 | Validate schedule domain rules | R4 BR1–BR5 | EP-04 / MS-04 | BE-017, BE-018 |
| FR-SEARCH-001 | Resolve stations | R8 §10.1 | EP-05 / MS-04 | BE-020, FE-003 |
| FR-SEARCH-002 | Search schedules | R8 §10.2 | EP-05 / MS-04 | BE-020, FE-004, QA-005 |
| FR-SEARCH-003 | Return fares and availability | R8 §10.2 | EP-05 / MS-04 | BE-020, FE-004 |
| FR-SEARCH-004 | Show schedule detail | R8 §10.3 | EP-05 / MS-04 | BE-021, FE-005 |
| FR-AVAIL-001 | Derive seat states for a segment | R8 §10.4 | EP-05 / MS-04 | BE-021, FE-006, QA-005 |
| FR-AVAIL-002 | Apply lazy hold expiry | R8 §10.4 | EP-06 / MS-05 | BOOK-003, BOOK-004, BOOK-014 |
| FR-AVAIL-003 | Cache availability safely | R8 §10.4 | EP-05 / MS-04 | BE-021, FE-006 |
| FR-HOLD-001 | Acquire seats atomically | R8 §11 | EP-06 / MS-05 | BOOK-001, BOOK-005, BOOK-013, QA-003 |
| FR-HOLD-002 | Enforce one active hold | R4 BR13 | EP-07 / MS-05 | BOOK-009, BOOK-013, QA-003 |
| FR-HOLD-003 | Set and expose hold TTL | R8 §11.1 | EP-06 / MS-05 | BOOK-003, BOOK-005, FE-007 |
| FR-HOLD-004 | Release a hold | R8 §11.2 | EP-07 / MS-05 | BOOK-011, BOOK-012 |
| FR-HOLD-005 | Expire holds lazily and by sweeper | R4 BR19–BR21 | EP-06 / MS-05 | BOOK-003, BOOK-004, BOOK-014, QA-003 |
| FR-PAX-001 | Enforce passenger count | R8 §12.2 | EP-07 / MS-05 | FE-008, BOOK-005, QA-005 |
| FR-PAX-002 | Validate passenger fields | R8 §12.2 | EP-07 / MS-05 | FE-008, BE-007, QA-005 |
| FR-PAX-003 | Protect passenger identity data | R8 §12.1 | EP-11 / MS-08 | BOOK-010, BE-008, QA-009 |
| FR-BOOK-001 | Create booking atomically | R8 §12.2 | EP-07 / MS-05 | BOOK-005, BOOK-013, QA-003 |
| FR-BOOK-002 | Generate a unique PNR | R8 §12.2 | EP-07 / MS-05 | BOOK-006, BE-011 |
| FR-BOOK-003 | Compute fares server-side | R4 BR8–BR10 | EP-07 / MS-05 | BOOK-005, BE-010, FE-009 |
| FR-BOOK-004 | Enforce booking quotas | R4 BR14 | EP-07 / MS-05 | BOOK-007, BOOK-014 |
| FR-BOOK-005 | Make booking creation idempotent | R8 §7 | EP-07 / MS-05 | BOOK-008, BE-012 |
| FR-BOOK-006 | Enforce seat and class limits | R8 §12.2 | EP-07 / MS-05 | BOOK-005, FE-007, QA-005 |
| FR-BOOK-007 | Return booking detail with actions | R8 §12.4 | EP-07 / MS-05 | BOOK-010, FE-016 |
| FR-BOOK-008 | Record booking lifecycle events | R6 §9.3 | EP-07 / MS-05 | BOOK-015 |
| FR-PAY-001 | Accept only a booking reference at checkout | R8 §13.2 | EP-08 / MS-06 | PAY-005, PAY-010, FE-011, QA-004 |
| FR-PAY-002 | Source amount and currency from the database | R8 §13.2 | EP-08 / MS-06 | PAY-006, PAY-015, QA-004 |
| FR-PAY-003 | Guard checkout eligibility | R8 §13.2 | EP-08 / MS-06 | PAY-005, PAY-006, QA-004 |
| FR-PAY-004 | Create one active payment attempt | R8 §13.2 | EP-08 / MS-06 | PAY-004, PAY-009, QA-004 |
| FR-PAY-005 | Create a hosted gateway session | R8 §13.2 | EP-08 / MS-06 | PAY-007, PAY-008, PAY-010, QA-004 |
| FR-PAY-006 | Map PNR and retry transaction ids | R8 §13.1 | EP-08 / MS-06 | PAY-002 |
| FR-PAY-007 | Make checkout idempotent | R8 §7 | EP-08 / MS-06 | PAY-003 |
| FR-PAY-008 | Resolve ambiguous gateway outcomes | R8 §13.2 | EP-08 / MS-06 | PAY-009, PAY-010, PAY-024 |
| FR-PAY-009 | Expose payment status and next action | R8 §13.4 | EP-09 / MS-06 | PAY-019, FE-012 |
| FR-PAY-010 | Separate sandbox and live configuration | R6 §8.3 | EP-08 / MS-06 | BE-001, PAY-007, QA-013 |
| FR-IPN-001 | Accept the IPN as a form post | R8 §13.3 | EP-09 / MS-06 | PAY-011 |
| FR-IPN-002 | Validate the store | R8 §13.3 | EP-09 / MS-06 | PAY-012 |
| FR-IPN-003 | Resolve the payment idempotently | R8 §13.3 | EP-09 / MS-06 | PAY-012, PAY-016, QA-004 |
| FR-IPN-004 | Record non-success IPN statuses | R8 §13.3 | EP-09 / MS-06 | PAY-020, PAY-022 |
| FR-IPN-005 | Call the Order Validation API | R8 §13.3 | EP-09 / MS-06 | PAY-013, QA-004 |
| FR-IPN-006 | Compare validated fields with trusted data | R8 §13.3 | EP-09 / MS-06 | PAY-014, PAY-015 |
| FR-IPN-007 | Finalize confirmation transactionally | R8 §13.3 | EP-09 / MS-06 | PAY-017, PAY-021, QA-004 |
| FR-IPN-008 | Handle duplicate, late, and mismatched payments | R8 §13.3 | EP-09 / MS-06 | PAY-022, PAY-025 |
| FR-IPN-009 | Guarantee IPN idempotency | R8 §13.3 | EP-09 / MS-06 | PAY-016, PAY-025, QA-004 |
| FR-TICKET-001 | Generate a ticket only after confirmation | R4 BR32 | EP-10 / MS-07 | BE-022, BE-025 |
| FR-TICKET-002 | Include approved ticket content | R4 BR33 | EP-10 / MS-07 | BE-022 |
| FR-TICKET-003 | Serve the ticket to the owner or admin | R8 §12.7 | EP-10 / MS-07 | BE-023, FE-017 |
| FR-TICKET-004 | Deliver the ticket link by email | R2 FR6 | EP-10 / MS-07 | BE-025, BE-026 |
| FR-HIST-001 | List the passenger's bookings | R8 §12.3 | EP-10 / MS-07 | BOOK-010, FE-015 |
| FR-HIST-002 | Show booking detail and allowed actions | R8 §12.4 | EP-10 / MS-07 | BOOK-010, FE-016 |
| FR-HIST-003 | Let admins search all bookings | R8 §15.6 | EP-11 / MS-08 | ADM-005, ADM-014 |
| FR-CANCEL-001 | Cancel a held booking | R8 §12.5 | EP-07 / MS-05 | BOOK-011, BOOK-012 |
| FR-CANCEL-002 | Apply the passenger refund policy | R4 BR27–BR29 | EP-07 / MS-05 | BOOK-016, QA-008 |
| FR-CANCEL-003 | Allow admin override cancellation | R4 BR31 | EP-11 / MS-08 | ADM-006, ADM-014 |
| FR-CANCEL-004 | Apply cancellation side effects atomically | R8 §12.5 | EP-07 / MS-05 | BOOK-012, BOOK-015 |
| FR-CANCEL-005 | Process refunds idempotently | R8 §7 | EP-09 / MS-06 | PAY-023, PAY-025, QA-008 |
| FR-CANCEL-006 | Report cancellation errors consistently | R8 §12.5 | EP-07 / MS-05 | BOOK-012, BE-007 |
| FR-ADMIN-001 | Enforce admin authorization on every route | R8 §15.1 | EP-11 / MS-08 | ADM-001–ADM-010, AUTH-006, QA-009 |
| FR-ADMIN-002 | Audit every admin mutation | R4 BR39 | EP-11 / MS-08 | ADM-010, QA-009 |
| FR-ADMIN-003 | Manage payments and refunds | R8 §15.7 | EP-11 / MS-08 | ADM-007, ADM-014 |
| FR-ADMIN-004 | Provide revenue and occupancy reports | R2 FR9 | EP-11 / MS-08 | ADM-008, ADM-014 |
| FR-ADMIN-005 | Manage users and roles | R8 §15.9 | EP-11 / MS-08 | ADM-009, ADM-014 |
| FR-ADMIN-006 | Read the audit log | R8 §15.10 | EP-11 / MS-08 | ADM-010, ADM-014 |
| FR-ADMIN-007 | Support optimistic concurrency | R8 §15.1 | EP-11 / MS-08 | BE-013, ADM-012 |
| FR-ADMIN-008 | Preserve referenced catalog entities | R8 §15.1 | EP-11 / MS-08 | ADM-001–ADM-004 |
| FR-OPR-001 | Validate a ticket by PNR | R8 §14.1 | EP-12 / MS-08 | BE-024, ADM-015 |
| FR-OPR-002 | Minimize validation data | R8 §14.1 | EP-12 / MS-08 | BE-024, ADM-015 |
| FR-OPR-003 | Audit validation and keep Operator read-only | R8 §14.1 | EP-12 / MS-08 | BE-024, ADM-010, ADM-015 |
| FR-SYS-001 | Use the standard response envelopes | R8 §4 | EP-02 / MS-02 | BE-007, QA-005 |
| FR-SYS-002 | Validate requests strictly | R8 §3 | EP-02 / MS-02 | BE-007, BE-013, QA-005 |
| FR-SYS-003 | Paginate and filter consistently | R8 §3.2 | EP-02 / MS-02 | BE-013, QA-005 |
| FR-SYS-004 | Apply rate limits | R8 §6 | EP-02 / MS-02 | BE-009, QA-009 |
| FR-SYS-005 | Expose a health endpoint | R6 §9.3 | EP-02 / MS-02 | BE-005, QA-016 |
| FR-SYS-006 | Enforce money and time conventions | R8 §3 | EP-02 / MS-02 | BE-010, QA-001 |
| FR-SYS-007 | Apply headers, CORS, and redacted logging | R6 §9.2 | EP-02 / MS-02 | BE-008, BE-009, QA-009 |
| FR-SYS-008 | Preserve versioning and payment aliases | R8 §2 | EP-02 / MS-02 | BE-002, PAY-010, QA-005 |

### 12.2 Non-functional requirements

| Requirement ID | Requirement | Source | Epic / Milestone | Test / task reference |
|---|---|---|---|---|
| NFR-PERF-001–005 | Performance | R2 NFR1; R8 §13 | EP-05, EP-09 / MS-04, MS-06 | QA-011; BE-021; PAY-013 |
| NFR-SCALE-001–004 | Scalability | R6 §5.1 | EP-02 / MS-02 | BE-003, BE-013 |
| NFR-AVAIL-001–004 | Availability | R6 §9.3 | EP-02, EP-06 / MS-02, MS-05 | BE-005, BOOK-003, PAY-013, QA-016 |
| NFR-REL-001–006 | Reliability | R6 §5.2, §9.3 | EP-02, EP-06, EP-09 / MS-02, MS-05, MS-06 | BE-004, BOOK-002, PAY-017, QA-003 |
| NFR-SEC-001–013 | Security | R6 §9 | EP-03, EP-13 / MS-03, MS-09 | BE-009, AUTH-008, PAY-014, QA-009 |
| NFR-DATA-001–007 | Data integrity | R7 §9, §14 | EP-02 / MS-02 | DB-001–DB-007, BE-010, QA-002 |
| NFR-CONC-001–004 | Concurrency | R6 §6.3 | EP-06, EP-07 / MS-05 | BOOK-001, BOOK-013, QA-003 |
| NFR-USA-001–004 | Usability | R9 §4, §6 | EP-10 / MS-07 | FE-007, FE-018, FE-019 |
| NFR-A11Y-001–006 | Accessibility | R2 NFR6; R9 §8 | EP-10 / MS-07 | FE-020, QA-010 |
| NFR-MAINT-001–005 | Maintainability | R2 NFR3; R17 | EP-02, EP-13 / MS-02, MS-09 | QA-001, QA-015, QA-018 |
| NFR-COMP-001–004 | Compatibility | R6 §1, §5.1 | EP-02 / MS-02 | BE-003, QA-013 |
| NFR-DEPLOY-001–006 | Deployment | R6 §8 | EP-13 / MS-09 | QA-012–QA-017; Docker conflict C-02 |


## 13. Open questions and risks

### 13.1 Open questions

| ID | Issue | Impact | Decision needed |
|---|---|---|---|
| OQ-01 | The UI defines a `/profile` page with name, email, and password editing, but the approved API exposes only `GET /api/v1/me`; no profile-update or password-change endpoint exists. | The profile page cannot be completed without inventing a contract. | Define the endpoints, or explicitly scope profile editing to Better Auth's documented update and change-password surface. |
| OQ-02 | Coupons and tax are referenced (BR9, BR10, `couponCode`), but no `coupons` collection, admin API, or tax configuration is specified. | Fare discounts and tax cannot be implemented or audited consistently. | Define storage, validation, administration, and tax configuration. |
| OQ-03 | `Finance` (BR36) and `Super admin` (BR38) conflict with the three-role model. | RBAC, tests, and admin UI scope are ambiguous. | Freeze three roles or approve the extended role model. |
| OQ-04 | PRD NFR4/AC9 require Docker Compose; the architecture uses Vercel and npm. | MS-09 acceptance cannot pass both. | Amend AC9 or add a Compose deliverable. |
| OQ-05 | No API latency SLO beyond "search perceived under 3 seconds". | Performance acceptance is subjective. | Approve a measurable p95 target or keep the smoke test. |
| OQ-06 | No throughput or concurrent-user target. | Capacity and load testing are undefined. | Approve a target or explicitly exclude load testing. |
| OQ-07 | Email provider/adapter is unspecified. | Ticket email delivery cannot be verified end to end. | Select a provider and sandbox behavior. |
| OQ-08 | Ticket PDF storage is unspecified: on-demand render vs object storage. | Affects retries, download latency, and retention. | Approve on-demand render (current API shape) or object storage. |
| OQ-09 | The UI (`/admin/reports`) and task `ADM-008` require a cancellation report; `docs/api-specification.md` §15.8 lists only revenue and occupancy. | Reports screen cannot be completed as designed; `ADM-008` cannot be tested against an approved contract. | Add a cancellations report endpoint to the API specification, or formally derive it from the revenue/occupancy data. |
| OQ-10 | Role changes are guarded by `SELF_ROLE_CHANGE_FORBIDDEN` and `LAST_ADMIN`, but no step-up re-authentication is required to grant `admin`. | A stolen 15-minute admin token can promote another account to admin. | Decide whether privilege changes require re-authentication or a second approver. |
| OQ-11 | USER_JOURNEYS says "mark ticket as used (optional)"; the API has no mark-used route. | Ticket reuse prevention is undefined. | Approve or reject mark-used; define repeat-scan behavior. |
| OQ-12 | No uptime SLO, RTO, RPO, or backup procedure. | Operational readiness is unverifiable. | Approve targets and backup/restore steps. |
| OQ-13 | No browser support matrix. | Accessibility and QA scope are unclear. | Approve supported browsers and versions. |
| OQ-14 | Rollback procedure is not documented. | Deployment acceptance lacks a rollback drill. | Define and test rollback. |
| OQ-15 | Guest checkout is not explicitly forbidden; USER_JOURNEYS defaults to account required. | Booking eligibility is ambiguous. | Freeze "account required" or approve guest checkout. |
| OQ-16 | Live payment activation criteria are not defined. | Production payment readiness is unclear. | Define sandbox sign-off criteria for live mode. |
| OQ-17 | Schedule cancellation fan-out has no business-rule ID. | Cancellation/refund behavior relies on API prose only. | Add a BR or treat the API as normative. |
| OQ-18 | Operator validity window (4 h before, 2 h after) appears only in the API spec. | Operator acceptance criteria may drift. | Promote the window to a business rule. |
| OQ-19 | Discovery report defers "refund policies"; BR27–BR31 define them. | Scope conflict for refunds. | Confirm refunds are in v1 (current SRS assumes yes). |
| OQ-20 | Passenger identity uniqueness per booking is unspecified. | Duplicate passenger records cannot be validated. | Define whether an ID may appear twice in one booking. |
| OQ-21 | Admin override of hold TTL or seat release is unresolved in USER_JOURNEYS. | Admin support actions are undefined. | Approve or reject an override. |
| OQ-22 | Rate limiting on serverless instances may be per-instance, not global. | Limits may be weaker than documented. | Approve a shared store or document best-effort per instance. |
| OQ-23 | The internal expiry route and its `CRON_SECRET` contract are not in the endpoint index. | Scheduler integration is underspecified. | Define the route, method, auth header, and response. |
| OQ-24 | QR generation and scanning formats are unspecified beyond "QR resolves to validation URL". | Operator scan interoperability is untested. | Define QR payload and scanner expectations. |

### 13.2 Conflicts discovered

| ID | Conflict | Sources | Status |
|---|---|---|---|
| C-01 | `Finance` and `Super admin` roles vs three-role model | R3 BR36, BR38; R2 §2; R6 §4.2; R8 §5.2 | Open — recorded, not resolved |
| C-02 | Docker Compose required vs Vercel/npm architecture | R2 NFR4, AC9; R6 §8 | Open — blocks AC9 |
| C-03 | Discovery report says Stripe Checkout; approved system uses SSLCommerz | R1 §Notes; R6 §6.4; R8 §13 | Superseded by SSLCommerz; discovery text is stale |
| C-04 | Discovery report defers refund policies; BR27–BR31 define them | R1 §Deferred; R4 BR27–BR31 | Open — confirm v1 refund scope |
| C-05 | BR21 requires a 30-second sweeper; Vercel Cron cannot run every 30 seconds | R4 BR21; R6 §1, §2 | Superseded in practice: lazy expiry authoritative, sweeper is cleanup |
| C-06 | Seat-allocation document proposes query-then-insert locking; architecture requires atomic interval updates | R5 §3; R6 §6.3; R7 §7 | Superseded by architecture; R5 retained for goals/tests |
| C-07 | USER_JOURNEYS marks mixed classes, hold count, ID types, and currency unresolved; BR/API now define them | R11; R4 BR11–BR13; R8 §3 | Resolved by later documents for these items; R11 remains stale |
| C-08 | USER_JOURNEYS allows optional "mark used"; API has no such route | R11 Operator Workflow; R8 §14 | Open (OQ-11) |
| C-09 | UI `/admin/reports` and task `ADM-008` list cancellation reporting; the API specification lists revenue and occupancy only | R9 §7; R16 ADM-008; R8 §15.8 | Open (OQ-09) — planning requires it, the API contract does not define it |

### 13.3 Risks

| ID | Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|---|
| RSK-01 | Incorrect interval filter allows a double booking | Low | Critical | Atomic `findOneAndUpdate`, unique `(scheduleId, seatId)`, concurrency tests |
| RSK-02 | Order Validation outage blocks confirmation | Medium | High | Fail closed with `503`; gateway retries; reconciliation path |
| RSK-03 | Duplicate or late payment confirms twice | Low | Critical | Unique `tran_id`, conditional updates, dedupe keys, refund path |
| RSK-04 | Sandbox instability delays MS-06 | Medium | High | Sandbox harness, retries, recorded fixtures; do not fake success |
| RSK-05 | Per-instance rate limiting is weaker than documented | Medium | Medium | Approve shared store or document best effort (OQ-22) |
| RSK-06 | PDF generation approaches the function time limit | Low | Medium | Pure-JS PDF, small payload, outbox retry |
| RSK-07 | PII or secrets leak through logs | Medium | High | Redaction tests, log scans, audit review |
| RSK-08 | Role conflict delays admin scope | High | Medium | Resolve at MS-01 (C-01) |
| RSK-09 | Docker/AC9 conflict blocks final acceptance | High | High | Resolve at MS-01 (C-02) |
| RSK-10 | Email provider unavailable or unconfigured | Medium | Medium | Outbox retries; ticket remains downloadable |
| RSK-11 | Cron precision misleads operators into expecting 30 s expiry | Medium | Low | Lazy expiry authoritative; document the job as cleanup |
| RSK-12 | Live credentials used before sandbox sign-off | Low | Critical | `SSLCOMMERZ_IS_SANDBOX`, environment separation, release checklist |
| RSK-13 | Catalog edits change historical ticket data | Low | High | Immutable booking snapshot; ticket render from snapshot |
| RSK-14 | Admin bulk schedule cancellation produces refund backlog | Medium | Medium | Outbox, bounded retries, refund monitoring |

---

## 14. Validation record

### 14.1 Validation checklist

| Check | Result | Evidence |
|---|---|---|
| Every functional module is covered against PRD and workflows | Pass | §4 modules map to FR1–FR12 and workflows §1–§10 |
| Business rules BR1–BR39 are represented | Pass with C-01/C-05 | §9 table; conflicts recorded |
| Booking and seat requirements match the allocation design | Pass | §4.10, §8.4, §10.2; superseded locking noted |
| Payment requirements match the SSLCommerz architecture | Pass | §4.13–4.14, §5 |
| API requirements match the API specification | Pass | §4, §6.4, §12 |
| Technology constraints match the architecture | Pass | §2.6–2.7 |
| Traceability uses actual planning IDs | Pass | §12; no invented task or milestone IDs |
| Every mandatory FR is testable | Pass | Each FR has acceptance criteria |
| Every NFR has a measure or an open question | Pass with OQ-05, OQ-06, OQ-12, OQ-13, OQ-14 | §7 |
| Missing, ambiguous, and conflicting requirements are recorded | Pass | §13 |

### 14.2 Counts

| Metric | Count |
|---|---|
| Functional requirements | 105 |
| Non-functional requirements | 68 |
| Open questions | 24 |
| Conflicts recorded | 9 |
| Acceptance criteria | 20 |
| Business rules mapped | 39 |

### 14.3 Documents used as sources

`PROJECT_DISCOVERY_REPORT.md`; `docs/PRD.md`; `docs/workflows.md`;
`docs/business-rules.md`; `docs/seat-allocation.md`; `docs/architecture.md`;
`docs/database-design.md`; `docs/api-specification.md`; `docs/ui-ux.md`;
`docs/SCHEMA.md`; `docs/USER_JOURNEYS.md`; `docs/planning/dependency_map.md`;
`docs/planning/epics.md`; `docs/planning/milestones.md`;
`docs/planning/project_timeline.md`; `docs/planning/task_breakdown.md`; `AGENTS.md`.

### 14.4 Approval

This SRS is a draft until `PLAN-006` (blocking decisions) and `PLAN-007` (baseline
approval) close. Approval must record the decisions for C-01, C-02, C-04, and the open
questions that affect endpoints, schemas, or acceptance criteria.

