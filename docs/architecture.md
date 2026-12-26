# System Architecture — Railway Express Tickets

Status: design approved for implementation. This document supersedes the earlier short architecture draft and is the implementation reference for authentication, data access, booking, seat allocation, payments, and Vercel deployment.

Scope: simulated railway inventory, sandbox payments, and no official railway APIs.

---

## 1. Verified constraints

The decisions below were checked against current official documentation on **4 Dec 2026**.

| Area | Verified fact | Source |
|---|---|---|
| Express on Vercel | A root `index.js`/`app.js`/`server.js` that exports the Express app as the default export is deployed as **one Vercel Function**. A port-listener pattern is also accepted, but the function is not a long-running server. `express.static()` is ignored; use `public/**`. | https://vercel.com/docs/frameworks/backend/express |
| Function limits | Node.js functions: 300 s default/max on Hobby; 300 s default and 800 s max on Pro. Request body 4.5 MB; bundle 250 MB. No durable local filesystem. | https://vercel.com/docs/functions/limitations |
| Cron limits | Hobby: once per day, ±59 min precision. Pro/Enterprise: once per minute. **No 30-second cron on Vercel.** | https://vercel.com/docs/cron-jobs/usage-and-pricing |
| SSLCommerz | Hosted integration uses `POST /gwprocess/v4/api.php` to obtain `GatewayPageURL`; IPN is `application/x-www-form-urlencoded`; merchant **must** call the Order Validation API (`validationserverAPI.php`) with `val_id`; IPN statuses include `VALID`, `FAILED`, `CANCELLED`, `EXPIRED`, `UNATTEMPTED`. `tran_id` max 30 chars. | https://developer.sslcommerz.com/doc/v4/ |
| Better Auth + Express | Mount `toNodeHandler(auth)` at `/api/auth/*` **before** `express.json()`; use `fromNodeHeaders()` for `auth.api.getSession()`. ESM only. | https://www.better-auth.com/docs/integrations/express |
| Better Auth + MongoDB | Use `@better-auth/mongo-adapter`; pass `client` to enable transactions; adapter creates indexes for unique/indexed fields. | https://www.better-auth.com/docs/adapters/mongo |
| Better Auth JWT/JWKS | JWT plugin exposes `/api/auth/jwks`; issuer/audience default to `baseURL`; default expiry 15 min; JWKS can be cached and refreshed on unknown `kid`. | https://www.better-auth.com/docs/plugins/jwt |

---

## 2. Architecture at a glance

Two Vercel projects share one MongoDB Atlas database:

- `client/` — Next.js 15 App Router, `app.example.com`.
- `server/` — Express API, `api.example.com`, one Vercel Function.
- Browser calls same-origin `app.example.com/api/*`; Next.js rewrites proxy to the API. This keeps Better Auth cookies same-origin and avoids cross-site cookie problems.
- SSLCommerz IPN goes **directly** to `api.example.com`, never through the browser or a success redirect.
- MongoDB Atlas is the only durable state. No in-memory state is authoritative across invocations.
- Expiry is **lazy first** (every read checks timestamps) and swept by a cron/external job. Correctness never depends on the job firing on time.

```mermaid
flowchart LR
  B["Passenger browser"] -->|"HTTPS app.example.com"| N["Next.js 15 on Vercel"]
  N -->|"rewrite /api/auth/* and /api/v1/*"| E["Express API on Vercel (one Function)"]
  E -->|"native MongoDB driver"| M[("MongoDB Atlas")]
  E -->|"server-side session + validation"| G["SSLCommerz Hosted Checkout"]
  G -->|"IPN POST (form-urlencoded)"| E2["api.example.com/api/payments/ipn"]
  E2 --> E
  C["Vercel Cron or external scheduler"] -->|"expire holds"| E
  N -->|"success / fail / cancel redirect"| B
  G -->|"browser redirect"| B
```

---

## 3. Frontend and backend responsibilities

### 3.1 Next.js frontend (`/client`)

Owns:

- Rendering and routing: search, results, journey detail, seat map, checkout, payment return, bookings, admin, Operator.
- Form validation and optimistic UI; never authoritative business validation.
- Auth client (`better-auth/client`) pointed at the same-origin `/api/auth` path.
- Fetching a short-lived JWT from `/api/auth/token` and attaching it as `Authorization: Bearer <JWT>` to API calls.
- Redirecting the browser to the SSLCommerz `GatewayPageURL`.
- Rendering payment return states by **reading server state**, never by trusting query parameters.

Does not own:

- Password/session storage, JWT signing, role decisions, prices, availability, booking state, payment state.
- Any MongoDB access or SSLCommerz credential.

### 3.2 Express backend (`/server`)

Owns:

- Better Auth instance and all auth endpoints.
- JWT/JWKS verification and RBAC.
- Search, fare calculation, seat locking, booking state machine, payment initiation, IPN validation, confirmation, cancellation/refund, ticket generation, admin APIs.
- MongoDB transactions and indexes.
- Audit logging and the outbox for email/ticket/refund side effects.

### 3.3 Module layout inside the single server entry

`/server/index.js` remains the single entry required by `AGENTS.md`. It exports the app and only listens locally. Internal modules are imported:

```text
server/
  index.js                 # single entry: connect, build app, export default, listen locally
  app.js                   # Express wiring, middleware order, routes
  config/env.js            # env parsing/validation, sandbox vs live selection
  db/mongo.js              # MongoClient, db, collections, transaction helper
  db/indexes.js            # idempotent index creation
  auth/                    # Better Auth instance and JWT -> JWKS -> session -> RBAC
  middleware/              # request id, centralized error handling
  routes/                  # route registration and GET /health
  constants/               # stable app constants
  validators/              # shared request schemas
  modules/
    catalog/               # stations, trains, routes, schedules, coaches, seats
    search/                # availability queries
    bookings/              # booking creation, cancellation, state machine
    passengers/            # passenger records
    inventory/             # seat_inventory interval locking/expiry
    payments/              # initiate, IPN, validation, reconcile, refund
      sslcommerz/          # gateway client and payload mapping
    tickets/               # PDF + QR + Operator validation
    users/                 # profile and role reads
    admin/                 # catalog, users, reports, audit
  jobs/                    # cron/external job logic
  lib/                     # money, ids, idempotency, errors, outbox, logging
```

The module split is a code-organization decision, not a second deployable service.

---

## 4. Authentication architecture

### 4.1 Ownership decision

**Better Auth runs inside Express, not inside Next.js.** There is exactly one auth authority and one Mongo adapter configuration.

Reasons:

- The backend already needs the session collection for the fallback path.
- Next.js stays a pure client; it does not need DB credentials or a second auth config.
- The same origin can serve `/api/auth/*` and `/api/v1/*` through the Next rewrite.
- JWT issuer/audience can be the stable public app origin.

### 4.2 Better Auth configuration

| Setting | Decision |
|---|---|
| Adapter | `mongodbAdapter(db, { client })` from `@better-auth/mongo-adapter`, so adapter writes can use transactions. |
| Public base URL | `BETTER_AUTH_URL = https://app.example.com` (stable app origin, not the API origin). |
| Collections | `users` and `sessions` via `modelName`, matching the project schema. Better Auth also requires `accounts` and `verifications`; add them to the documented schema. |
| Roles | `users.role` enum `passenger \| admin \| operator`; configured as a server-owned additional field (`input: false`, default `passenger`). Never accept `role` from registration input. |
| Session lifetime | 7 days, rolling update; HTTP-only, `Secure`, `SameSite=None` in production (the SSLCommerz return is a cross-site POST), `SameSite=Lax` on localhost. API mutations require a Bearer JWT, so a cross-site request cannot mutate bookings with the cookie alone. |
| JWT | Better Auth `jwt()` plugin; EdDSA/Ed25519 default; 15-minute access token. |
| JWT claims | `sub` (user id), `email`, `name`, `role`. Keep the payload small. |
| Issuer/audience | `BETTER_AUTH_URL` for both, matching the jose verification options. |
| JWKS | `GET /api/auth/jwks`, cached by the verifier; refresh on unknown `kid`. |
| Trusted origins | `APP_ORIGIN` and `API_ORIGIN`; preview aliases only when explicitly configured. |
| Handler mount | `app.all("/api/auth/*", toNodeHandler(auth))` **before** `express.json()` (Express 4; use `/api/auth/*splat` on Express 5). |
| ID generation | Prefer Mongo `ObjectId` for `_id` (configure `generateId: false` or equivalent and verify against the installed adapter version). The API exposes string IDs at the boundary. |

### 4.3 JWT verification and session fallback

Every protected API request goes through this order:

1. **Bearer JWT** — `jose.jwtVerify` with `createRemoteJWKSet(new URL("/api/auth/jwks", JWKS_ORIGIN))`.
   - `JWKS_ORIGIN` is normally `API_ORIGIN`, so the API fetches JWKS directly instead of looping through the Next.js rewrite.
   - Verify signature, `iss`, `aud`, `exp` against `BETTER_AUTH_URL` (the public app origin).
   - Accept only asymmetric algorithms; reject `none` and HMAC confusion.
   - Cache JWKS; refresh when `kid` is unknown.
2. **Better Auth session fallback** — if the JWT is absent/invalid and a session cookie is present, call `auth.api.getSession({ headers: fromNodeHeaders(req.headers) })`. This reads the `sessions` collection and validates expiry. This is the approved session-collection fallback.
3. **401** if both fail.

A raw `sessions` lookup by token is allowed only as a last-resort optimization and must match Better Auth's token format, check `expiresAt`, and use constant-time comparison. Prefer `auth.api.getSession()` so cookie signing and rotation stay correct.

The browser obtains the JWT with `authClient.token()` and keeps it in memory for API calls; it is not written to `localStorage`. Tokens are never logged or placed in URLs. If a future BFF pattern is adopted, the JWT can instead be held in an HttpOnly cookie.

Expiry behavior:

- Expired access JWT → the client re-fetches `/api/auth/token`; the Better Auth session cookie is the refresh mechanism.
- Expired/invalid session → `/token` and protected APIs return 401; the client clears its in-memory JWT and redirects to login.
- There is no separate custom refresh-token endpoint in the API; the session cookie plus `/api/auth/token` replaces the `/auth/refresh` idea from the earlier API draft.

Role enforcement:

- JWT `role` is used for coarse route gating.
- Sensitive admin mutations re-read the current role from `users` before writing, so a demoted admin cannot keep using a 15-minute-old JWT.
- Operators are limited to ticket validation; operators cannot read payments or edit catalog.

```mermaid
sequenceDiagram
  actor U as Passenger
  participant W as Next.js
  participant A as Express + Better Auth
  participant DB as MongoDB
  participant J as jose + JWKS

  U->>W: Sign in
  W->>A: POST /api/auth/sign-in/email (same-origin rewrite)
  A->>DB: verify account; create session
  A-->>W: Set-Cookie session; user
  W->>A: GET /api/auth/token
  A-->>W: signed JWT (15 min)
  U->>W: Protected action
  W->>A: GET /api/v1/bookings + Bearer JWT
  A->>J: verify signature, iss, aud, exp
  alt JWT invalid or JWKS unavailable
    A->>DB: auth.api.getSession() -> sessions collection
  end
  A-->>W: 200 with role-scoped data, or 401
```

---

## 5. MongoDB connection and data access

### 5.1 Connection lifecycle

- Native driver only; no Mongoose/Prisma.
- `index.js` uses **top-level await** to establish the connection before the app is exported.
- The client is created at module scope. On Vercel, warm invocations reuse the same client and pool; cold starts create a new one.
- Never call `client.close()` per request.
- Keep `maxPoolSize` small (5–10) because each function instance has its own pool and Atlas has connection limits.
- `serverSelectionTimeoutMS: 5000`, `retryWrites: true`, app name set for Atlas monitoring.

Local vs production:

- Local **must** use a non-SRV URI, e.g. `mongodb://127.0.0.1:27017/railway_express?replicaSet=rs0`.
- Production may use SRV.
- Multi-seat holds and confirmation use transactions, so local Mongo must run as a **single-node replica set** (`mongod --replSet rs0`, then `rs.initiate()`). A standalone `mongod` does not support transactions.

### 5.2 Transaction helper

`withTransaction(fn)`:

- Starts a session with `readConcern: "snapshot"` and `writeConcern: { w: "majority" }`.
- Retries on `TransientTransactionError` and `UnknownTransactionCommitResult` (bounded, e.g. 3 attempts).
- Aborts on any business conflict and surfaces a typed error (`SEAT_UNAVAILABLE`, `BOOKING_EXPIRED`, `PAYMENT_STATE_CONFLICT`).
- Sort seat IDs before locking to reduce deadlocks.

### 5.3 Index creation

Indexes are created idempotently at startup by `db/indexes.js` (or a one-off migration script). Critical indexes:

- `users.email` unique.
- `sessions.token` unique; TTL on `expiresAt`.
- `bookings.pnr` unique; `(userId, idempotencyKey)` unique partial.
- One active hold per user: partial unique index on `bookings.userId` where `status: "held"` (or an equivalent user-lock document). Do not enforce BR13 with a read-then-write count.
- `payments.transactionId` unique (SSLCommerz `tran_id`); one active attempt per booking via partial unique index; at most one `success` per booking. Full index list in `docs/database-design.md` §10.
- `seat_inventory (scheduleId, seatId)` unique; add `(scheduleId, class)` for availability counts.
- `schedules (routeId, date)`, `(trainId, departureTime)`.
- `routes.pairs.fromStationId, pairs.toStationId`.
- `audit_logs.actorId, createdAt`; `outbox.status, nextAttemptAt`.
- Better Auth owns indexes for `accounts`, `verifications`, and `jwks`; do not hand-roll those collections.

### 5.4 Money and time

- Persist BDT amounts with 2-decimal precision per the approved schema.
- Convert to **integer paisa** for comparison (`Math.round(value * 100)`); never compare floats directly.
- Format gateway amounts as fixed 2-decimal strings (`"123.45"`).
- Store all timestamps in UTC. Bangladesh has no DST; display in `Asia/Dhaka` (UTC+6). A search for a local date uses the UTC range `[local midnight − 6h, next midnight − 6h)`.

---

## 6. Railway domain modules

### 6.1 Train search

Responsibilities:

- Resolve station codes to IDs.
- Find routes serving `origin → destination` in the correct order.
- Find `scheduled` trips on the requested local date with `departureTime >= now`.
- Join train metadata.
- Compute segment-aware availability per class.

Route ordering:

- `routes.stops` is an ordered array with `sequence`, `distanceKm`, `arrivalOffsetMin`, `departureOffsetMin`.
- Route writes validate at least 2 stops, strictly ascending sequence, origin ≠ destination, and monotonic offsets.
- On route create/update, generate a denormalized `pairs` array for every valid ordered station pair:
  `{ fromStationId, toStationId, fromIdx, toIdx, distanceKm }`.
- Index `pairs.fromStationId + pairs.toStationId`. This avoids unreliable multi-element array comparisons at query time.
- Schedule writes reject a same-train time range that overlaps an existing schedule (BR4). A unique `(trainId, departureTime)` index catches exact duplicates only, so the admin service must also run an overlap check.

Availability:

- `seat_inventory` has one document per `(scheduleId, seatId)` with an `intervals[]` array (see §6.3).
- A seat is available for `[fromIdx, toIdx)` when no interval is `confirmed`, or `held` with `heldUntil > now`, and overlaps.
- Search cards use the same segment-aware count; if the count becomes expensive, add a short-lived aggregate cache, never a stale authoritative flag.

Fares:

- `schedules.fareByClass` is the server-side source of truth.
- MVP decision: fare is calculated for the booked segment by distance proration:
  `round(fullFare * segmentDistance / totalRouteDistance, 2)` with a configured minimum.
- If product later chooses full-route pricing, set the proration factor to 1 without changing the API.
- The client never sends a price; the server recomputes at booking creation.

### 6.2 Booking creation

Canonical MVP path: `POST /api/v1/bookings` creates the booking **and** acquires seat holds in one transaction, returning `pnr`, `status: "held"`, `totalFare`, and `holdExpiresAt`.

`POST /api/v1/holds` remains an optional pre-hold primitive for future/partner use. It is not on the MVP critical path. If implemented, it creates a draft booking shell and must be converted by the same booking service; it must not create a second, parallel locking mechanism.

Creation algorithm:

1. Authenticate passenger; require `Idempotency-Key`.
2. Replay an existing request with the same key and payload hash; reject a key reuse with a different payload.
3. Load schedule, route, train, seats, and passengers.
4. Validate: schedule `scheduled`, departure in the future, segment valid, 1–6 passengers, all seats same class, seats belong to the train/schedule, user limits (one active hold; max 2 bookings per schedule).
5. Compute fare server-side from `fareByClass` plus taxes/discounts.
6. Generate a unique PNR (8 chars, Crockford base32, collision retry) and assert `pnr.length <= 30`.
7. In a transaction, for each seat sorted by `seatId`, atomically push a held interval with `heldUntil = now + 10 min`; if any seat conflicts, abort.
8. Insert `bookings` with `status: "held"`, `paymentStatus: "pending"`, `holdExpiresAt`, `totalFare`, `idempotencyKey`, `version: 0`.
9. Write `booking_events` and return.

```mermaid
flowchart TD
  S["Search form"] --> Q["GET /api/v1/schedules"]
  Q --> R["Resolve stations and route pairs"]
  R --> SCH["Find scheduled trips and trains"]
  SCH --> AV["Compute segment-aware availability"]
  AV --> RES["Results list"]
  RES --> SEAT["GET /schedules/:id/seats"]
  SEAT --> BOOK["POST /bookings + Idempotency-Key"]
  BOOK --> TX["Mongo transaction: lock seats, insert booking"]
  TX -->|"conflict"| FULL["409 SEAT_UNAVAILABLE"]
  TX -->|"success"| HOLD["Booking held, PNR issued, 10-minute TTL"]
  HOLD --> PAY["POST /api/payments/checkout"]
```

### 6.3 Seat reservation and expiration

**Correction to the earlier seat-allocation design.** The approved draft proposed “query for overlapping reservations, then insert a hold” inside a transaction. Under snapshot isolation two transactions can each see no overlap and insert **different** hold documents, so both can commit. A unique index on `(seatId, scheduleId, fromIdx, toIdx)` only catches exact duplicates, not partial overlaps.

The implementation uses a per-seat inventory document with atomic interval updates:

```text
seat_inventory {
  _id,
  scheduleId,
  seatId,
  coachId,
  class,
  intervals: [
    { bookingId, fromIdx, toIdx, status: "held" | "confirmed", heldUntil, createdAt }
  ],
  version
}
```

Unique index: `(scheduleId, seatId)`.

Acquire one seat atomically:

```js
findOneAndUpdate(
  {
    scheduleId,
    seatId,
    intervals: {
      $not: {
        $elemMatch: {
          fromIdx: { $lt: toIdx },
          toIdx: { $gt: fromIdx },
          $or: [
            { status: "confirmed" },
            { status: "held", heldUntil: { $gt: now } }
          ]
        }
      }
    }
  },
  {
    $push: { intervals: { bookingId, fromIdx, toIdx, status: "held", heldUntil } },
    $inc: { version: 1 },
    $setOnInsert: { scheduleId, seatId, coachId, class }
  },
  { upsert: true, returnDocument: "after", session }
)
```

- `null` result means the seat is unavailable for that segment.
- A missing `seat_inventory` document means the seat is available; the first hold upserts it. Schedule publish may pre-create documents to make search faster.
- Concurrent requests serialize on the same `(scheduleId, seatId)` document.
- Non-overlapping segments on the same seat are allowed because their intervals do not overlap.
- Schedule publish pre-creates one `seat_inventory` document per seat, so acquisition is a pure conditional `findOneAndUpdate` with no upsert.
- An `E11000` raised inside a transaction aborts that transaction. If a document is somehow missing, create it outside the transaction and restart the booking transaction; never retry the same aborted session or treat the insert race as a successful hold.
- Multi-seat bookings use a transaction over the sorted seat documents; any failure aborts and releases the partial holds.

Confirm one seat:

```js
findOneAndUpdate(
  {
    scheduleId,
    seatId,
    intervals: {
      $elemMatch: { bookingId, status: "held", heldUntil: { $gt: now } }
    }
  },
  {
    $set: { "intervals.$.status": "confirmed", "intervals.$.heldUntil": null },
    $inc: { version: 1 }
  },
  { session }
)
```

If any seat does not match, the confirmation transaction aborts; the booking must not be confirmed without all seats.

Release/expiry:

- Cancel: `$pull` the interval for that `bookingId` (or mark it `released` if audit requires it).
- Expiry: `$pull` intervals with `status: "held"` and `heldUntil <= now`.
- Lazy expiry: every availability read, booking read, payment initiation, and IPN confirmation checks `heldUntil`/`holdExpiresAt`; expired holds are treated as free immediately even if the sweeper has not run.
- Sweeper: `updateMany` over `seat_inventory` with `$pull` on expired held intervals, then `updateMany` on `bookings` `{ status: "held", holdExpiresAt: { $lte: now } }` to `expired`. This is cleanup/audit, not the correctness boundary.

```mermaid
sequenceDiagram
  participant U1 as User A
  participant U2 as User B
  participant API as Booking service
  participant DB as seat_inventory

  U1->>API: POST /bookings seat 12, segment [0,3)
  U2->>API: POST /bookings seat 12, segment [1,4)
  API->>DB: findOneAndUpdate push interval (tx A)
  API->>DB: findOneAndUpdate push interval (tx B)
  Note over DB: same (scheduleId, seatId) document serializes writers
  DB-->>API: tx A matches and pushes
  DB-->>API: tx B filter fails (overlap)
  API-->>U1: 201 held
  API-->>U2: 409 SEAT_UNAVAILABLE
```

```mermaid
stateDiagram-v2
  [*] --> Held: booking created
  Held --> Confirmed: verified IPN success before TTL
  Held --> Expired: TTL elapsed / lazy check / sweeper
  Held --> Cancelled: hold released by user or admin
  Confirmed --> Cancelled: cancellation + refund
  Expired --> [*]
  Cancelled --> [*]
```

### 6.4 Payment initiation (SSLCommerz Hosted)

Endpoint: `POST /api/payments/checkout` (also mounted at `/api/v1/payments/checkout`), authenticated passenger, owner only, `Idempotency-Key` required.

Rules:

- Body contains only `{ bookingId }`. Any client-supplied amount is ignored/rejected.
- Load the booking and compute `amount` from `bookings.totalFare` (trusted DB data).
- Require `booking.status === "held"`, `holdExpiresAt > now`, schedule not cancelled, and all seat intervals still held by this booking.
- Create/reuse one **active** payment attempt. A partial unique index on `(bookingId, active)` where `active: true` prevents two concurrent initiations.
- `tran_id = booking.pnr` for the first attempt. The PNR is 8 Crockford base32 characters, so it satisfies the 30-character limit.
- If a retry is needed, reuse the same attempt while its gateway session is valid. If SSLCommerz rejects re-initiation with the same `tran_id`, fall back to `PNR-R<n>` (still ≤ 30), record the attempt, and map it to the booking through `payments.bookingId` and `value_a = bookingId`. This fallback is an operational exception; verify it with the sandbox merchant account.
- Call `POST https://sandbox.sslcommerz.com/gwprocess/v4/api.php` (or `https://securepay.sslcommerz.com/...` in live) with `application/x-www-form-urlencoded`.
- On timeout or an ambiguous gateway response, do not immediately create a second session. Keep the attempt `initiating` under a short lease, query the SSLCommerz Transaction Query API by `tran_id` to recover the existing session/status, and only create a replacement after the lease expires. Never have two live sessions for one booking.
- Required payload includes `store_id`, `store_passwd`, `total_amount`, `currency=BDT`, `tran_id`, `success_url`, `fail_url`, `cancel_url`, `ipn_url`, customer fields, `product_name`, `product_category=railway_ticket`, `product_profile=non-physical-goods`, `shipping_method=NO`, `num_of_item`, `value_a=bookingId`, `value_b=pnr`. (`travel-vertical` requires hotel fields in SSLCommerz v4, so it is not used.)
- Also configure the IPN URL in the SSLCommerz merchant panel as a fallback; the per-session `ipn_url` is the primary value.
- Reject amounts below the gateway minimum (10.00 BDT) with a clear `AMOUNT_TOO_SMALL` error.
- Require response `status === "SUCCESS"` and a `GatewayPageURL` whose host is exactly `sandbox.sslcommerz.com` or `securepay.sslcommerz.com` (allowlist; prevents open redirect).
- Persist `sessionkey`, `gatewayUrl`, `amount`, `currency`, `status: "initiated"`, `expiresAt`.
- If the gateway session expires before payment, the attempt becomes `expired`; a retry is allowed while the booking hold is still valid. Do not confirm anything from an expired session.
- Return `{ paymentId, bookingId, pnr, transactionId, attemptNumber, amount, currency, status, gatewayUrl, sessionKey, gatewaySessionExpiresAt, holdExpiresAt }`.
- Never return or log `store_passwd`. Never expose SSLCommerz env vars with `NEXT_PUBLIC_`.

```mermaid
sequenceDiagram
  actor U as Passenger
  participant W as Next.js
  participant A as Express
  participant DB as MongoDB
  participant G as SSLCommerz

  U->>W: Pay
  W->>A: POST /api/payments/checkout { bookingId } + Idempotency-Key
  A->>DB: load booking; verify owner, held, not expired
  A->>DB: create/reuse one active payment attempt
  A->>G: POST /gwprocess/v4/api.php (server credentials)
  G-->>A: GatewayPageURL + sessionkey
  A->>DB: save sessionkey, gatewayUrl, amount
  A-->>W: gatewayUrl
  W-->>U: browser redirect to SSLCommerz
```

### 6.5 IPN notification and server-side validation

Endpoint: `POST /api/payments/ipn` (also `/api/v1/payments/ipn`), public, no user session, `application/x-www-form-urlencoded`, body limit 64 KB. Register `express.urlencoded({ extended: false, limit: "64kb" })` for this route (or globally after the Better Auth handler); `express.json()` does not parse form bodies.

The IPN payload is **untrusted input**. The handler must:

1. Parse form fields; read `tran_id`, `val_id`, `status`, `amount`, `currency`, `store_id`, `verify_sign`, `verify_key`.
2. Reject a `store_id` that does not match the configured store (`400 INVALID_STORE`).
3. Look up `payments` by `tran_id`. Unknown → `404 UNKNOWN_TRANSACTION`, log, no state change.
4. If the payment is already `success` → `200 { status: "ok" }` (idempotent, no reprocessing).
5. For `status` in `FAILED`, `CANCELLED`, `EXPIRED`, `UNATTEMPTED`: record the attempt state. Keep the booking `held` until TTL (BR24); allow retry. Return 200.
6. For `status === "VALID"`: require `val_id`.
   - Optionally verify `verify_sign`/`verify_key` as a cheap pre-check (sorted keys, MD5 of store password). This is **not sufficient** and never confirms the booking.
   - Call the Order Validation API:
     `GET https://sandbox.sslcommerz.com/validator/api/validationserverAPI.php?val_id=...&store_id=...&store_passwd=...&format=json&v=1`
     with a 5-second timeout and no redirect following.
   - Transient network/5xx → `503` so SSLCommerz retries; **no state change**.
7. Validate the validation response:
   - `APIConnect === "DONE"`.
   - `status` in `VALID` or `VALIDATED`.
   - `tran_id` equals the IPN `tran_id` and the stored payment.
   - `amount` equals `bookings.totalFare` in integer paisa.
   - `currency` matches the booking currency (BDT); also check `currency_type`/`currency_amount` when present.
   - Risk check: `risk_level === 1` → do not auto-confirm; mark `payment_review`, alert admin.
8. In one transaction:
   - Conditionally move the payment `initiated`/`failed` → `success`; store `valId`, `bankTranId`, `rawValidation`, `paidAt`. If already `success`, return idempotently.
   - Conditionally move the booking `held` → `confirmed` only if `holdExpiresAt > now` and status is still `held`.
   - Confirm every seat interval for this `bookingId`; if any is missing, abort.
   - Write `booking_events` and an `outbox` job for ticket/email.
9. If the booking is already confirmed by another payment: mark this payment `duplicate_success` / `refund_pending` and initiate a refund; do not double-confirm.
10. If the booking expired or was cancelled before validation: record the payment as `paid_after_expiry`, set `refund_pending`, initiate a refund, and never re-confirm a cancelled booking.
11. If the amount/currency mismatches: mark `failed`/`amount_mismatch`, alert admin, refund if funds were captured, return 200 (do not retry forever) or 400 for a malformed payload; choose one and keep it consistent.

Idempotency:

- `payments.transactionId` (SSLCommerz `tran_id`) is unique.
- State transitions are conditional and version-checked.
- Duplicate IPNs return 200 without repeating side effects.
- `booking_events` uses a unique event key such as `(tranId, valId, "payment_confirmed")`.
- Outbox rows are unique per `(bookingId, type)` where appropriate.

```mermaid
sequenceDiagram
  participant G as SSLCommerz
  participant A as Express IPN handler
  participant DB as MongoDB
  participant V as Order Validation API

  G->>A: POST /api/payments/ipn (form)
  A->>DB: find payment by tran_id
  alt unknown tran_id
    A-->>G: 404, no state change
  else already success
    A-->>G: 200 idempotent
  else non-VALID status
    A->>DB: record failed/cancelled/expired
    A-->>G: 200
  else VALID
    A->>V: GET validationserverAPI.php?val_id=...
    alt network or 5xx
      A-->>G: 503, retry later, no state change
    else VALID or VALIDATED
      A->>A: check tran_id, amount (paisa), currency, risk
      A->>DB: tx -> payment success + seats confirmed + booking confirmed
      A-->>G: 200
    else FAILED or mismatch
      A->>DB: mark failed/refund_pending
      A-->>G: 200
    end
  end
```

### 6.6 Frontend success/fail/cancel redirects

Redirect URLs are frontend routes, configured server-side:

- `success_url = https://app.example.com/payment/success?bookingId=<id>`
- `fail_url = https://app.example.com/payment/fail?bookingId=<id>`
- `cancel_url = https://app.example.com/payment/cancel?bookingId=<id>`

The route group is `client/src/app/payment/{success,fail,cancel}`. The important rule is that they are frontend routes, not API routes.

They contain only an opaque booking id; no amount, PNR, or status is trusted.

Because the gateway may return via a cross-site POST, the session cookie must be `SameSite=None; Secure` in production (see §4.2). If the session is still unavailable, the page falls back to a public “sign in to view this booking” state; it never displays payment success from the URL.

On mount:

1. Require auth; if the session is missing, show “Sign in to view this booking”.
2. Call `POST /api/v1/bookings/:id/reconcile-payment` once (owner-only, rate-limited). This server-to-server reconciliation is safe because it queries SSLCommerz and validates the result. It covers a missed/late IPN.
3. Poll `GET /api/v1/bookings/:id` every 2 s, up to ~30 s, showing “Payment received — confirming…”.
4. Only show success when `booking.status === "confirmed"` and `paymentStatus === "paid"`.
5. If still pending, show “Payment is being confirmed” with a refresh/support path; do not mark paid.
6. Fail/cancel pages show the booking’s real state and a retry link if the hold is still active.
7. Never confirm, refund, or change state from a redirect handler.

### 6.7 Cancellation and refunds

- Passenger cancellation allowed only if `status === "confirmed"` and departure is in the future.
- Refund policy per BR27–BR30: full if departure > 24 h, 50% within 24 h, none after departure.
- In a transaction: conditionally set booking `cancelled`, release seat intervals, set `paymentStatus: "refunded"` or `"refund_pending"`.
- Refund via SSLCommerz refund API using `bank_tran_id` from validation; sandbox credentials.
- If the refund API is unavailable, leave `refund_pending` and let the outbox/retry job process it. Never lose the obligation.
- Admin cancellation/override is audit-logged with actor, reason, and timestamp.
- Cancelling a whole schedule bulk-cancels confirmed bookings, releases their seat intervals, and queues refunds through the outbox; do not perform this synchronously in one HTTP request.

### 6.8 Tickets and Operator validation

- E-ticket is generated only for `confirmed` bookings.
- Generate PDF on demand (no durable local filesystem required). Cache in GridFS or object storage only if needed.
- QR encodes a URL such as `https://app.example.com/tickets/validate/<pnr>?sig=<HMAC>`.
- Operator endpoint requires `operator` or `admin`, rate-limited; returns booking status and passenger/seat details.
- Unknown/invalid PNR or bad signature → 404, not a data leak.

---

## 7. Booking confirmation state machine

Payment state and booking state are separate. A payment can succeed while the booking fails to confirm (expired/duplicate), in which case a refund is mandatory.

```mermaid
sequenceDiagram
  participant G as Gateway
  participant A as Payment service
  participant DB as MongoDB
  participant O as Outbox

  G->>A: verified VALID/VALIDATED notification
  A->>DB: tx -> payment initiated to success (conditional)
  A->>DB: booking held to confirmed (holdExpiresAt in the future)
  A->>DB: every seat interval held to confirmed for bookingId
  alt any precondition fails
    A->>DB: payment paid_after_expiry / refund_pending
    A->>O: enqueue refund + admin alert
    A-->>G: 200
  else all succeed
    A->>O: enqueue ticket PDF + confirmation email
    A-->>G: 200
  end
```

Consistency rules:

| Operation | Atomic mechanism | On failure |
|---|---|---|
| Acquire one seat | `findOneAndUpdate` with overlap filter on one seat document | 409, no partial state |
| Acquire N seats | Transaction over sorted seat docs | Abort + release partial holds |
| Create booking | Insert with unique `pnr` / `idempotencyKey` inside the transaction | Abort, retry PNR or replay idempotent response |
| Initiate payment | Partial unique `(bookingId, active)` + lease | Return existing attempt or 409 |
| Confirm payment | Conditional payment update + conditional booking update + seat confirms in one transaction | Abort; payment stays initiated; IPN retried |
| Duplicate IPN | Unique `tranId` + already-success short-circuit | 200, no side effects |
| Paid after expiry | Conditional booking update fails | Mark refund_pending; refund; never confirm |
| Cancel | Transaction: booking cancel + release intervals + refund state | Retry/outbox; booking remains consistent |

---

## 8. Vercel deployment compatibility

### 8.1 Chosen Express deployment model

**Do not rely on a conventional long-running `app.listen()` server.** Vercel runs the Express app as a single Function. The repository uses:

```js
// server/index.js
const app = createApp();

export default app;

if (!process.env.VERCEL) {
  app.listen(process.env.PORT || 4000, () => {
    console.log(`API listening on http://localhost:${process.env.PORT || 4000}`);
  });
}
```

- Vercel auto-detects `server/index.js` as the Express entry when the project root is `server`.
- The default export is the request handler; no process-lifetime assumptions.
- Top-level await connects to Mongo before the module finishes evaluating; the first request waits for the connection.
- Local `npm run dev` still uses `app.listen` for developer ergonomics.
- Vercel's docs also accept the port-listener pattern, but this project intentionally does not depend on it. The function may be frozen/terminated at any time.

### 8.2 Vercel configuration

`server/vercel.json`:

```json
{
  "functions": {
    "index.js": { "maxDuration": 60 }
  },
  "crons": [
    { "path": "/internal/jobs/expire-holds", "schedule": "* * * * *" }
  ]
}
```

Notes:

- `maxDuration` 60 s is far below the Hobby 300 s limit and leaves room for Atlas + SSLCommerz calls.
- The cron expression above works on Pro/Enterprise (once per minute). On Hobby it fails deployment; use a daily cron and rely on lazy expiry, or an external scheduler. **A 30-second sweep requires an external scheduler** (e.g., a small always-on worker or a scheduled HTTP call), because Vercel Cron cannot do 30 seconds.
- Protect the job endpoint with `Authorization: Bearer ${CRON_SECRET}` and reject requests without it.
- At stage 10 `server/vercel.json` contains only the function duration. The `crons` entry is added with the expire-holds job so Vercel never calls a route that does not exist.
- Do not use `express.static()`; Next.js serves static assets from `client/public`.
- The function bundle must stay under 250 MB. Avoid Chromium/Puppeteer; use a pure-JS PDF library such as `pdfkit`.

### 8.3 Deployment topology and environment separation

| Component | Vercel project root | Domain | Notes |
|---|---|---|---|
| Next.js | `client/` | `app.example.com` | Rewrites `/api/auth/*` and `/api/v1/*` to the API. |
| Express | `server/` | `api.example.com` | One Function; IPN endpoint public. |
| MongoDB | Atlas | — | Region close to the function region. |
| Scheduler | Vercel Cron or external | — | Calls `/internal/jobs/expire-holds`. |

Environment separation:

| Variable | Where | Sandbox / Preview | Production |
|---|---|---|---|
| `MONGODB_URI` | `server` | Non-SRV local or Atlas dev | Atlas production, SRV allowed |
| `APP_ORIGIN` | `server` (CORS allowlist, trusted origin) | `http://localhost:3000` or stable preview alias | `https://app.example.com` |
| `BETTER_AUTH_URL` | `server` | Stable app origin (or stable preview alias) | `https://app.example.com` |
| `BETTER_AUTH_SECRET` | `server` | Dev secret | Strong production secret |
| `SSLCOMMERZ_IS_SANDBOX` | `server` | `true` | `false` |
| `SSLCOMMERZ_STORE_ID` | `server` | Sandbox store | Live store |
| `SSLCOMMERZ_STORE_PASSWORD` | `server` | Sandbox password | Live password |
| `SSLCOMMERZ_IPN_URL` | `server` | Stable API URL | `https://api.example.com/api/payments/ipn` |
| `CRON_SECRET` | `server` | Random | Random |
| `API_ORIGIN` | `client` (server-side rewrite) | `http://localhost:4000` or preview API | `https://api.example.com` |
| `NEXT_PUBLIC_APP_URL` | `client` | `http://localhost:3000` | `https://app.example.com` |

- Vercel Development/Preview use sandbox SSLCommerz credentials and a sandbox store.
- Production uses live credentials only after the sandbox flow passes.
- `SSLCOMMERZ_IS_SANDBOX` selects the gateway base URL (`true` = sandbox, `false` = live); do not accept arbitrary gateway hosts from env. It replaces the earlier `SSLCOMMERZ_MODE` name.
- `SSLCOMMERZ_IPN_URL` must be a stable public API URL, not a per-deployment preview URL.
- If preview deployments need payments, use a stable preview alias and a separate sandbox store/IPN configuration. A random preview URL will break IPN.
- All secrets live in Vercel project env vars; none are committed. `client/` must contain no `SSLCOMMERZ_*` variables.

### 8.4 Why this is compatible

- Vercel documents Express with a default-export entry and treats it as a Function. This project follows exactly that contract.
- ESM + `"type": "module"` is supported; top-level await is valid in the Node.js runtime.
- No reliance on `app.listen`, in-process `setInterval`, sticky sessions, or local disk.
- Mongo connections are reused per warm instance and never assume process lifetime.
- Background work is moved to cron/external scheduling + lazy expiry + outbox.
- The IPN and redirect flows use ordinary HTTPS POST/GET, which Vercel Functions support.

---

## 9. Security and reliability decisions

### 9.1 Payment security

- SSLCommerz credentials exist only in server env; never in the client bundle, logs, or error responses.
- Startup fails fast if `SSLCOMMERZ_STORE_ID` or `SSLCOMMERZ_STORE_PASSWORD` is missing in a mode that needs payments; there are no hardcoded fallback credentials.
- The amount is always read from the database; the client cannot submit a price.
- The IPN payload’s `status` and hash are treated as hints; the **Order Validation API is mandatory** before confirmation.
- Validate `tran_id`, `amount` (integer paisa), `currency`, `val_id`, and store id.
- Replay protection: unique `tranId`, conditional state transitions, idempotent handler.
- Duplicate successful payments are detected and refunded; a booking cannot be confirmed twice.
- Paid-after-expiry is refunded, never confirmed.
- High-risk (`risk_level = 1`) payments go to manual review.
- Redirect pages never mutate payment/booking state.

### 9.2 API and auth security

- Strict CORS allowlist (`APP_ORIGIN`); IPN has no CORS/session requirement.
- Rate-limit auth, booking, payment initiation, reconcile, and Operator validation.
- Validate all input with a schema (e.g., Zod); reject unknown amount/role/status fields.
- Use `helmet`-style security headers and a JSON body limit (1 MB); IPN form limit 64 KB.
- Admin mutations re-check role from the database and write an audit record.
- Never log full IPN payloads, card numbers, emails, or store passwords; redact `card_no`, `cus_*`, `store_passwd`, `verify_sign`.
- Use constant-time comparison for any secret/hash check.

### 9.3 Reliability

- Transactions with bounded retries.
- Outbox for email, ticket generation, refunds, and admin alerts.
- `booking_events` and `audit_logs` are append-only.
- Health endpoint: `GET /health` checks process + a lightweight Mongo ping.
- Structured logs include `requestId`, `bookingId`, `paymentId`, `tranId`, `outcome`; no PII.
- Metrics/alerts: payment validation failures, IPN lag, seat conflicts, refund backlog, expired-then-paid bookings.

---

## 10. Decisions that supersede earlier documents

| Decision | Earlier document | New decision |
|---|---|---|
| Auth endpoints | `docs/api-specification.md` originally listed custom `/auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout`, `/auth/me` | Use Better Auth's `/api/auth/*` endpoints through `authClient`; do **not** build parallel auth endpoints. `/auth/me` is `authClient.getSession()`; `GET /api/v1/me` exposes the app profile and role. |
| Credential storage | `docs/database-design.md` lists `users.passwordHash` | Better Auth stores credential hashes in the `accounts` collection (`providerId: "credential"`); `users` holds profile/role only. |
| Session fields | DB doc lists `sessions.ip` | Better Auth uses `sessions.ipAddress` and `sessions.userAgent`; keep its field names. |
| Seat locking mechanism | `docs/seat-allocation.md` proposed overlap query + insert | Per-`(scheduleId, seatId)` `seat_inventory` document with atomic conditional `$push`; this is the only double-booking guard. |
| Auth collection names | `docs/database-design.md` lists `users`/`sessions` but Better Auth defaults to `user`/`session` | Configure Better Auth `modelName` to `users`/`sessions`; add `accounts`, `verifications`, and `jwks`. |
| Route search | DB doc stores only `routes.stops` | Add generated `routes.pairs[]` for indexed origin→destination lookups. |
| Payment fields | DB doc lists `transactionId` and `gatewayResponse` | `payments.transactionId` stores SSLCommerz `tran_id` (text uses `tranId` as shorthand); add `valId`, `bankTranId`, `rawValidation`, `active`, and `leaseUntil`. |
| Payment initiation path | `docs/api-specification.md` originally used `POST /api/v1/payments/initiate` | Canonical `POST /api/payments/checkout` (aliased at `/api/v1/payments/checkout`), IPN at `POST /api/payments/ipn`, status at `GET /api/payments/:id/status`. The unversioned payment prefix keeps the configured gateway callback stable. |
| IPN verification | `docs/api-specification.md` originally said verified via hash/signature | Hash is optional defense-in-depth; the SSLCommerz Order Validation API is mandatory. |
| Reconcile endpoint | The original API spec had no reconciliation route | The current spec documents `POST /api/v1/bookings/:id/reconcile-payment` (owner/admin), which queries SSLCommerz server-side and runs the same finalization service as the IPN. |
| Booking hold path | The original API had a `/holds` resource and `POST /bookings` | MVP uses `POST /bookings` as the atomic hold+create path. Holds are booking-scoped; `DELETE /api/v1/bookings/:id/hold` releases one. `/holds` is not part of v1. |
| Expiry job | BR21 says a sweeper every 30 s | Lazy expiry is authoritative. A 30 s sweep needs an external scheduler; Vercel Cron is 1/min (Pro) or 1/day (Hobby). |
| Express runtime | Earlier draft allowed `app.listen` or a serverless wrapper ambiguously | `index.js` exports the app by default; `app.listen` is local-only (`!process.env.VERCEL`). |

---

## 11. Open verification items

These must be verified in the sandbox before the corresponding implementation stage is considered done:

1. **Duplicate `tran_id` on retry** — confirm whether SSLCommerz accepts re-initiation with the same PNR after a failed/cancelled attempt. If not, enable the `PNR-R<n>` fallback and verify IPN mapping.
2. **Better Auth Mongo adapter IDs** — confirm `generateId: false` (or equivalent) yields `ObjectId` `_id` values and that `modelName` maps `users`/`sessions` correctly in the installed version.
3. **Next rewrite + cookies** — verify `Set-Cookie` from Better Auth survives the Next rewrite in production/preview and that `trustedOrigins`/`baseURL` match the public app origin.
4. **JWKS cold start** — verify the 2 s JWKS timeout and session fallback path under a cold Vercel Function.
5. **Cron plan** — choose Vercel Pro 1-minute cron or an external 30-second scheduler; document the choice in the deployment README.
6. **Segment fare** — confirm distance-prorated segment fares with product; otherwise set the factor to 1.
7. **Refund API** — confirm sandbox refund access and that the production public IP is registered with SSLCommerz.
8. **PDF bundle size** — verify the chosen PDF library keeps the server function under 250 MB and works in the Vercel Node runtime.
9. **Gateway return cookies** — verify whether the SSLCommerz return is a GET or cross-site POST and that the Better Auth cookie attributes (`SameSite=None; Secure` in production) survive it; otherwise fall back to a public “sign in to view” return page.

---

## 12. Related documents

- `docs/PRD.md` — product scope and acceptance criteria.
- `docs/business-rules.md` — BR1–BR39.
- `docs/database-design.md` — collections and indexes (apply the corrections in §10).
- `docs/seat-allocation.md` — concurrency intent (apply the correction in §6.3).
- `docs/api-specification.md` — REST contract and permission matrix.
- `docs/ui-ux.md` — screens and states.
- `AGENTS.md` — stack and local MongoDB rules.
