# REST API Specification — Railway Express Tickets

Status: authoritative HTTP contract. It is consistent with `docs/database-design.md` (collections, statuses, indexes), `docs/architecture.md` (modules, auth, SSLCommerz flow) and `docs/business-rules.md` (BR1–BR39). It supersedes the earlier draft that used custom `/auth/*` endpoints, a `/holds` resource, `/payments/initiate`, and hash-only IPN validation.

Every write goes through the Express API. The Next.js client never touches MongoDB and never sees gateway credentials.

---

## 1. Base URLs and environments

| Environment | Public app origin | API origin | Notes |
|---|---|---|---|
| Local | `http://localhost:3000` | `http://localhost:4000` | Next rewrites `/api/*` to the API |
| Preview | `https://<preview>.vercel.app` | `https://<preview-api>.vercel.app` | Sandbox payments only |
| Production | `https://app.example.com` | `https://api.example.com` | Live payments only after go-live checklist |

Rules:

- The browser calls the **same origin** (`https://app.example.com/api/...`); the Next.js rewrite proxies `/api/auth/*` and `/api/v1/*` to the API. This keeps Better Auth cookies first-party.
- SSLCommerz IPN calls the API domain directly: `https://api.example.com/api/payments/ipn`. It must never depend on a browser session or a Next.js redirect.
- Gateway `success_url`, `fail_url`, and `cancel_url` are **frontend** routes, never API routes.
- Credentials (`SSLCOMMERZ_STORE_ID`, `SSLCOMMERZ_STORE_PASSWORD`) exist only in the server environment. They never appear in a response, a log line, or a `NEXT_PUBLIC_*` variable.

## 2. Versioning and payment route aliasing

| Surface | Canonical path | Alias | Rationale |
|---|---|---|---|
| Application resources | `/api/v1/...` | — | Versioned domain API |
| Payments | `/api/payments/...` | `/api/v1/payments/...` | The IPN URL must stay stable across API versions and is configured in the SSLCommerz merchant panel |
| Better Auth | `/api/auth/...` | — | Owned by Better Auth, mounted before `express.json()` |

Both payment prefixes resolve to the same handlers and the same response bodies. New API versions may change `/api/v1`, but `/api/payments/checkout`, `/api/payments/ipn`, and `/api/payments/:id/status` remain stable.

Deprecation policy: a versioned route is marked `Deprecation` and `Sunset` response headers at least 90 days before removal; unversioned payment routes are never removed while a configured gateway callback points at them.

## 3. Request conventions

| Topic | Rule |
|---|---|
| Content type | `application/json; charset=utf-8` for application routes; `application/x-www-form-urlencoded` for the IPN only |
| Body limits | JSON 1 MB; IPN form 64 KB |
| Field naming | `camelCase` in JSON; enum **values** are lowercase `snake_case` |
| Unknown fields | Rejected (`400 VALIDATION_ERROR`); schemas are strict, so a typo never silently changes behaviour |
| IDs | 24-character lowercase hex ObjectId strings |
| PNR | 8 uppercase Crockford base32 characters, `^[0-9A-HJKMNP-TV-Z]{8}$` |
| Money | **Decimal string** with exactly 2 decimals, e.g. `"1250.00"`. JSON numbers are rejected for money fields. Never float. |
| Currency | ISO 4217; `"BDT"` only in v1 |
| Timestamps | ISO 8601 UTC with milliseconds and `Z`, e.g. `"2026-12-04T09:30:00.000Z"` |
| Date parameters | `YYYY-MM-DD`, interpreted as the Dhaka (UTC+6) service date |
| Boolean query values | `true` / `false` only |
| Null | Explicit `null` clears an optional field only where documented; otherwise `null` is a validation error |
| Strings | Trimmed; empty string is treated as missing unless documented otherwise |

### 3.1 Request headers

| Header | Required | Purpose |
|---|---|---|
| `Authorization: Bearer <JWT>` | Authenticated routes | Better Auth JWT, EdDSA, 15-minute expiry, verified with JWKS |
| `Idempotency-Key` | `POST /api/v1/bookings`, `POST /api/payments/checkout` | Client-generated opaque string, 8–64 chars, `^[A-Za-z0-9._:-]+$` |
| `X-Request-Id` | Optional | Client correlation id; echoed; generated if absent |
| `If-Match` | Optional on admin `PATCH` | Optimistic concurrency against the resource `version` (e.g. `"3"`) |
| `Accept` | Optional | `application/json` (default) or `application/pdf` for ticket download |

`Idempotency-Key` is scoped per authenticated user. Two users may use the same key. A replay with the same key and the same canonical payload returns the original result; a replay with a different payload returns `409 IDEMPOTENCY_KEY_REUSED`.

### 3.2 Pagination, filtering, sorting

- `page` — 1-based integer, default `1`, max `10000`.
- `limit` — integer 1–100, default `20`.
- Responses include `meta: { page, limit, total, totalPages, hasNext }`.
- Filters are exact unless documented as prefix/substring; invalid enum values are `400 VALIDATION_ERROR`.
- Sorting is fixed per endpoint; no arbitrary `sort` parameter in v1 (prevents unindexed scans).

## 4. Response conventions

### 4.1 Success envelope

```json
{
  "data": {},
  "meta": { "requestId": "req_01J..." }
}
```

Paginated lists add `page`, `limit`, `total`, `totalPages`, `hasNext` to `meta`.

`204 No Content` responses have no body.

### 4.2 Error envelope

```json
{
  "error": {
    "code": "SEAT_UNAVAILABLE",
    "message": "One or more selected seats are no longer available for this segment.",
    "details": [
      { "path": "seats[1].seatId", "code": "seat_taken", "message": "Seat is held by another booking." }
    ],
    "requestId": "req_01J...",
    "retryable": false
  }
}
```

| Field | Type | Notes |
|---|---|---|
| `code` | string | Stable machine-readable code from §16; never localized |
| `message` | string | Human-readable English; the UI may replace it |
| `details` | array | Field-level validation issues; empty when not applicable |
| `requestId` | string | Correlates with server logs; safe to show in support |
| `retryable` | boolean | True only when a safe retry is expected to succeed (e.g. `503`, `429`) |

Better Auth routes (`/api/auth/*`) return Better Auth's own error shape (`{ code, message }`), not this envelope. The client maps them; see §5.

### 4.3 HTTP status usage

| Status | Used for |
|---|---|
| `200` | Successful read, state transition, or idempotent replay |
| `201` | Resource created (booking, catalog entity) |
| `202` | Accepted asynchronous work (schedule cancellation fan-out) |
| `204` | Deleted or released with no body |
| `400` | Malformed JSON, unknown field, bad enum, invalid segment, invalid store |
| `401` | Missing, expired, or invalid JWT |
| `403` | Authenticated but not the owner and not an authorized admin |
| `404` | Resource not found, or the requester may not know it exists |
| `409` | State conflict, uniqueness conflict, or idempotency conflict |
| `413` | Body too large |
| `415` | Wrong content type (JSON route receiving a form, or vice versa) |
| `422` | Semantically valid but rejected (passenger rules, fare mismatch, amount too small) |
| `429` | Rate limited |
| `500` | Unexpected server fault |
| `502` | Gateway/protocol error |
| `503` | Dependency unavailable or retryable infrastructure state |
| `504` | Gateway timeout |

## 5. Authentication and authorization

### 5.1 Auth model

- **Better Auth** owns identity: `/api/auth/*` on the API origin, mounted before `express.json()`.
- The browser signs in with `authClient`; the API returns a short-lived **JWT** from `GET /api/auth/token`.
- The frontend sends `Authorization: Bearer <JWT>` on every application request.
- The API verifies the JWT with `jose` against `/api/auth/jwks` (cached; refreshed on unknown `kid`).
- If JWKS is unavailable, the verifier falls back to `auth.api.getSession()` against the `sessions` collection. This fallback is server-side only and never trusts a client-supplied role.
- The JWT payload includes `sub` (user id), `email`, and `role`. For **admin mutations**, the server re-reads `users.role` and rejects a stale claim (`403 ROLE_CHANGED`).

### 5.2 Role model

| Role | Capabilities |
|---|---|
| `passenger` | Search, book, pay, view/cancel own bookings, download own ticket |
| `operator` | Validate tickets by PNR; read-only |
| `admin` | Catalog, schedules, bookings, payments, refunds, reports, users, audit |

Role is server-owned. It is never accepted from registration or profile update input. The first admin is provisioned by seed/migration, not by an API call.

### 5.3 Ownership rules

| Resource | Owner field | Non-owner access |
|---|---|---|
| Booking | `bookings.userId` | Admin only |
| Payment | `payments.userId` and the parent booking | Admin only |
| Ticket | Parent booking owner | Admin; Operator via PNR validation only |
| Seat hold | Parent booking owner | Admin (release/override) |

A non-owner receives `404 NOT_FOUND` (not `403`) for read endpoints where revealing existence would leak data. Write endpoints use `403 FORBIDDEN` once the caller is authenticated and the resource is already visible to them.

### 5.4 CSRF and CORS

- Application routes authenticate with a Bearer token, never with a cookie, so they are not CSRF-sensitive.
- Better Auth routes use cookies; they are same-origin through the Next rewrite in production.
- The API sends no wildcard CORS headers. The only allowed origin is the app origin.
- The IPN route is unauthenticated by design and accepts only form-encoded bodies; it must never accept JSON or cookies as proof of identity.

## 6. Rate limits

Limits are per authenticated user, or per IP for public/IPN routes. Exceeding a limit returns `429 RATE_LIMITED` with `Retry-After`.

| Route group | Limit |
|---|---|
| `POST /api/auth/sign-in/email` | 10 per 15 min per IP + email |
| `POST /api/auth/sign-up/email` | 5 per hour per IP |
| `GET /api/v1/schedules` | 60 per minute |
| `GET /api/v1/schedules/:id/seats` | 120 per minute |
| `POST /api/v1/bookings` | 10 per minute |
| `POST /api/payments/checkout` | 5 per minute |
| `GET /api/payments/:id/status` | 120 per minute |
| `POST /api/v1/bookings/:id/reconcile-payment` | 3 per minute per booking |
| `POST /api/v1/bookings/:id/cancel` | 5 per minute |
| `POST /api/payments/ipn` | 300 per minute per IP (gateway bursts) |
| Admin mutations | 60 per minute |

Rate limiting is best-effort and never replaces the database guards (unique indexes, conditional updates).

## 7. Idempotency

| Endpoint | Mechanism | Replay result |
|---|---|---|
| `POST /api/v1/bookings` | Unique `(userId, idempotencyKey)` on `bookings` + payload hash | Same payload → `200` with the original booking, `meta.idempotentReplay: true`; different payload → `409 IDEMPOTENCY_KEY_REUSED` |
| `POST /api/payments/checkout` | Unique `(userId, idempotencyKey)` on `payments` + one `active` attempt per booking | Same payload → `200` with the same `paymentId` and `gatewayUrl`; different payload → `409` |
| `POST /api/v1/bookings/:id/cancel` | Conditional `status` transition | Repeated cancel → `200` with the current state, no second refund |
| `POST /api/payments/ipn` | Unique `transactionId`, conditional status updates, unique `dedupeKey` events | Duplicate → `200`, no side effects |
| `POST /api/v1/bookings/:id/reconcile-payment` | Same finalization service and guards as the IPN | Safe to call repeatedly |
| Refund trigger | Unique `refunds.paymentId` + deterministic `refundTranId` | Repeated trigger returns the existing refund |

An idempotent replay is a success, not an error. Only a key reused with a *different* payload is an error. Idempotency keys are retained with the booking/payment row and never recycled.

## 8. Endpoint index

Auth column: `public` = no token; `passenger` = any authenticated non-admin role unless noted; `owner` = resource owner; `admin`; `operator`; `gateway` = unauthenticated but only meaningful to SSLCommerz.

| Method | Path | Auth | Idempotent | Purpose |
|---|---|---|---|---|
| POST | `/api/auth/sign-up/email` | public | no | Register |
| POST | `/api/auth/sign-in/email` | public | no | Sign in |
| POST | `/api/auth/sign-out` | session | yes | Sign out |
| GET | `/api/auth/get-session` | session | yes | Session lookup |
| GET | `/api/auth/token` | session | yes | Mint API JWT |
| GET | `/api/auth/jwks` | public | yes | JWKS for verifiers |
| GET | `/api/v1/me` | passenger | yes | Current profile and role |
| GET | `/api/v1/stations` | public | yes | Station search |
| GET | `/api/v1/schedules` | public | yes | Train search |
| GET | `/api/v1/schedules/:id` | public | yes | Schedule detail |
| GET | `/api/v1/schedules/:id/seats` | public | yes | Seat availability |
| POST | `/api/v1/bookings` | passenger | **required** | Create booking + acquire seat holds |
| DELETE | `/api/v1/bookings/:id/hold` | owner | yes | Release a held booking |
| GET | `/api/v1/bookings` | passenger | yes | List own bookings |
| GET | `/api/v1/bookings/:id` | owner/admin | yes | Booking detail |
| POST | `/api/v1/bookings/:id/cancel` | owner/admin | yes | Cancel and queue refund |
| POST | `/api/v1/bookings/:id/reconcile-payment` | owner/admin | yes | Server-side payment reconciliation |
| GET | `/api/v1/bookings/:id/ticket` | owner/admin | yes | Ticket PDF |
| POST | `/api/payments/checkout` | owner | **required** | Create SSLCommerz session |
| POST | `/api/payments/ipn` | gateway | yes | SSLCommerz IPN |
| GET | `/api/payments/:id/status` | owner/admin | yes | Payment + booking status |
| GET | `/api/v1/tickets/validate/:pnr` | operator/admin | yes | Ticket validation |
| POST | `/api/v1/admin/stations` | admin | no | Create station |
| PATCH | `/api/v1/admin/stations/:id` | admin | yes | Update station |
| DELETE | `/api/v1/admin/stations/:id` | admin | yes | Retire station |
| POST | `/api/v1/admin/trains` | admin | no | Create train |
| PATCH | `/api/v1/admin/trains/:id` | admin | yes | Update train |
| DELETE | `/api/v1/admin/trains/:id` | admin | yes | Retire train |
| POST | `/api/v1/admin/trains/:id/coaches` | admin | no | Add coach + seats |
| PATCH | `/api/v1/admin/coaches/:id` | admin | yes | Update coach |
| DELETE | `/api/v1/admin/coaches/:id` | admin | yes | Retire coach |
| POST | `/api/v1/admin/routes` | admin | no | Create route |
| PATCH | `/api/v1/admin/routes/:id` | admin | yes | Update route |
| POST | `/api/v1/admin/schedules` | admin | no | Create draft schedule |
| PATCH | `/api/v1/admin/schedules/:id` | admin | yes | Update schedule |
| POST | `/api/v1/admin/schedules/:id/publish` | admin | yes | Open sales + seed inventory |
| POST | `/api/v1/admin/schedules/:id/cancel` | admin | yes | Cancel schedule + refunds |
| POST | `/api/v1/admin/schedules/:id/repair-inventory` | admin | yes | Recreate missing inventory docs |
| GET | `/api/v1/admin/bookings` | admin | yes | List bookings |
| GET | `/api/v1/admin/payments` | admin | yes | List payments |
| POST | `/api/v1/admin/payments/:id/refund` | admin | yes | Refund a captured payment |
| GET | `/api/v1/admin/refunds` | admin | yes | List refunds |
| GET | `/api/v1/admin/reports/revenue` | admin | yes | Revenue report |
| GET | `/api/v1/admin/reports/occupancy` | admin | yes | Occupancy report |
| GET | `/api/v1/admin/users` | admin | yes | List users |
| PATCH | `/api/v1/admin/users/:id/role` | admin | yes | Change role |
| GET | `/api/v1/admin/audit-logs` | admin | yes | Audit trail |
| GET | `/health` | public | yes | Liveness + Mongo ping |

`/api/v1/holds` is **not** part of the v1 contract. Seat holds are booking-scoped (§11). A client calling it receives `404 NOT_FOUND`.

## 9. Authentication endpoints

Better Auth owns these routes. They are mounted at `/api/auth/*` **before** `express.json()` and return Better Auth's `{ code, message }` error shape. The application never re-implements them.

### 9.1 POST /api/auth/sign-up/email

- Auth: public.
- Body:

| Field | Type | Required | Validation |
|---|---|---|---|
| `name` | string | yes | 1–120 chars, trimmed |
| `email` | string | yes | RFC 5322, lowercased |
| `password` | string | yes | 8–128 chars |
| `image` | string | no | HTTPS URL |
| `callbackURL` | string | no | Must be an allowlisted app URL |

```json
{ "name": "Rahim Uddin", "email": "rahim@example.com", "password": "correct-horse-battery" }
```

- Response `200`: Better Auth `{ "token": "<session token>", "user": { "id", "name", "email", "emailVerified", "image", "role", "createdAt", "updatedAt" } }` plus `Set-Cookie`.
- `role` is always `passenger`; any client-supplied `role` is ignored by `input: false` and rejected by strict validation.
- Errors: `422 USER_ALREADY_EXISTS` (default config), `400 INVALID_EMAIL`, `422 PASSWORD_TOO_SHORT`, `429 RATE_LIMITED`.

### 9.2 POST /api/auth/sign-in/email

- Auth: public.
- Body: `{ "email": string, "password": string, "rememberMe"?: boolean }`.
- Response `200`: `{ "redirect": false, "token": "<session token>", "url": null, "user": {...} }` plus `Set-Cookie`.
- Errors: `401 INVALID_EMAIL_OR_PASSWORD` (identical message for unknown email and wrong password), `403 EMAIL_NOT_VERIFIED` when verification is enforced, `429 RATE_LIMITED`.

### 9.3 POST /api/auth/sign-out

- Auth: session cookie.
- Response `200`: `{ "success": true }`; the session row is deleted.
- Errors: `401 UNAUTHENTICATED`.

### 9.4 GET /api/auth/get-session

- Auth: session cookie (optional).
- Response `200`: `{ "session": {...}, "user": {...} } | null`.
- Used by the Next.js server and by the `sessions`-collection fallback; not a substitute for the Bearer token on application routes.

### 9.5 GET /api/auth/token

- Auth: session cookie.
- Response `200`: `{ "token": "<JWT>" }`.
- The JWT is EdDSA-signed, expires in 15 minutes, and carries `sub`, `email`, `role`, `iss`, `aud`.
- The client caches it in memory only; it is never written to `localStorage`.

### 9.6 GET /api/auth/jwks

- Auth: public.
- Response `200`: `{ "keys": [{ "kty": "OKP", "crv": "Ed25519", "x": "...", "kid": "..." }] }`.
- Cached by verifiers; refetched when an unknown `kid` appears. Never includes private key material.

### 9.7 GET /api/v1/me

- Auth: passenger.
- Response `200`:

```json
{
  "data": {
    "id": "6650f1c2a4b7e93d2c8f1a01",
    "name": "Rahim Uddin",
    "email": "rahim@example.com",
    "emailVerified": true,
    "role": "passenger",
    "createdAt": "2026-11-30T08:12:44.000Z"
  },
  "meta": { "requestId": "req_01J..." }
}
```

- `role` is read from `users`, not from the token, so a role change is visible immediately.
- Errors: `401 UNAUTHENTICATED`.

## 10. Stations, search, and availability

### 10.1 GET /api/v1/stations

- Auth: public.
- Query:

| Param | Type | Default | Validation |
|---|---|---|---|
| `q` | string | — | 1–60 chars; case-insensitive prefix/substring on `name`, `city`, `code` |
| `active` | boolean | `true` | — |
| `limit` | int | `20` | 1–100 |

- Response `200`:

```json
{
  "data": [
    { "id": "6650f1c2a4b7e93d2c8f1a10", "code": "DAC", "name": "Kamalapur", "city": "Dhaka", "active": true }
  ],
  "meta": { "requestId": "req_01J...", "total": 1 }
}
```

- Errors: `400 VALIDATION_ERROR`.

### 10.2 GET /api/v1/schedules

Train search across published, bookable schedules.

- Auth: public.
- Query:

| Param | Type | Required | Validation |
|---|---|---|---|
| `origin` | string | yes | 3–5 uppercase station code |
| `destination` | string | yes | 3–5 uppercase station code; must differ from `origin` |
| `date` | string | yes | `YYYY-MM-DD`, today or later in Dhaka time |
| `class` | enum | no | `general`, `sleeper`, `ac`, `business`; keeps only schedules with available seats in that class |
| `passengers` | int | no | 1–6; keeps schedules with at least that many available seats in the chosen class (or in any single class) |
| `sort` | enum | no | `departureAsc` (default), `departureDesc`, `durationAsc`, `fareAsc`, `fareDesc`; fare sorts use the selected class fare, else the cheapest class with availability |
| `page` | int | no | default 1 |
| `limit` | int | no | default 20, max 50 |

- Server behaviour: resolve the station pair through `routes.pairs`, join `schedules` with `status: "scheduled"` and a future `departureTime` on that Dhaka service date, exclude retired trains/routes, and compute availability from `seat_inventory` for `[fromIdx, toIdx)` at request time. Filters and sorting are applied before pagination, so `meta.total` counts filtered results.
- Each result's `departureTime`/`arrivalTime`/`durationMin` describe the requested segment (origin departure offset → destination arrival offset), `route.distanceKm` is the segment distance, and `seatTotals` counts seeded inventory documents per class alongside the available-seat `availability` counts.
- Response `200`:

```json
{
  "data": [
    {
      "id": "6650f1c2a4b7e93d2c8f1b20",
      "train": { "id": "6650f1c2a4b7e93d2c8f1b01", "number": "701", "name": "Subarna Express" },
      "route": {
        "id": "6650f1c2a4b7e93d2c8f1b10",
        "name": "Dhaka–Chattogram",
        "origin": { "code": "DAC", "name": "Kamalapur", "city": "Dhaka" },
        "destination": { "code": "CTG", "name": "Chattogram", "city": "Chattogram" },
        "fromIdx": 0,
        "toIdx": 3
      },
      "date": "2026-12-10",
      "departureTime": "2026-12-10T06:00:00.000Z",
      "arrivalTime": "2026-12-10T11:20:00.000Z",
      "durationMin": 320,
      "status": "scheduled",
      "fareByClass": { "general": "300.00", "sleeper": "500.00", "ac": "800.00", "business": "1200.00" },
      "availability": { "general": 42, "sleeper": 18, "ac": 9, "business": 4 }
    }
  ],
  "meta": { "requestId": "req_01J...", "page": 1, "limit": 20, "total": 1, "totalPages": 1, "hasNext": false }
}
```

- `availability` is advisory and may change before booking; the authoritative check happens in `POST /api/v1/bookings`.
- Errors: `400 INVALID_ROUTE` (unknown pair or `origin === destination`), `400 INVALID_DATE`, `400 VALIDATION_ERROR`.

### 10.3 GET /api/v1/schedules/:id

- Auth: public.
- Response `200`: full schedule with ordered stops, coach summary, and fares.

```json
{
  "data": {
    "id": "6650f1c2a4b7e93d2c8f1b20",
    "status": "scheduled",
    "date": "2026-12-10",
    "departureTime": "2026-12-10T06:00:00.000Z",
    "arrivalTime": "2026-12-10T11:20:00.000Z",
    "train": { "id": "...", "number": "701", "name": "Subarna Express", "operator": "Bangladesh Railway" },
    "route": {
      "id": "...",
      "name": "Dhaka–Chattogram",
      "stops": [
        { "idx": 0, "station": { "code": "DAC", "name": "Kamalapur" }, "arrivalOffsetMin": 0, "departureOffsetMin": 0, "distanceKm": "0.00" },
        { "idx": 1, "station": { "code": "CUM", "name": "Cumilla" }, "arrivalOffsetMin": 150, "departureOffsetMin": 155, "distanceKm": "105.00" },
        { "idx": 3, "station": { "code": "CTG", "name": "Chattogram" }, "arrivalOffsetMin": 320, "departureOffsetMin": 320, "distanceKm": "320.00" }
      ]
    },
    "fareByClass": { "general": "300.00", "sleeper": "500.00", "ac": "800.00", "business": "1200.00" },
    "currency": "BDT",
    "coaches": [
      { "id": "...", "code": "S1", "class": "sleeper", "seatCount": 40, "active": true }
    ]
  },
  "meta": { "requestId": "req_01J..." }
}
```

- The route also carries `totalDistanceKm`; stops carry `stationId` plus a `station` summary `{ id, code, name, city }` (or `null`); each coach carries its `layout`. `durationMin` is the full origin-departure to destination-arrival span.
- Errors: `404 NOT_FOUND` (unknown or retired train/route), `400 VALIDATION_ERROR` (bad ObjectId).

### 10.4 GET /api/v1/schedules/:id/seats

- Auth: public.
- Query:

| Param | Type | Required | Validation |
|---|---|---|---|
| `fromIdx` | int | yes | `0 <= fromIdx < stops.length - 1` |
| `toIdx` | int | yes | `fromIdx < toIdx <= stops.length - 1` |
| `class` | enum | no | filters coaches |

- Response `200`:

```json
{
  "data": {
    "scheduleId": "6650f1c2a4b7e93d2c8f1b20",
    "fromIdx": 0,
    "toIdx": 3,
    "asOf": "2026-12-04T09:30:00.000Z",
    "holdTtlSeconds": 600,
    "coaches": [
      {
        "id": "...",
        "code": "S1",
        "class": "sleeper",
        "seats": [
          { "id": "...", "number": "12", "position": { "row": 3, "column": 2 }, "status": "available", "fare": "500.00" },
          { "id": "...", "number": "13", "position": { "row": 3, "column": 3 }, "status": "held", "fare": "500.00" },
          { "id": "...", "number": "14", "position": { "row": 3, "column": 4 }, "status": "booked", "fare": "500.00" }
        ]
      }
    ],
    "availability": { "sleeper": 18 }
  },
  "meta": { "requestId": "req_01J..." }
}
```

- `status` is derived for the requested segment: `available` = no overlapping unexpired interval; `held` = a live hold overlaps; `booked` = a confirmed interval overlaps.
- Expired holds are ignored immediately (`heldUntil <= now`), even before the sweeper removes them.
- Each coach also carries its `layout` so clients can render the grid. If any expected `seat_inventory` document is missing, the endpoint returns `503 INVENTORY_NOT_SEEDED` (repair via the admin publish/repair endpoints) rather than guessing availability.
- Cache: `Cache-Control: public, max-age=5` for anonymous requests; `private, no-store` when the request carries an `Authorization` header.
- Errors: `400 INVALID_SEGMENT`, `404 NOT_FOUND`, `409 SCHEDULE_NOT_BOOKABLE` (status not `scheduled`, or already departed), `503 INVENTORY_NOT_SEEDED`.

## 11. Seat holds

A hold is the **`held` state of a booking**, not a separate resource. This is deliberate: the database design stores holds as intervals inside `seat_inventory`, and a standalone hold document would create a second source of truth and a double-booking window (see `docs/database-design.md` §7.6).

| Operation | Endpoint | Notes |
|---|---|---|
| Acquire | `POST /api/v1/bookings` | Atomic: seats + booking + quota + events in one transaction |
| Inspect | `GET /api/v1/bookings/:id` | Returns `holdExpiresAt` and `holdSecondsRemaining` |
| Release | `DELETE /api/v1/bookings/:id/hold` | Only while `status = "held"` |
| Expire | automatic | Lazy evaluation at read/confirm time; the sweeper is cleanup only |

### 11.1 Hold semantics

- TTL is 10 minutes from booking creation; `bookings.holdExpiresAt` and every `seat_inventory.intervals[].heldUntil` are written from the same timestamp.
- A user may have at most one active hold (BR13); the partial unique index on `bookings.userId` where `status: "held"` enforces it.
- A held booking reserves the exact segment `[fromIdx, toIdx)` per seat. Other segments of the same seat remain sellable.
- A hold does not guarantee payment success. If payment validates after `holdExpiresAt`, the booking is not revived; see §13.3.
- Expiry is authoritative even when no cron runs: every read ignores intervals with `heldUntil <= now`, and confirmation requires `holdExpiresAt > now`.

### 11.2 DELETE /api/v1/bookings/:id/hold

- Auth: owner, or admin override.
- Body: none.
- Behaviour: conditionally transitions `held → cancelled` with `cancellation.reason = "hold_released"`, pulls the seat intervals, decrements `booking_quotas.heldCount`, and writes a `booking_events` row — all in one transaction.
- Response `200`:

```json
{
  "data": {
    "bookingId": "6650f1c2a4b7e93d2c8f2c30",
    "status": "cancelled",
    "paymentStatus": "pending",
    "releasedSeatIds": ["6650f1c2a4b7e93d2c8f1c01"],
    "releasedAt": "2026-12-04T09:35:00.000Z"
  },
  "meta": { "requestId": "req_01J..." }
}
```

- Idempotent: repeating the call after release returns `200` with the current state and an empty `releasedSeatIds`.
- Errors: `401 UNAUTHENTICATED`, `403 FORBIDDEN`, `404 NOT_FOUND`, `409 BOOKING_NOT_HELD` (booking is already confirmed; use cancellation instead), `409 BOOKING_EXPIRED`.

### 11.3 Expire-holds sweeper

`POST /internal/jobs/expire-holds?limit=<1-500, default 100>` — cleanup only; lazy expiry on every read/confirm path is authoritative (BR21). Auth: `Authorization: Bearer ${CRON_SECRET}` (timing-safe compare). Returns `200 { scanned, expired, at }` after running the same idempotent `expireBooking` routine in bounded batches; a lost race is a no-op. Returns `401` for a missing/wrong secret and `503 SERVICE_UNAVAILABLE` when `CRON_SECRET` is unset. Intended caller: Vercel Cron (deploy config) or an external scheduler; no user session is accepted.

## 12. Bookings

### 12.1 Booking object

Returned by booking endpoints unless a subset is documented.

| Field | Type | Notes |
|---|---|---|
| `id` | string | ObjectId |
| `pnr` | string | 8 chars; also the first payment `transactionId` |
| `status` | enum | `held`, `confirmed`, `cancelled`, `expired` |
| `paymentStatus` | enum | `pending`, `paid`, `refund_pending`, `refunded`, `partially_refunded` |
| `scheduleId` | string | |
| `journey` | object | Immutable snapshot: train number/name, origin/destination, departure/arrival, class |
| `fromIdx` / `toIdx` | int | Segment |
| `seats` | array | `{ seatId, coachCode, seatNumber, class, fare }` in passenger order |
| `passengers` | array | `{ passengerId, name, age, gender, idType, idNumberMasked, seatId, fare }` |
| `contact` | object | `{ name, email, phone }` |
| `fareBreakdown` | object | `{ subtotal, taxRate, taxAmount, discount, total }`, all money as strings |
| `totalFare` | string | Source of truth for the payment amount |
| `currency` | string | `BDT` |
| `holdExpiresAt` | string \| null | Set while `held` |
| `holdSecondsRemaining` | int \| null | Server-computed; never trust the client clock |
| `activePaymentId` | string \| null | Latest attempt |
| `successfulPaymentId` | string \| null | The confirming attempt |
| `confirmedAt` / `paidAt` / `cancelledAt` | string \| null | |
| `cancellation` | object \| null | `{ reason, requestedBy, refundPolicy, refundAmount }` |
| `ticketAvailable` | boolean | True when a PDF can be downloaded |
| `version` | int | Optimistic concurrency |
| `createdAt` / `updatedAt` | string | |

`idNumber` is always returned masked (for example `******7890`). Full identity numbers are never returned by any endpoint, including admin, unless a dedicated audited support flow is added later.

### 12.2 POST /api/v1/bookings

Creates a booking **and** acquires the seat holds atomically. This is the only hold-acquisition path in v1.

- Auth: passenger.
- Headers: `Idempotency-Key` required.
- Body:

| Field | Type | Required | Validation |
|---|---|---|---|
| `scheduleId` | string | yes | Existing, `scheduled`, departure in the future |
| `fromIdx` | int | yes | `0 <= fromIdx < toIdx <= stops.length - 1` |
| `toIdx` | int | yes | |
| `seats` | array of string | yes | 1–6 distinct seat ObjectIds; all on this schedule; same class |
| `passengers` | array | yes | Length must equal `seats.length`; `passengers[i]` is assigned `seats[i]` |
| `passengers[].name` | string | yes | 1–120 |
| `passengers[].age` | int | yes | 0–120 |
| `passengers[].gender` | enum | yes | `male`, `female`, `other` |
| `passengers[].idType` | enum | yes | `nid`, `passport`, `birth_registration` |
| `passengers[].idNumber` | string | yes | 4–30 alphanumerics; PII, never logged |
| `contact` | object | yes | `{ name, email, phone }`; email valid; phone `^\+?[0-9]{10,15}$` |
| `couponCode` | string | no | 1–32 uppercase; validated server-side |

```json
{
  "scheduleId": "6650f1c2a4b7e93d2c8f1b20",
  "fromIdx": 0,
  "toIdx": 3,
  "seats": ["6650f1c2a4b7e93d2c8f1c01", "6650f1c2a4b7e93d2c8f1c02"],
  "passengers": [
    { "name": "Rahim Uddin", "age": 34, "gender": "male", "idType": "nid", "idNumber": "1990012345678" },
    { "name": "Ayesha Begum", "age": 29, "gender": "female", "idType": "nid", "idNumber": "1995012345678" }
  ],
  "contact": { "name": "Rahim Uddin", "email": "rahim@example.com", "phone": "+8801712345678" },
  "couponCode": "EID2026"
}
```

- Server behaviour:
  1. Look up `(userId, Idempotency-Key)` before acquiring seats; return a replay if found.
  2. Validate schedule, segment, seats, class, passenger count, and coupon.
  3. Compute fares and total from `schedules.fareByClass` — never from the client.
  4. Open a transaction: acquire each seat interval (sorted by `seatId` to reduce write conflicts), enforce the quota, insert the booking with a generated PNR, write `booking_events`, and commit.
  5. On `E11000` for `pnr`, regenerate and retry the whole transaction (max 5).
- Response `201`: the full Booking object (§12.1), abbreviated below (the example omits `journey` and `passengers`):

```json
{
  "data": {
    "id": "6650f1c2a4b7e93d2c8f2c30",
    "pnr": "7Q2M9XKD",
    "status": "held",
    "paymentStatus": "pending",
    "scheduleId": "6650f1c2a4b7e93d2c8f1b20",
    "fromIdx": 0,
    "toIdx": 3,
    "holdExpiresAt": "2026-12-04T09:40:00.000Z",
    "holdSecondsRemaining": 600,
    "seats": [
      { "seatId": "...c01", "coachCode": "S1", "seatNumber": "12", "class": "sleeper", "fare": "500.00" },
      { "seatId": "...c02", "coachCode": "S1", "seatNumber": "13", "class": "sleeper", "fare": "500.00" }
    ],
    "fareBreakdown": { "subtotal": "1000.00", "taxRate": "0.00", "taxAmount": "0.00", "discount": "0.00", "total": "1000.00" },
    "totalFare": "1000.00",
    "currency": "BDT",
    "createdAt": "2026-12-04T09:30:00.000Z"
  },
  "meta": { "requestId": "req_01J...", "idempotentReplay": false }
}
```

- Idempotent replay: `200` with the original booking and `meta.idempotentReplay: true`.
- Errors:

| Status | Code | When |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Bad body, bad segment, passenger count mismatch |
| 401 | `UNAUTHENTICATED` | Missing or invalid token |
| 404 | `SCHEDULE_NOT_FOUND` | Unknown schedule |
| 409 | `SCHEDULE_NOT_BOOKABLE` | Status not `scheduled`, departure passed, route retired |
| 409 | `SEAT_UNAVAILABLE` | Any requested seat interval is already held/confirmed |
| 409 | `ACTIVE_HOLD_EXISTS` | User already has a live hold (BR13) |
| 409 | `BOOKING_LIMIT_REACHED` | BR14 quota reached |
| 409 | `IDEMPOTENCY_KEY_REUSED` | Same key, different payload |
| 422 | `CLASS_MISMATCH` | Seats span more than one class |
| 422 | `INVALID_PASSENGER` | Passenger/identity rules violated |
| 422 | `COUPON_INVALID` | Unknown, expired, or not applicable coupon |
| 503 | `PNR_GENERATION_FAILED` | Collision retries exhausted |
| 503 | `INVENTORY_NOT_SEEDED` | A `seat_inventory` document is missing; retry after repair |

The response includes `details` naming the exact seat indexes that failed, so the UI can deselect them.

Stage notes: there is no coupon catalogue in v1, so any supplied `couponCode` is rejected with `422 COUPON_INVALID`. Passenger name/age/ID-number semantics map to `422 INVALID_PASSENGER`; structural failures stay `400 VALIDATION_ERROR`. Missing `seat_inventory` documents surface as `503 INVENTORY_NOT_SEEDED` (repair, then retry) rather than availability guesses. Foreign passengers receive `404 NOT_FOUND` on booking reads and writes (existence hiding, §5.3).

### 12.3 GET /api/v1/bookings

- Auth: passenger (own bookings) or admin (all, via `/api/v1/admin/bookings`).
- Query:

| Param | Type | Default | Validation |
|---|---|---|---|
| `status` | enum | — | `held`, `confirmed`, `cancelled`, `expired` |
| `paymentStatus` | enum | — | `pending`, `paid`, `refund_pending`, `refunded`, `partially_refunded` |
| `upcoming` | boolean | `false` | Only `departureTime > now` |
| `page` / `limit` | int | 1 / 20 | max limit 50 |

- Response `200`: `{ data: [BookingSummary], meta }`, newest first.
- `BookingSummary` = `id`, `pnr`, `status`, `paymentStatus`, `journey`, `totalFare`, `currency`, `holdExpiresAt`, `departureTime`, `createdAt`.
- Expired holds are returned as `status: "expired"` even if the sweeper has not yet persisted the transition; the read path applies the same lazy rule.
- Errors: `401 UNAUTHENTICATED`, `400 VALIDATION_ERROR`.

### 12.4 GET /api/v1/bookings/:id

- Auth: owner or admin.
- Response `200`: full Booking object, plus:

```json
{
  "data": {
    "id": "...",
    "payment": {
      "activePaymentId": "...",
      "successfulPaymentId": null,
      "lastAttemptStatus": "initiated",
      "attempts": 1
    },
    "actions": { "canPay": true, "canCancel": false, "canDownloadTicket": false, "canRetryPayment": true }
  },
  "meta": { "requestId": "req_01J..." }
}
```

- `actions` is computed server-side from status, owner, hold expiry, and schedule state. The client must not derive permissions itself. For a live held booking, `canPay`, `canCancel` (release path), and `canRetryPayment` are true; `canDownloadTicket` is true only when `confirmed`; a confirmed booking is cancellable only before its segment departure.
- Errors: `401 UNAUTHENTICATED`, `403 FORBIDDEN`, `404 NOT_FOUND`.

### 12.5 POST /api/v1/bookings/:id/cancel

- Auth: owner or admin. Admin cancellation of another user's booking requires a non-empty `reason`.
- Body:

```json
{ "reason": "Change of plans" }
```

| Field | Type | Required | Validation |
|---|---|---|---|
| `reason` | string | owner: no; admin: yes | 3–500 chars |
| `override` | boolean | admin only | Must be `true` to cancel another user's booking or to bypass the 24 h rule |
| `refundAmount` | string | admin only | Decimal string `>= 0`; cannot exceed the captured amount; requires `override: true` |

- Eligibility:
  - `held` → release, no refund, `paymentStatus` unchanged.
  - `confirmed` → refund per policy against `successfulPaymentId`. Passenger cancellation requires departure more than 24 h away for a full refund; 0–24 h yields 50%; after departure, `422 AFTER_DEPARTURE`. Admin override may force cancellation with an explicit `refundAmount`.
  - `cancelled` / `expired` → idempotent `200` with the existing state.
- Server behaviour (one transaction): conditional status update, terminally close any non-terminal payment attempt so a later IPN becomes `paid_after_expiry`, pull seat intervals, decrement quota, compute refund from `bookings.totalFare`, set `paymentStatus` to `refund_pending` (or `refunded` for a zero refund), upsert the `refunds` row and outbox job.
- Response `200`:

```json
{
  "data": {
    "id": "...",
    "status": "cancelled",
    "paymentStatus": "refund_pending",
    "cancelledAt": "2026-12-04T10:00:00.000Z",
    "refund": {
      "refundId": "...",
      "amount": "500.00",
      "currency": "BDT",
      "policy": "within_24h_50_percent",
      "status": "pending",
      "expectedBy": "2026-12-11T10:00:00.000Z"
    }
  },
  "meta": { "requestId": "req_01J..." }
}
```

- The refund is executed asynchronously by the outbox worker; this call never waits on the gateway. Until the payment stage ships, cancellation records the policy amount on the booking (`refund_pending`, or `refunded` for a zero refund) and preallocates `refundId`; the `refunds` row and outbox job are created by the payment stage.
- Errors: `401`, `403`, `404`, `409 NOT_CANCELLABLE` (the booking state does not permit cancellation), `422 AFTER_DEPARTURE`, `422 REFUND_EXCEEDS_CAPTURED`, `503 REFUND_QUEUE_UNAVAILABLE`.

### 12.6 POST /api/v1/bookings/:id/reconcile-payment

- Auth: owner or admin.
- Body: none.
- Purpose: recover a missed or late IPN. The server queries SSLCommerz by `transactionId`, validates through the Order Validation API, and runs the **same** finalization service as the IPN. It never trusts a browser redirect. Implemented query path: `GET /validator/api/merchantTransIDvalidationAPI.php?tran_id=…&store_id=…&store_passwd=…&v=1&format=json` (sandbox host `sandbox.sslcommerz.com`, live `securepay.sslcommerz.com`), preferring the `VALID`/`VALIDATED` entry of the returned `element[]`; the normalized result then goes through the same amount/currency/risk comparisons and finalization as IPN validation. For an expired/cancelled booking with a captured payment the query still runs, so a late capture finalizes as `paid_after_expiry` + refund instead of being invisible.
- Rate limit: 3 per minute per booking.
- Response `200`:

```json
{
  "data": {
    "bookingId": "...",
    "bookingStatus": "confirmed",
    "paymentStatus": "paid",
    "transactionId": "7Q2M9XKD",
    "outcome": "confirmed"
  },
  "meta": { "requestId": "req_01J..." }
}
```

- `outcome` enum: `confirmed`, `already_confirmed`, `still_pending`, `not_found`, `failed`, `refund_queued`.
- `still_pending` is a normal result; the client may poll `GET /api/v1/bookings/:id`.
- Errors: `401`, `403`, `404 BOOKING_NOT_FOUND`, `409 BOOKING_NOT_HELD` (terminal booking with no payment to reconcile), `429 RATE_LIMITED`, `503 GATEWAY_UNAVAILABLE` (the client should retry later).

### 12.7 GET /api/v1/bookings/:id/ticket

- Auth: owner or admin.
- Response `200`: `application/pdf`, `Content-Disposition: attachment; filename="ticket-<pnr>.pdf"`.
- Only available when `status = confirmed` and `ticketAvailable = true`; the PDF is generated from the booking snapshot, never from mutable catalog data.
- Errors: `401`, `403`, `404 NOT_FOUND`, `409 TICKET_NOT_READY` (not confirmed), `503 TICKET_RENDER_FAILED`.

## 13. Payments

All payment endpoints are mounted at `/api/payments/*` **and** `/api/v1/payments/*`; both return the same payloads. The unversioned paths are the ones configured in SSLCommerz and in the frontend.

### 13.1 Payment object

| Field | Type | Notes |
|---|---|---|
| `id` | string | `payments._id` |
| `bookingId` | string | |
| `pnr` | string | Booking PNR snapshot |
| `transactionId` | string | SSLCommerz `tran_id`; attempt 1 = PNR, attempt `n` = `PNR-Rn` |
| `attemptNumber` | int | 1..5 |
| `provider` | string | `sslcommerz` |
| `mode` | enum | `sandbox`, `live` |
| `amount` | string | Must equal `bookings.totalFare` at initiation and at validation |
| `currency` | string | `BDT` |
| `status` | enum | `initiating`, `initiated`, `success`, `failed`, `cancelled`, `expired`, `amount_mismatch`, `duplicate_success`, `paid_after_expiry`, `review` |
| `active` | boolean | True only for the current attempt |
| `fundsCaptured` | boolean | True once validation confirms money moved |
| `sessionKey` | string \| null | SSLCommerz `sessionkey`; opaque, never a credential |
| `gatewayUrl` | string \| null | `GatewayPageURL`, host-allowlisted |
| `gatewaySessionExpiresAt` | string \| null | Approximate gateway session TTL |
| `valId` | string \| null | SSLCommerz `val_id` |
| `bankTranId` | string \| null | Bank-side transaction id |
| `cardType` / `cardIssuer` / `cardBrand` | string \| null | Non-sensitive metadata |
| `riskLevel` | int \| null | `1` means risky and blocks auto-confirmation |
| `ipnState` | enum | `none`, `received`, `validating`, `validated`, `rejected`, `error` |
| `ipnAttempts` | int | Delivery count |
| `ipnReceivedAt` / `ipnProcessedAt` | string \| null | |
| `failureCode` | string \| null | e.g. `amount_mismatch`, `validation_rejected` |
| `refundStatus` | enum | `none`, `pending`, `processing`, `refunded`, `failed` |
| `refundedAmount` | string | Decimal string, starts at `"0.00"` |
| `paidAt` | string \| null | |
| `createdAt` / `updatedAt` | string | |

Never returned: `storeId`, `storePasswd`, full card number, `verify_sign`, raw validation payload, or any credential.

### 13.2 POST /api/payments/checkout

Creates an SSLCommerz Hosted Checkout session for a held booking.

- Auth: authenticated booking owner (`passenger`). Admins do not create sessions on behalf of users.
- Headers: `Idempotency-Key` required.
- Content-Type: `application/json`.
- Body (strict; no amount field is accepted):

| Field | Type | Required | Validation |
|---|---|---|---|
| `bookingId` | string | yes | 24-hex ObjectId of a booking owned by the caller |

```json
{ "bookingId": "6650f1c2a4b7e93d2c8f2c30" }
```

- Server sequence:

1. Authenticate and verify `booking.userId === caller.id`. A non-owner gets `404 BOOKING_NOT_FOUND` (existence is not disclosed).
2. Look up `(userId, Idempotency-Key)` in `payments`. If found with the same payload hash, return the stored session (`200`, `meta.idempotentReplay: true`). If the payload differs, `409 IDEMPOTENCY_KEY_REUSED`.
3. Load the booking and require `status = "held"`, `holdExpiresAt > now`, schedule `scheduled`, and every seat interval still held by this booking.
4. Reject if an attempt is `review` or `amount_mismatch` with `fundsCaptured: true` (`409 PAYMENT_REVIEW_REQUIRED`), so a customer cannot pay twice while an admin resolves a captured anomaly.
5. Read `amount` from `bookings.totalFare` (Decimal128, converted to a 2-decimal string) and `currency` from the booking. Never accept an amount, currency, PNR, or `tran_id` from the client.
6. Enforce the gateway range: `10.00 <= amount <= 500000.00` BDT, else `422 AMOUNT_TOO_SMALL` or `422 AMOUNT_TOO_LARGE`.
7. Choose `tran_id`:
   - Attempt 1: `transactionId = booking.pnr` (8 chars).
   - Attempt `n`: `transactionId = "<pnr>-R<n>"` (≤ 11 chars), used only when the gateway rejects re-initiation of the same `tran_id`.
8. Inside a short transaction, deactivate the previous `active` attempt and insert the new payment with `status: "initiating"`, `active: true`, `leaseUntil = now + 30s`, plus `amount`, `currency`, `mode`, and `storeId` snapshots. A partial unique index enforces one `active` attempt per booking; the loser returns `409 PAYMENT_INITIATION_IN_PROGRESS` or the winner's session. If the booking already has five attempts, return `409 PAYMENT_ATTEMPTS_EXHAUSTED`.
9. **After** the row is committed, call SSLCommerz `POST /gwprocess/v4/api.php` with server credentials and form encoding. The call happens outside any MongoDB transaction.
10. Require `status === "SUCCESS"` and a `GatewayPageURL` whose host is exactly `sandbox.sslcommerz.com` or `securepay.sslcommerz.com` (exact allowlist, prevents open redirect).
11. Persist `sessionKey`, `gatewayUrl`, `gatewaySessionExpiresAt` (~30 min), `status: "initiated"`, clear the lease.
12. Return the redirect URL and session information.

Gateway request fields: `store_id`, `store_passwd`, `total_amount`, `currency`, `tran_id`, `success_url`, `fail_url`, `cancel_url`, `ipn_url`, `cus_name`, `cus_email`, `cus_add1`, `cus_city`, `cus_postcode`, `cus_country`, `cus_phone`, `product_name`, `product_category=railway_ticket`, `product_profile=non-physical-goods`, `shipping_method=NO`, `num_of_item`, `value_a=<bookingId>`, `value_b=<pnr>`. `product_profile=travel-vertical` is **not** used because SSLCommerz requires hotel fields for it.

- Response `200`:

```json
{
  "data": {
    "paymentId": "6650f1c2a4b7e93d2c8f3d40",
    "bookingId": "6650f1c2a4b7e93d2c8f2c30",
    "pnr": "7Q2M9XKD",
    "transactionId": "7Q2M9XKD",
    "attemptNumber": 1,
    "provider": "sslcommerz",
    "mode": "sandbox",
    "status": "initiated",
    "amount": "1000.00",
    "currency": "BDT",
    "gatewayUrl": "https://sandbox.sslcommerz.com/gwprocess/v4/gw.php?Q=PAY&SESSIONKEY=...",
    "sessionKey": "F298BC45B0688E02768900C4F6B28C8B",
    "gatewaySessionExpiresAt": "2026-12-04T10:05:00.000Z",
    "holdExpiresAt": "2026-12-04T09:40:00.000Z"
  },
  "meta": { "requestId": "req_01J...", "idempotentReplay": false }
}
```

- The client redirects the browser to `gatewayUrl`; it must not construct the URL itself.
- `sessionKey` is returned because the client may display support diagnostics; it is not a secret but must not be used to call merchant APIs.
- Errors:

| Status | Code | When |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Missing/invalid `bookingId`, extra fields |
| 401 | `UNAUTHENTICATED` | Missing/expired JWT |
| 404 | `BOOKING_NOT_FOUND` | Unknown id or not owned by the caller |
| 409 | `BOOKING_NOT_PAYABLE` | Booking is confirmed, cancelled, or expired |
| 409 | `BOOKING_EXPIRED` | Hold TTL elapsed |
| 409 | `PAYMENT_INITIATION_IN_PROGRESS` | An unexpired initiation lease exists |
| 409 | `PAYMENT_ATTEMPTS_EXHAUSTED` | Five payment attempts already exist for this booking |
| 409 | `PAYMENT_REVIEW_REQUIRED` | Captured anomaly awaiting admin resolution |
| 409 | `IDEMPOTENCY_KEY_REUSED` | Same key, different payload |
| 422 | `AMOUNT_TOO_SMALL` / `AMOUNT_TOO_LARGE` | Outside the SSLCommerz limit |
| 422 | `SCHEDULE_CANCELLED` | Schedule no longer bookable |
| 502 | `GATEWAY_REJECTED` | SSLCommerz returned `FAILED` or an unexpected status |
| 504 | `GATEWAY_TIMEOUT` | Ambiguous gateway outcome; the attempt stays `initiating` until the lease expires |
| 503 | `GATEWAY_UNAVAILABLE` | Network failure before a response |

- Ambiguous outcomes are never retried blindly. After the 30-second lease expires, the server queries the SSLCommerz Transaction Query API (`merchantTransIDvalidationAPI.php` by `tran_id`) before creating a replacement attempt; a VALID query result finalizes through the same path as IPN validation. Two live gateway sessions for one booking are forbidden.

```mermaid
sequenceDiagram
  actor U as Passenger
  participant W as Next.js
  participant A as Express
  participant DB as MongoDB
  participant G as SSLCommerz

  U->>W: Pay for booking
  W->>A: POST /api/payments/checkout { bookingId } + Idempotency-Key
  A->>DB: load booking, verify owner + held + not expired
  A->>DB: deactivate old attempt, insert payment initiating
  A->>G: POST /gwprocess/v4/api.php (server credentials)
  G-->>A: status SUCCESS + GatewayPageURL + sessionkey
  A->>A: allowlist GatewayPageURL host
  A->>DB: payment initiated, store session info
  A-->>W: gatewayUrl + session information
  W-->>U: 302 to SSLCommerz hosted page
```

### 13.3 POST /api/payments/ipn

SSLCommerz server-to-server notification. Public by design: **no user authentication, no cookie, no CSRF token**.

- Auth: none. The caller is authenticated by the fact that the payload is validated against the gateway's Order Validation API and against trusted database values.
- Content-Type: `application/x-www-form-urlencoded` (64 KB limit). `express.json()` must not be the parser for this route, and the route must be registered before any JSON-only middleware that would reject form bodies.
- Body fields (treated as untrusted input):

| Field | Required | Use |
|---|---|---|
| `tran_id` | yes | Lookup key into `payments.transactionId` |
| `val_id` | for `VALID` | Order Validation API parameter |
| `status` | yes | `VALID`, `FAILED`, `CANCELLED`, `EXPIRED`, `UNATTEMPTED` |
| `amount` | yes | Compared against `bookings.totalFare` |
| `currency` | yes | Compared against `bookings.currency` |
| `currency_type` / `currency_amount` | no | Additional cross-checks when present |
| `store_id` | yes | Must equal the configured store for the payment's `mode` |
| `risk_level` / `risk_title` | no | `1` routes the payment to `review` |
| `bank_tran_id` | on success | Stored as `payments.bankTranId` |
| `card_type` / `card_issuer` / `card_brand` | no | Stored as non-sensitive metadata |
| `tran_date` | no | Stored in redacted metadata only |
| `value_a` / `value_b` | no | Diagnostics only; never used as authority |
| `verify_sign` / `verify_key` | no | Optional cheap pre-check only; **never** sufficient to confirm |
| `card_no` | no | **Discarded immediately; never stored or logged** |

Processing steps:

1. Parse the form body. Reject a body that is not form-encoded (`415 UNSUPPORTED_MEDIA_TYPE`).
2. Read `tran_id`, `val_id`, `status`, `amount`, `currency`, `store_id`. Trim strings; reject control characters.
3. Reject a `store_id` that does not match the configured store snapshot for the payment's `mode` (`400 INVALID_STORE`, no state change).
4. Look up `payments` by `transactionId`. Unknown → `404 UNKNOWN_TRANSACTION`, emit an audit log, no state change. (The payment row is inserted **before** the gateway call, so a legitimate notification cannot be unknown.)
5. Duplicate short-circuit: if the payment is already `success` and `ipnState = "validated"`, return `200` without reprocessing.
6. For `FAILED`, `CANCELLED`, `EXPIRED`, `UNATTEMPTED`: apply a conditional terminal transition on the attempt (`initiated` or `initiating` only), record `ipnState`, `ipnLastStatus`, `ipnReceivedAt`, and return `200`. The booking stays `held` until its TTL so the user can retry (BR24). A later `VALID` IPN for the same `tran_id` may still succeed while the hold is alive.
7. For `VALID`:
   - Require `val_id` (`400 VALIDATION_ERROR` if absent).
   - Optionally verify `verify_sign`/`verify_key` as a cheap tamper pre-check. Failure here does **not** confirm or reject the payment; continue to server-side validation.
   - Call `GET https://sandbox.sslcommerz.com/validator/api/validationserverAPI.php` (or `https://securepay.sslcommerz.com/...` in live) with `val_id`, `store_id`, `store_passwd`, `format=json`, `v=1`. Use a 5-second timeout and do not follow redirects.
   - Network error, timeout, or 5xx → `503 VALIDATION_UNAVAILABLE`, set `ipnState = "error"`, **no state change**. SSLCommerz retries.
8. Validate the Order Validation response against trusted data:
   - `APIConnect === "DONE"`; otherwise treat as unavailable.
   - `status` is `VALID` or `VALIDATED`; `INVALID_TRANSACTION` → record `rejected`, return `200`.
   - `tran_id` equals the IPN `tran_id` and the stored `payments.transactionId`.
   - `validation.amount` equals `bookings.totalFare` in **integer paisa**.
   - `currency` equals `BDT`; if `currency_type`/`currency_amount` are present, they must match the initiated values.
   - The payment's stored `mode`/`storeId` snapshot still matches the server configuration.
   - `risk_level === 1` → do not auto-confirm; set `status: "review"`, alert an admin, return `200`.
9. Run the transactional finalization (same service as reconciliation):
   1. Conditional booking update `held → confirmed` guarded by `holdExpiresAt > now` and `version`.
   2. Move the quota counter `heldCount → confirmedCount`.
   3. Conditionally confirm **every** seat interval for the booking, requiring `modifiedCount === 1` for each. Any miss aborts the transaction.
   4. Mark the payment `success` only after the booking and seats are confirmed.
   5. Upsert `booking_events` and the outbox ticket/email job by `dedupeKey` (never a plain insert inside the transaction).
10. If the booking was already confirmed by a **different** payment: mark this payment `duplicate_success`, `fundsCaptured: true`, queue a refund, return `200`.
11. If the booking is `expired` or `cancelled`: mark `paid_after_expiry`, `fundsCaptured: true`, `refundStatus: "pending"`, queue a refund, return `200`. Never revive a terminal booking.
12. If the amount/currency does not match: mark `amount_mismatch`, queue a refund when funds were captured, alert an admin, return `200` (do not invite endless retries for a deterministic rejection).
13. Return `200` with a minimal body. No booking, passenger, or gateway data is echoed.

```json
{ "status": "ok" }
```

Response semantics:

| Case | HTTP | Retry expected | State change |
|---|---|---|---|
| Confirmed | `200` | no | payment success, booking confirmed, seats confirmed |
| Duplicate of a processed IPN | `200` | no | none |
| `FAILED` / `CANCELLED` / `EXPIRED` / `UNATTEMPTED` recorded | `200` | no | attempt terminal |
| Validation rejected (`INVALID_TRANSACTION`) | `200` | no | attempt `rejected` |
| Risk review | `200` | no | payment `review`, admin alert |
| Amount/currency mismatch | `200` | no | `amount_mismatch` + refund |
| Paid after expiry / duplicate success | `200` | no | refund queued |
| Unknown `tran_id` | `404 UNKNOWN_TRANSACTION` | harmless | none |
| Wrong `store_id` / malformed form | `400 INVALID_STORE` / `400 VALIDATION_ERROR` | no | none |
| Validation API unavailable | `503 VALIDATION_UNAVAILABLE` | **yes** | `ipnState: error` only |

Idempotency and concurrency guarantees:

- `payments.transactionId` is unique; one row per `tran_id`.
- Every state write is conditional on the current status; a duplicate update matches zero rows and is treated as already processed.
- `payment_events.dedupeKey` (for example `ipn:<tranId>:<valId>:validated`) and `outbox.dedupeKey` are unique and written with upsert, so a duplicate notification cannot double-send a ticket or double-queue a refund.
- Concurrent identical IPNs serialize on the booking row; at most one confirmation commits. The loser retries, observes `success`, and returns `200`.
- The database is the arbiter, not the handler. The IPN payload alone never marks a booking paid.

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
    A->>DB: conditional terminal transition
    A-->>G: 200
  else VALID with val_id
    A->>V: GET validationserverAPI.php?val_id=...
    alt timeout or 5xx
      A-->>G: 503, retry later, no state change
    else VALID or VALIDATED
      A->>A: check tran_id, amount in paisa, currency, store, risk
      A->>DB: transaction: booking confirmed + seats confirmed + payment success
      A-->>G: 200
    else rejected or mismatch
      A->>DB: rejected / amount_mismatch + refund
      A-->>G: 200
    end
  end
```

### 13.4 GET /api/payments/:id/status

- Auth: payment owner (`payments.userId`, or the parent booking's owner) or admin.
- Path parameter: `id` = payment ObjectId. The transaction id is **not** accepted here, so a leaked `tran_id` cannot be used to probe payments.
- Response `200`:

```json
{
  "data": {
    "payment": {
      "id": "6650f1c2a4b7e93d2c8f3d40",
      "bookingId": "6650f1c2a4b7e93d2c8f2c30",
      "pnr": "7Q2M9XKD",
      "transactionId": "7Q2M9XKD",
      "attemptNumber": 1,
      "amount": "1000.00",
      "currency": "BDT",
      "status": "success",
      "fundsCaptured": true,
      "refundStatus": "none",
      "refundedAmount": "0.00",
      "ipnState": "validated",
      "failureCode": null,
      "paidAt": "2026-12-04T09:34:12.000Z",
      "createdAt": "2026-12-04T09:30:05.000Z",
      "updatedAt": "2026-12-04T09:34:12.000Z"
    },
    "booking": {
      "id": "6650f1c2a4b7e93d2c8f2c30",
      "pnr": "7Q2M9XKD",
      "status": "confirmed",
      "paymentStatus": "paid",
      "totalFare": "1000.00",
      "currency": "BDT",
      "holdExpiresAt": "2026-12-04T09:40:00.000Z",
      "confirmedAt": "2026-12-04T09:34:12.000Z",
      "cancelledAt": null
    },
    "gateway": {
      "mode": "sandbox",
      "gatewayUrl": null,
      "gatewaySessionExpiresAt": "2026-12-04T10:00:05.000Z"
    },
    "nextAction": "none"
  },
  "meta": { "requestId": "req_01J..." }
}
```

`nextAction` values:

| Value | Meaning | UI behaviour |
|---|---|---|
| `poll` | Payment not terminal yet | Poll every 2 s, up to ~30 s |
| `redirect_to_gateway` | Attempt `initiated` and hold alive | Show "Continue payment" with `gatewayUrl` |
| `retry_payment` | Attempt terminal, booking still `held`, hold alive | Offer retry (new checkout attempt) |
| `wait_for_admin` | `review` or captured anomaly | Show support message; no retry |
| `none` | Terminal and consistent | Show final state |

- `gatewayUrl` is returned only while the attempt is `initiated`, the booking is `held`, and the gateway session has not expired.
- `booking.paymentStatus` is the authoritative summary; `payment.status` is per attempt. A booking may have several failed attempts and exactly one `success`.
- Polling: clients may call this endpoint or `GET /api/v1/bookings/:id`; both read the database and never trigger a gateway call. Only `reconcile-payment` and the IPN can change payment state.
- Errors: `401 UNAUTHENTICATED`, `403 FORBIDDEN`, `404 PAYMENT_NOT_FOUND`, `400 VALIDATION_ERROR` (bad ObjectId).

### 13.5 Payment status semantics

| `payments.status` | Booking effect | Terminal | Notes |
|---|---|---|---|
| `initiating` | none | no | Row committed, gateway call in flight or lease active |
| `initiated` | none | no | `gatewayUrl` available |
| `success` | `confirmed` / `paid` | yes | Exactly one per booking |
| `failed` | stays `held` | yes | Retry allowed while hold alive |
| `cancelled` | stays `held` | yes | Customer cancelled |
| `expired` | stays `held` | yes | Gateway session expired |
| `amount_mismatch` | unchanged | yes | Refund if captured, admin alert |
| `duplicate_success` | unchanged | yes | Another attempt confirmed; refund |
| `paid_after_expiry` | stays `expired` / `cancelled` | yes | Refund |
| `review` | unchanged | no | Manual resolution required |

`refundStatus` moves independently: `none → pending → processing → refunded`, or `processing → failed → processing` on bounded outbox retries.

## 14. Tickets and Operator validation

### 14.1 GET /api/v1/tickets/validate/:pnr

- Auth: `operator` or `admin`.
- Path: `pnr` must match `^[0-9A-HJKMNP-TV-Z]{8}$`.
- Response `200`:

```json
{
  "data": {
    "pnr": "7Q2M9XKD",
    "valid": true,
    "bookingStatus": "confirmed",
    "paymentStatus": "paid",
    "journey": {
      "trainNumber": "701",
      "trainName": "Subarna Express",
      "origin": "DAC",
      "destination": "CTG",
      "departureTime": "2026-12-10T06:00:00.000Z",
      "class": "sleeper"
    },
    "passengers": [
      { "name": "Rahim Uddin", "seatNumber": "12", "coachCode": "S1" }
    ],
    "checkedAt": "2026-12-10T05:40:00.000Z"
  },
  "meta": { "requestId": "req_01J..." }
}
```

- `valid` is true only when the booking is `confirmed`, `paymentStatus = paid`, and the departure is within the allowed window (default: 4 h before to 2 h after departure). Outside the window, `valid: false` with `reason`.
- Response for a non-confirmed booking is still `200` with `valid: false`, so the Operator UI can explain why.
- Errors: `400 VALIDATION_ERROR` (bad PNR format), `403 FORBIDDEN`, `404 INVALID_TICKET` (unknown PNR).
- Validation attempts are audit-logged with actor, PNR, result, and timestamp.

### 14.2 Ticket PDF

`GET /api/v1/bookings/:id/ticket` is documented in §12.7. Operator validation never returns the PDF; it returns the minimal journey and passenger data needed for inspection.

## 15. Admin operations

### 15.1 Admin conventions

- Auth: `Authorization: Bearer <JWT>` with `role = "admin"`, re-read from `users` on every mutation. A demoted admin's cached token is rejected with `403 ROLE_CHANGED`.
- Every mutation writes an `audit_logs` row: actor, role, action, entity type/id, redacted before/after, reason (required for overrides), request id, timestamp.
- `PATCH` accepts an optional `If-Match: "<version>"`. Missing header = last-write-wins with `version` increment; stale version = `409 VERSION_CONFLICT`.
- Catalog entities are retired with `active: false`, never hard-deleted when referenced. Hard delete of an unreferenced entity returns `204`.
- All reference ids are validated to exist before the write; cross-collection writes that must agree use a transaction.
- Money fields are decimal strings; `fareByClass` values must be `> 0`.
- Admin list endpoints use the standard pagination envelope and are capped at `limit=100`.

### 15.2 Stations

| Method | Path | Body | Success |
|---|---|---|---|
| GET | `/api/v1/admin/stations?q=&active=&page=&limit=` | none | `200` paginated stations |
| POST | `/api/v1/admin/stations` | `{ code, name, city, active? }` | `201` station |
| GET | `/api/v1/admin/stations/:id` | none | `200` station |
| PATCH | `/api/v1/admin/stations/:id` | partial `{ name?, city?, active? }`; `code` is immutable | `200` station |
| DELETE | `/api/v1/admin/stations/:id` | none | `204`, or `409 STATION_IN_USE` |

Admin station fields: the public station fields plus `version`, `createdAt`, `updatedAt`. Lists include retired stations and use the standard pagination envelope (`page` default 1, `limit` default 20, max 100), sorted by `code`; `q` matches `code`, `name`, or `city` case-insensitively. `active=true` matches documents not explicitly retired (`active !== false`); omit `active` to return both active and retired rows.

Validation: `code` 3–5 uppercase A–Z, unique (`409 CONFLICT`, `details[].path = "code"`); `name`/`city` 1–120; `PATCH` must include at least one field; optional `If-Match: "<version>"` returns `409 VERSION_CONFLICT` when stale. A station referenced by any route stop cannot be hard-deleted (`409 STATION_IN_USE`); retire it with `active: false` instead. Unreferenced stations are hard-deleted with `204`. Every mutation writes an audit row (`station.create`, `station.update`, `station.delete`).

### 15.3 Trains, coaches, and seats

| Method | Path | Body | Success |
|---|---|---|---|
| GET | `/api/v1/admin/trains?q=&active=&page=&limit=` | none | `200` paginated trains |
| POST | `/api/v1/admin/trains` | `{ number, name, operator }` | `201` train |
| GET | `/api/v1/admin/trains/:id` | none | `200` train |
| PATCH | `/api/v1/admin/trains/:id` | partial `{ name?, operator?, active? }`; `number` is immutable | `200` train |
| DELETE | `/api/v1/admin/trains/:id` | none | `204`, or `409 TRAIN_IN_USE` |
| GET | `/api/v1/admin/trains/:id/coaches?active=&page=&limit=` | none | `200` paginated coaches |
| POST | `/api/v1/admin/trains/:id/coaches` | `{ code, class, seatCount, layout }` | `201` `{ coach, seats }` |
| GET | `/api/v1/admin/coaches/:id` | none | `200` coach |
| PATCH | `/api/v1/admin/coaches/:id` | partial `{ active?, layout?, class?, seatCount? }` | `200` coach |
| DELETE | `/api/v1/admin/coaches/:id` | none | `204` (retire if scheduled, else delete) |
| GET | `/api/v1/admin/coaches/:id/seats?active=&page=&limit=` | none | `200` paginated seats |

Train fields: `id`, `number`, `name`, `operator`, `active`, `version`, `createdAt`, `updatedAt`, `coachCount`, `activeCoachCount`. `number` is unique across trains (`409 CONFLICT`, `details[].path = "number"`). A train referenced by any coach or schedule returns `409 TRAIN_IN_USE` on delete; retire it with `active: false` instead. An unreferenced train is hard-deleted with `204`. Retired trains cannot receive new coaches (`400 VALIDATION_ERROR`, `details[].path = "trainId"`). `PATCH` bodies must include at least one field; optional `If-Match` behaves as in §15.1.

Coach fields: `id`, `trainId`, `code`, `class`, `seatCount`, `layout`, `active`, `version`, `createdAt`, `updatedAt`. Seat fields: `id`, `trainId`, `coachId`, `seatNumber`, `class`, `position: { row, column }`, `active`; seats are listed in row-major order (`position.row`, then `position.column`).

Coach creation:

```json
{
  "code": "S1",
  "class": "sleeper",
  "seatCount": 40,
  "layout": { "rows": 10, "columns": 4, "aisleAfter": 2 }
}
```

- `code` unique per train (`409 CONFLICT`, `details[].path = "code"`); `class` enum; `seatCount` 1–120; `layout.rows` 1–120, `layout.columns` 1–12, `1 <= layout.aisleAfter < layout.columns`; `layout.rows * layout.columns >= seatCount`.
- The API generates `seats` rows (`seatNumber`, `position`, `class`, `trainId`, `coachId`) in the same transaction and returns `{ coach, seats }`. Seat numbers follow `row + column letter` (for example `3B`) in row-major order and are unique per coach.
- `class`, `seatCount`, and `layout.columns` are locked once any schedule exists for the train, because existing `seat_inventory` and bookings depend on them. Attempting to change them returns `409 COACH_LAYOUT_LOCKED`; `layout.rows` and `layout.aisleAfter` remain editable within capacity and do not regenerate seats while locked.
- While no schedule references the train, changing `class`, `seatCount`, or `layout.columns` deletes and regenerates the coach's seats in the same transaction and returns the updated coach.
- `DELETE` on a coach whose train has any schedule retires it (`active: false`, version incremented, seats kept) and returns `204`; the call is idempotent when already retired. When no schedule references the train, the coach and its seats are hard-deleted with `204`.
- Every mutation writes an audit row (`train.create`, `train.update`, `train.delete`, `coach.create`, `coach.update`, `coach.retire`, `coach.delete`).

### 15.4 Routes

| Method | Path | Body | Success |
|---|---|---|---|
| GET | `/api/v1/admin/routes?q=&active=&page=&limit=` | none | `200` paginated routes |
| POST | `/api/v1/admin/routes` | `{ name, stops[], active? }` | `201` route with derived `pairs` |
| GET | `/api/v1/admin/routes/:id` | none | `200` route |
| PATCH | `/api/v1/admin/routes/:id` | partial `{ name?, active?, stops? }`; `stops` rejected once used by a schedule | `200` route |
| DELETE | `/api/v1/admin/routes/:id` | none | `204` (retire if scheduled, else delete) |

Route fields: `id`, `name`, `stops[]` (each stop plus a `station` summary `{ id, code, name, city, active }` or `null`), `pairs[]` (`fromStationId`, `toStationId`, `fromIdx`, `toIdx`, `distanceKm`), `totalDistanceKm`, `active`, `version`, `createdAt`, `updatedAt`. `q` matches `name` case-insensitively.

`stops[]` shape:

```json
[
  { "stationId": "...", "sequence": 0, "distanceKm": "0.00", "arrivalOffsetMin": 0, "departureOffsetMin": 0 },
  { "stationId": "...", "sequence": 1, "distanceKm": "105.00", "arrivalOffsetMin": 150, "departureOffsetMin": 155 },
  { "stationId": "...", "sequence": 2, "distanceKm": "320.00", "arrivalOffsetMin": 320, "departureOffsetMin": 320 }
]
```

Validation:

- 2–200 stops; unique `stationId` within a route; each station must exist and be active; `sequence` strictly ascending from 0.
- `distanceKm` a non-negative decimal string with exactly two decimals and non-decreasing; `arrivalOffsetMin`/`departureOffsetMin` non-negative integers and non-decreasing; each stop's `arrivalOffsetMin <= departureOffsetMin`; arrival at a stop cannot precede departure from the previous stop; first stop's `departureOffsetMin = 0`; last stop's `arrivalOffsetMin = departureOffsetMin`.
- `pairs` is regenerated for every ordered station pair on every route write. Clients never send `pairs` (unknown fields are rejected with `400 VALIDATION_ERROR`).
- A `PATCH` without `stops` (for example renaming or retiring) is allowed even when schedules reference the route and regenerates `pairs`/`totalDistanceKm` from the stored stops.
- Changing `stops` when schedules reference the route returns `409 ROUTE_IN_USE`, because segment indexes would shift. Create a new route instead.
- `DELETE` retires a route referenced by any schedule (`active: false`, version incremented, idempotent when already retired) and hard-deletes an unreferenced route; both return `204`. Every mutation writes an audit row (`route.create`, `route.update`, `route.retire`, `route.delete`).

### 15.5 Schedules

| Method | Path | Body | Success |
|---|---|---|---|
| GET | `/api/v1/admin/schedules?q=&status=&date=&trainId=&routeId=&page=&limit=` | none | `200` paginated schedules |
| POST | `/api/v1/admin/schedules` | `{ trainId, routeId, date, departureTime, fareByClass }` | `201` schedule + `inventorySeeded` |
| GET | `/api/v1/admin/schedules/:id` | none | `200` schedule |
| PATCH | `/api/v1/admin/schedules/:id` | partial `{ departureTime?, arrivalTime?, fareByClass?, status? }` | `200` |
| POST | `/api/v1/admin/schedules/:id/publish` | none | `200` publish result |
| POST | `/api/v1/admin/schedules/:id/cancel` | `{ reason }` | `202` cancellation job summary |
| POST | `/api/v1/admin/schedules/:id/repair-inventory` | none | `200` seed/repair result |

Admin schedule fields: `id`, `train { id, number, name, operator }`, `route { id, name }`, `date`, `departureTime`, `arrivalTime`, `durationMin`, `status`, `fareByClass`, `currency`, `version`, timestamps, plus `seatsExpected`/`seatsPresent` inventory counts (and `inventorySeeded`/`inventorySeats` on create). Lists sort by service date then departure; `q` matches train number/name/operator or route name.

Creation validation:

- `trainId`, `routeId` exist and are active; `date` is today or later in Dhaka time; `departureTime` is in the future.
- `arrivalTime` is derived from the route's last `arrivalOffsetMin` and must be after `departureTime`.
- BR4: no overlapping schedule for the same train. Checked in a transaction with a range query; a unique index on `(trainId, departureTime)` only catches exact duplicates.
- `fareByClass` must contain all four classes, each a positive decimal string.

Creation behaviour:

1. Create the schedule with `status: "scheduled"` and `version: 0`.
2. Seed one `seat_inventory` document per seat of the train's active coaches, keyed by `(scheduleId, seatId)`, with `intervals: []`. Seeding uses an idempotent `upsert` by key and runs in the same request; the documents are small, so a normal train fits comfortably in one transaction.
3. Return `inventorySeeded` and `inventorySeats` counts. A schedule is not bookable until seeding commits; the booking path returns `503 INVENTORY_NOT_SEEDED` if any document is missing.

Publish:

- Re-runs the idempotent seed for any missing document, validates counts, and returns `{ scheduleId, status, seatsExpected, seatsPresent, created }`.
- Publish is safe to call repeatedly and is also the recovery path after a partial seed.
- It does **not** change the schedule status; `scheduled` already means bookable.

`PATCH` rules:

- Before the first booking: times and fares may change. Changing only `departureTime` re-derives `arrivalTime` from the route (and moves the service `date` to the new Dhaka date); an explicit `arrivalTime` overrides the derivation. `version` increments on every patch.
- After any booking exists: only `status` may change (`scheduled` ↔ `cancelled` is not allowed here; use cancel), and fare/time edits are rejected (`409 SCHEDULE_LOCKED`) because fares are snapshotted into bookings. The one allowed status path after bookings is `scheduled → completed`.
- Setting `status: "cancelled"` via PATCH is always rejected (`409 SCHEDULE_LOCKED`); use the cancel endpoint with a reason. Cancelled schedules cannot be edited at all.
- Changing `departureTime` re-checks BR4 (overlap returns `409 CONFLICT`, path `departureTime`) and requires a future departure.

Cancel:

- Body: `{ "reason": "Track maintenance" }`.
- `202 Accepted` with `{ jobId, scheduleId, status: "cancelling", confirmedBookings, refundsQueued }`.
- The worker cancels all non-terminal bookings, releases intervals, marks payments `refund_pending`, and queues refunds through the outbox. The HTTP request never waits for gateway refunds. Implemented behaviour: the schedule transitions to `cancelled` synchronously, then every live held booking is released and every confirmed booking is cancelled at a 100% refund under policy `schedule_cancelled` (due holds expire through the lazy routine first); quotas and booking events are updated per booking. The response counts are the actual fan-out results (`heldBookings`, `confirmedBookings`, `expiredBookings`, `refundsQueued`); refund execution itself is queued for the payment stage.
- A second call on an already cancelled schedule returns `409 SCHEDULE_ALREADY_CANCELLED` (the summary is not replayed).
- Errors: `404`, `409 SCHEDULE_ALREADY_CANCELLED`, `409 SCHEDULE_NOT_SCHEDULED` (completed), `422 REASON_REQUIRED` (missing, or under 3 characters after trimming).

Repair inventory:

- Recreates any missing `seat_inventory` document for the schedule's seats. Existing documents and intervals are untouched.
- Returns `{ scheduleId, seatsExpected, seatsPresent, created }`.
- Errors: `404`, `409 SCHEDULE_NOT_SCHEDULED`.

### 15.6 Admin bookings

`GET /api/v1/admin/bookings`

| Param | Type | Validation |
|---|---|---|
| `pnr` | string | exact, uppercase |
| `status` | enum | booking status |
| `paymentStatus` | enum | payment summary status |
| `scheduleId` | string | ObjectId |
| `userId` | string | ObjectId |
| `from` / `to` | date | `YYYY-MM-DD`, `from <= to`, max range 366 days |
| `page` / `limit` | int | default 1 / 20, max 100 |

- Response `200`: booking summaries plus `userId`, `contact`, `passengerCount`, `seatNumbers` (`"G1 1A"` style), `paymentStatus`, and `totalFare`. The list first persists due hold expiries (bounded sweep), so statuses are authoritative.
- Admin booking detail: `GET /api/v1/bookings/:id` (owner-or-admin policy already permits admin), and `GET /api/v1/admin/bookings/:id` returns the same detail plus the ordered `booking_events` list (`type`, `fromStatus`, `toStatus`, actor, reason, timestamp).
- Admin cancellation uses `POST /api/v1/bookings/:id/cancel` with `{ "reason": "...", "override": true, "refundAmount"?: "0.00" }` (admin hold releases use `DELETE /api/v1/bookings/:id/hold`). `override` is admin-only, re-reads `users.role`, and is audit-logged (`booking.override` with actor, reason, before/after); `refundAmount` may not exceed the captured amount (`422 REFUND_EXCEEDS_CAPTURED`).

### 15.7 Admin payments and refunds

`GET /api/v1/admin/payments`

| Param | Type | Validation |
|---|---|---|
| `pnr` | string | exact |
| `transactionId` | string | exact |
| `status` | enum | payment status |
| `mode` | enum | `sandbox`, `live` |
| `ipnState` | enum | IPN state |
| `from` / `to` | date | max range 366 days |
| `page` / `limit` | int | max 100 |

- Response fields: payment id, booking id, PNR, transaction id, attempt, amount, currency, status, `fundsCaptured`, `refundStatus`, `ipnState`, timestamps. No card data.
- Sensitive payloads (`validationResponse`, `gatewayResponse`) are never returned; a redacted subset is available only through a dedicated audited support flow, which is out of scope for v1.

`POST /api/v1/admin/payments/:id/refund`

```json
{ "amount": "1000.00", "reason": "admin_override", "note": "Goodwill refund" }
```

- `amount` optional; defaults to the remaining captured amount. Must be `> 0` and `<= captured - alreadyRefunded`.
- `reason` enum: `customer_cancel`, `duplicate_payment`, `paid_after_expiry`, `schedule_cancelled`, `admin_override`.
- Creates one `refunds` row per payment (unique `paymentId`), with a deterministic `refundTranId = RF-<pnr>-<n>`, and one outbox job with `dedupeKey = refund:<paymentId>`. Repeating the call returns the existing obligation (`200`) instead of creating a second refund.
- Response `202`:

```json
{
  "data": {
    "refundId": "...",
    "paymentId": "...",
    "amount": "1000.00",
    "currency": "BDT",
    "status": "pending",
    "refundTranId": "RF-7Q2M9XKD-1"
  },
  "meta": { "requestId": "req_01J..." }
}
```

- Errors: `404 PAYMENT_NOT_FOUND`, `409 REFUND_NOT_ELIGIBLE` (not captured / already fully refunded), `422 REFUND_EXCEEDS_CAPTURED`, `503 REFUND_QUEUE_UNAVAILABLE`.
- `GET /api/v1/admin/refunds?status=&paymentId=&from=&to=&page=&limit=` lists refunds with status, amount, attempts, last error (redacted), and timestamps.

### 15.8 Reports

`GET /api/v1/admin/reports/revenue`

| Param | Type | Required | Validation |
|---|---|---|---|
| `from` | date | yes | `YYYY-MM-DD` |
| `to` | date | yes | `>= from`, max 366 days |
| `groupBy` | enum | no | `day` (default), `schedule`, `class` |

Response `200`:

```json
{
  "data": {
    "currency": "BDT",
    "grossPaid": "125000.00",
    "refunds": "7500.00",
    "net": "117500.00",
    "bookingCount": 142,
    "paymentCount": 151,
    "refundCount": 9,
    "buckets": [
      { "key": "2026-12-01", "grossPaid": "12000.00", "refunds": "0.00", "net": "12000.00", "bookingCount": 14 }
    ]
  },
  "meta": { "requestId": "req_01J..." }
}
```

`GET /api/v1/admin/reports/occupancy`

| Param | Type | Required | Validation |
|---|---|---|---|
| `scheduleId` | string | one of `scheduleId` or date range | ObjectId |
| `from` / `to` | date | one of `scheduleId` or date range | max 31 days |

Response includes per schedule: `seatsTotal`, `seatsConfirmed`, `seatsHeld`, `loadFactor` (0–1, 3 decimals), `revenue`. Occupancy is computed from `seat_inventory.intervals` and confirmed bookings, not from the count of booking rows, because segment reuse makes booking counts misleading.

### 15.9 Users

`GET /api/v1/admin/users?q=&role=&page=&limit=` — returns id, name, email, role, emailVerified, createdAt; no credential or session data.

`PATCH /api/v1/admin/users/:id/role`

```json
{ "role": "operator" }
```

- `role` enum: `passenger`, `admin`, `operator`.
- Cannot change your own role (`409 SELF_ROLE_CHANGE_FORBIDDEN`).
- Cannot demote the last remaining admin (`409 LAST_ADMIN`).
- The change is audited and takes effect on the next authorization check (admin mutations re-read `users.role`).
- Response `200` with the updated user.

### 15.10 Audit logs

`GET /api/v1/admin/audit-logs?actorId=&action=&entityType=&entityId=&from=&to=&page=&limit=`

- `action` is an exact string from a documented allowlist (`schedule.cancel`, `booking.override`, `payment.refund`, `user.role_change`, ...).
- `from`/`to` max range 366 days; results newest first.
- `before`/`after` diffs are redacted; passenger identity numbers never appear in audit logs.
- Response `200` with paginated logs and `meta`.

### 15.11 Health

`GET /health` — public, no auth.

```json
{ "status": "ok", "mongo": "ok", "version": "1.0.0", "uptimeSeconds": 1234 }
```

- Returns `200` when the process is up and a lightweight `ping` to MongoDB succeeds; `503` otherwise.
- No environment values, connection strings, or dependency versions beyond the app version are returned.

## 16. Error catalog

| Code | HTTP | Retryable | Meaning |
|---|---|---|---|
| `VALIDATION_ERROR` | 400 | no | Body/query failed schema validation; `details` lists fields |
| `IDEMPOTENCY_KEY_INVALID` | 400 | no | Missing or malformed `Idempotency-Key` |
| `MONEY_FORMAT` | 400 | no | Money was sent as a number or with wrong decimals |
| `INVALID_ROUTE` | 400 | no | Unknown station pair or origin equals destination |
| `INVALID_DATE` | 400 | no | Bad date, past date, or range too large |
| `INVALID_SEGMENT` | 400 | no | `fromIdx`/`toIdx` outside the route |
| `INVALID_STORE` | 400 | no | IPN `store_id` does not match the configured store |
| `UNSUPPORTED_MEDIA_TYPE` | 415 | no | JSON route received a form, or IPN received JSON |
| `PAYLOAD_TOO_LARGE` | 413 | no | Body exceeds the documented limit |
| `UNAUTHENTICATED` | 401 | no | Missing, malformed, or expired token |
| `FORBIDDEN` | 403 | no | Authenticated but not authorized |
| `ROLE_CHANGED` | 403 | no | Token role no longer matches `users.role` |
| `SELF_ROLE_CHANGE_FORBIDDEN` | 409 | no | Admin attempted to change their own role |
| `NOT_FOUND` | 404 | no | Generic missing resource |
| `SCHEDULE_NOT_FOUND` | 404 | no | Unknown schedule |
| `BOOKING_NOT_FOUND` | 404 | no | Unknown booking, or not visible to the caller |
| `PAYMENT_NOT_FOUND` | 404 | no | Unknown payment |
| `UNKNOWN_TRANSACTION` | 404 | no | IPN `tran_id` has no payment row |
| `INVALID_TICKET` | 404 | no | PNR does not exist |
| `SEAT_UNAVAILABLE` | 409 | no | An overlapping live interval exists |
| `ACTIVE_HOLD_EXISTS` | 409 | no | User already has a held booking (BR13) |
| `BOOKING_LIMIT_REACHED` | 409 | no | Per-user/per-schedule quota reached (BR14) |
| `BOOKING_NOT_HELD` | 409 | no | Operation requires the `held` state |
| `BOOKING_NOT_PAYABLE` | 409 | no | Booking is not payable (confirmed/cancelled/expired) |
| `BOOKING_EXPIRED` | 409 | no | Hold TTL elapsed |
| `NOT_CANCELLABLE` | 409 | no | Booking cannot be cancelled in its current state |
| `SCHEDULE_NOT_BOOKABLE` | 409 | no | Schedule is cancelled/completed or departed |
| `SCHEDULE_ALREADY_CANCELLED` | 409 | no | Idempotent cancel of an already cancelled schedule |
| `SCHEDULE_LOCKED` | 409 | no | Schedule has bookings (or is cancelled); immutable fields cannot change, and PATCH cannot set `cancelled` |
| `SCHEDULE_NOT_SCHEDULED` | 409 | no | Operation requires the `scheduled` status (publish, repair, cancel) |
| `CONFLICT` | 409 | no | Unique field already in use (`details[].path`), such as station code, train number, or coach code within a train |
| `STATION_IN_USE` | 409 | no | Station is referenced by a route stop; retire it instead |
| `TRAIN_IN_USE` | 409 | no | Train is referenced by a coach or schedule; retire it instead |
| `ROUTE_IN_USE` | 409 | no | Route is referenced by a schedule; stop changes are rejected |
| `COACH_LAYOUT_LOCKED` | 409 | no | Coach class, seat count, or column layout is locked once a schedule exists |
| `VERSION_CONFLICT` | 409 | no | `If-Match` version is stale |
| `IDEMPOTENCY_KEY_REUSED` | 409 | no | Same key, different payload |
| `PAYMENT_INITIATION_IN_PROGRESS` | 409 | yes | An unexpired initiation lease exists |
| `PAYMENT_ATTEMPTS_EXHAUSTED` | 409 | no | Five payment attempts already exist for the booking |
| `PAYMENT_REVIEW_REQUIRED` | 409 | no | Captured anomaly awaits admin resolution |
| `REFUND_NOT_ELIGIBLE` | 409 | no | Payment has no refundable captured amount |
| `TICKET_NOT_READY` | 409 | no | Ticket requested before confirmation |
| `LAST_ADMIN` | 409 | no | Cannot demote the last admin |
| `AMOUNT_TOO_SMALL` | 422 | no | Below the SSLCommerz minimum (10.00 BDT) |
| `AMOUNT_TOO_LARGE` | 422 | no | Above the SSLCommerz maximum (500000.00 BDT) |
| `AMOUNT_MISMATCH` | 422 | no | Validated amount differs from the booking |
| `CURRENCY_MISMATCH` | 422 | no | Validated currency differs from the booking |
| `CLASS_MISMATCH` | 422 | no | Seats span classes |
| `INVALID_PASSENGER` | 422 | no | Passenger/identity rules violated |
| `COUPON_INVALID` | 422 | no | Coupon unknown, expired, or not applicable |
| `AFTER_DEPARTURE` | 422 | no | Action is too late |
| `SCHEDULE_CANCELLED` | 422 | no | Schedule was cancelled |
| `REFUND_EXCEEDS_CAPTURED` | 422 | no | Refund amount exceeds the captured total |
| `REASON_REQUIRED` | 422 | no | Admin override without a reason |
| `INVALID_ROLE` | 422 | no | Unknown role value |
| `RATE_LIMITED` | 429 | yes | Too many requests; honour `Retry-After` |
| `INTERNAL_ERROR` | 500 | yes | Unexpected server fault; `requestId` is logged |
| `GATEWAY_REJECTED` | 502 | no | SSLCommerz returned `FAILED` or an unexpected status |
| `GATEWAY_UNAVAILABLE` | 503 | yes | Gateway/network unavailable |
| `GATEWAY_TIMEOUT` | 504 | yes | Ambiguous gateway outcome; query before retrying |
| `VALIDATION_UNAVAILABLE` | 503 | yes | Order Validation API unreachable or 5xx |
| `REFUND_QUEUE_UNAVAILABLE` | 503 | yes | Outbox/queue write failed |
| `INVENTORY_NOT_SEEDED` | 503 | yes | Missing `seat_inventory` documents; repair then retry |
| `PNR_GENERATION_FAILED` | 503 | yes | PNR collisions exhausted retries |
| `TICKET_RENDER_FAILED` | 503 | yes | PDF generation failed |

Domain codes take precedence over generic ones. A response contains exactly one `code`.

## 17. Cross-cutting rules

### 17.1 Time and expiry

- All timestamps are UTC; Dhaka is UTC+6 with no DST.
- `holdExpiresAt` is authoritative. Reads treat an expired hold as `expired` even before the sweeper persists it.
- The booking confirmation path requires `holdExpiresAt > now`; a verified payment that arrives late is refunded, never used to revive a terminal booking.
- `holdSecondsRemaining` is computed server-side; clients never send their own clock.

### 17.2 Concurrency

- Booking creation and seat acquisition share one MongoDB transaction with snapshot read concern and majority write concern.
- Seat acquisition is a conditional `findOneAndUpdate` per `(scheduleId, seatId)`; no upsert happens inside the transaction.
- Confirmation is serialized on the booking row, then confirms every seat interval; a single miss aborts the whole transaction.
- Duplicate IPNs and reconcile calls use the same conditional finalization; at most one `success` payment exists per booking.
- `E11000` inside a transaction aborts it. The handler inspects the index name at the transaction boundary; it never swallows the error inside the session.

### 17.3 PII and logging

- Never log request bodies for `POST /bookings`, payment validation payloads, or anything containing `idNumber`, `email`, `phone`, or `card_no`.
- Passenger identity numbers are stored in `bookings.passengers` and returned masked.
- Gateway card numbers are discarded at parse time; only `cardType`, `cardIssuer`, `cardBrand`, and a masked last-4 (when the gateway provides it) may be stored.
- Logs include `requestId`, route, status, duration, and a hashed user id — never raw PII.
- Error messages returned to clients are fixed strings; they never interpolate database errors, gateway bodies, or stack traces.

### 17.4 Caching

| Endpoint | Cache-Control |
|---|---|
| `GET /api/v1/stations` | `public, max-age=300` |
| `GET /api/v1/schedules` | `public, max-age=30` |
| `GET /api/v1/schedules/:id` | `public, max-age=60` |
| `GET /api/v1/schedules/:id/seats` | `public, max-age=5`; `private, no-store` when authenticated |
| All booking, payment, admin routes | `private, no-store` |
| `GET /health` | `no-store` |

Availability responses include `asOf` and are advisory. The UI must always re-check at booking time and handle `SEAT_UNAVAILABLE`.

### 17.5 Webhook security

- The IPN route accepts only form-encoded bodies and never reads cookies or `Authorization` as identity.
- `store_id` must match the configured store for the payment's `mode`.
- Confirmation requires a successful Order Validation API call; the IPN payload, `verify_sign`, and the browser redirect are never sufficient.
- Validation requests use the server's store password, a 5-second timeout, and no redirects.
- An optional IP allowlist may be enabled if SSLCommerz publishes stable egress ranges; it is defence in depth, not a replacement for validation.
- The IPN response never echoes booking, passenger, or gateway data.

### 17.6 Refund policy (v1)

| Condition | Refund |
|---|---|
| Cancel `held` booking | No payment captured; no refund |
| Cancel `confirmed`, departure > 24 h | 100% of `totalFare` |
| Cancel `confirmed`, departure 0–24 h | 50% of `totalFare` |
| Departure passed | Not cancellable by passenger |
| Duplicate payment | 100% of the duplicate capture |
| Paid after expiry/cancellation | 100% of the capture |
| Amount/currency mismatch | 100% of the capture, after admin review |
| Schedule cancelled by admin | 100% of `totalFare` |
| Admin override | Explicit `refundAmount`, audited |

Refunds are asynchronous, idempotent per payment, and retried by the outbox with exponential backoff. A failed refund stays `refund_pending`/`failed` and alerts an operator; it is never silently dropped.

### 17.7 Limits

| Limit | Value |
|---|---|
| Passengers per booking | 1–6 |
| Active holds per user | 1 |
| Bookings per user per schedule | 2 (BR14) |
| Payment attempts per booking | 5 |
| Seats per coach | 120 |
| Search page size | 50 |
| Admin page size | 100 |
| JSON body | 1 MB |
| IPN form body | 64 KB |

## 18. Verification items

These are unresolved implementation details; the contract above is written to stay correct regardless of the answer.

1. **Duplicate `tran_id` on re-initiation.** SSLCommerz may reject a second session for the same `tran_id`. The fallback `PNR-R<n>` is documented, but it must be verified against the sandbox merchant account before enabling retries.
2. **IPN retry policy for `404 UNKNOWN_TRANSACTION`.** Confirm whether SSLCommerz retries on 4xx and for how long. The handler is safe either way; only log noise changes.
3. **Gateway session TTL.** `gatewaySessionExpiresAt` is stored as ~30 minutes; confirm the exact value for the merchant account and treat it as advisory, never as a payment deadline.
4. **Refund API availability.** Confirm the SSLCommerz refund endpoint and required identifiers (`bank_tran_id` vs `val_id`) for sandbox and live, and whether partial refunds are supported for the account.
5. **Transaction Query API mapping.** Confirm the response shape used by reconciliation and map it onto the same validation checks as the IPN.
6. **Better Auth model naming.** Verify `modelName`/field mapping so `users`, `sessions`, `accounts`, `verifications`, and `jwks` match `docs/database-design.md`; the API contract does not expose collection names, so this is internal.
7. **Better Auth error passthrough.** Confirm the exact codes for duplicate email (default `422 USER_ALREADY_EXISTS`) and unverified email against the installed version.
8. **Product profile.** Confirm SSLCommerz accepts `product_profile=non-physical-goods` for ticket sales in both sandbox and live; `travel-vertical` requires hotel fields in v4.
9. **Next.js rewrite and cookies.** Verify the `Set-Cookie` domain/path through the rewrite, and the `SameSite` behaviour on the gateway return POST.
10. **IPN IP allowlist.** Determine whether SSLCommerz publishes stable egress ranges; only then enable the optional allowlist.

## 19. Related documents

- `docs/database-design.md` — collections, indexes, status transitions, transactional finalization, concurrent IPN handling.
- `docs/architecture.md` — modules, auth, SSLCommerz integration, deployment, supersessions.
- `docs/business-rules.md` — BR1–BR39.
- `docs/SCHEMA.md` — concise collection index.
- `docs/ui-ux.md` — screens and client states that consume these endpoints.
- `docs/seat-allocation.md` — concurrency goals and test cases.



