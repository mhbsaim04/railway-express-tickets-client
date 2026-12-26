# MongoDB Database Design — Railway Express Tickets

Status: authoritative schema for implementation. It supersedes the earlier draft in this file and the summary in `docs/SCHEMA.md`. Read together with `docs/architecture.md` (module behaviour) and `docs/business-rules.md` (BR1–BR39).

Native MongoDB driver only — no Mongoose, no Prisma. Every write goes through the Express API; the Next.js client never touches MongoDB.

---

## 1. Conventions

| Topic | Decision |
|---|---|
| IDs | `ObjectId` for all project collections. Better Auth collections also use `ObjectId` when the adapter is configured to preserve `_id` (verification item in `docs/architecture.md` §11). |
| Timestamps | `Date`, always UTC. Display in `Asia/Dhaka` (UTC+6). |
| Money | `Decimal128` with 2 decimal places. Never `double`. Compare by converting to integer paisa (see §14). |
| Currency | `BDT` only in v1. Stored explicitly on every money-bearing document. |
| Enums | Lowercase `snake_case`, validated by Zod at the API boundary and by `$jsonSchema` validators where practical. |
| Collection names | Plural `snake_case`. |
| Deletes | No hard deletes for documents referenced by bookings, payments, or audit. Use `active: false` for catalog retirement. |
| Auth ownership | Better Auth owns `users`, `sessions`, `accounts`, `verifications`, `jwks`. Application code reads them but does not hand-write auth state. |
| Seat holds | Holds are **intervals inside `seat_inventory`**. There is no separate `seat_holds` collection; see §7. |
| PII | Passenger names, ID numbers, emails, and phone numbers are PII. Never log them, never return them to non-owners, and redact gateway payloads before storage. |

MongoDB has no foreign keys. Referential integrity is enforced by:

1. Writing related documents in one transaction.
2. Never deleting referenced catalog documents (soft delete instead).
3. Validating referenced IDs against their collection before insert.
4. Treating `bookingId`, `paymentId`, `scheduleId`, and `seatId` as immutable once written.

---

## 2. Collection map

| Collection | Owner | Purpose | Growth |
|---|---|---|---|
| `users` | Better Auth + app role field | Identity and role | Low |
| `sessions` | Better Auth | Login sessions (TTL) | Bounded by TTL |
| `accounts` | Better Auth | Credential/OAuth account records | Low |
| `verifications` | Better Auth | Email/OTP verification tokens (TTL) | Bounded by TTL |
| `jwks` | Better Auth JWT plugin | Signing keys for JWKS | Very low |
| `stations` | Admin | Station catalog | Low |
| `routes` | Admin | Ordered stops + denormalized station pairs | Low |
| `trains` | Admin | Train catalog | Low |
| `coaches` | Admin | Coach layout per train | Low |
| `seats` | Admin | Physical seats per coach | Low |
| `schedules` | Admin | Dated departures and class fares | Medium |
| `bookings` | Booking service | Booking + embedded passengers | High |
| `booking_quotas` | Booking service | Per-user/per-schedule booking counters (BR14) | Medium |
| `booking_events` | Booking service | Append-only booking audit trail | High |
| `seat_inventory` | Inventory service | One document per schedule+seat, holds intervals | High |
| `payments` | Payment service | One document per SSLCommerz attempt | High |
| `refunds` | Payment service | Refund attempts and outcomes | Medium |
| `payment_events` | Payment service | Append-only payment/IPN audit trail | High |
| `outbox` | Platform | Durable side-effect queue (ticket, email, refund, alert) | High |
| `audit_logs` | Admin | Admin mutation audit | Medium |

---

## 3. ER diagram

`PASSENGERS` is an embedded array shown as an entity for readability; `routes.stops` and `seat_inventory.intervals` are embedded and shown as array attributes. None of them are standalone collections in v1. In the diagram, `id` means MongoDB `_id`.

```mermaid
erDiagram
  USERS ||--o{ SESSIONS : has
  USERS ||--o{ ACCOUNTS : has
  USERS ||--o{ BOOKINGS : places
  USERS ||--o{ AUDIT_LOGS : acts_in

  STATIONS }o--o{ ROUTES : "stops (embedded)"
  TRAINS ||--o{ COACHES : owns
  COACHES ||--o{ SEATS : contains
  TRAINS ||--o{ SCHEDULES : runs
  ROUTES ||--o{ SCHEDULES : templates

  SCHEDULES ||--o{ BOOKINGS : sold_on
  SCHEDULES ||--o{ SEAT_INVENTORY : tracks
  SEATS ||--o{ SEAT_INVENTORY : stock

  BOOKINGS ||--o{ PASSENGERS : embeds
  BOOKINGS ||--o{ SEAT_INVENTORY : holds
  BOOKINGS ||--o{ PAYMENTS : billed_by
  BOOKINGS ||--o{ BOOKING_EVENTS : emits
  BOOKINGS ||--o{ OUTBOX : queues
  USERS ||--o{ BOOKING_QUOTAS : has
  SCHEDULES ||--o{ BOOKING_QUOTAS : has

  PAYMENTS ||--o| REFUNDS : refunds
  BOOKINGS ||--o{ REFUNDS : refunded_by
  PAYMENTS ||--o{ PAYMENT_EVENTS : emits

  USERS {
    ObjectId id PK
    string email UK
    string name
    string role
    boolean emailVerified
    date createdAt
  }
  SESSIONS {
    ObjectId id PK
    ObjectId userId FK
    string token UK
    date expiresAt
    string ipAddress
  }
  ACCOUNTS {
    ObjectId id PK
    ObjectId userId FK
    string providerId
    string accountId
    string password
  }
  STATIONS {
    ObjectId id PK
    string code UK
    string name
    string city
  }
  ROUTES {
    ObjectId id PK
    string name
    array stops
    array pairs
    decimal totalDistanceKm
  }
  TRAINS {
    ObjectId id PK
    string number UK
    string name
    boolean active
  }
  COACHES {
    ObjectId id PK
    ObjectId trainId FK
    string code
    string class
    int seatCount
  }
  SEATS {
    ObjectId id PK
    ObjectId coachId FK
    string seatNumber
    string class
  }
  SCHEDULES {
    ObjectId id PK
    ObjectId trainId FK
    ObjectId routeId FK
    date date
    date departureTime
    string status
    object fareByClass
  }
  BOOKINGS {
    ObjectId id PK
    string pnr UK
    ObjectId userId FK
    ObjectId scheduleId FK
    string status
    string paymentStatus
    decimal totalFare
    date holdExpiresAt
    int version
  }
  PASSENGERS {
    ObjectId passengerId PK
    string name
    ObjectId seatId FK
    decimal fare
  }
  SEAT_INVENTORY {
    ObjectId id PK
    ObjectId scheduleId FK
    ObjectId seatId FK
    array intervals
    int version
  }
  PAYMENTS {
    ObjectId id PK
    ObjectId bookingId FK
    string transactionId UK
    string pnr
    decimal amount
    string currency
    string status
    string valId
    string ipnState
    boolean active
    int version
  }
  REFUNDS {
    ObjectId id PK
    ObjectId paymentId FK
    string refundTranId UK
    decimal amount
    string status
  }
  BOOKING_EVENTS {
    ObjectId id PK
    string dedupeKey UK
    ObjectId bookingId FK
    string type
    date createdAt
  }
  PAYMENT_EVENTS {
    ObjectId id PK
    string dedupeKey UK
    string transactionId FK
    string type
    date createdAt
  }
  OUTBOX {
    ObjectId id PK
    string dedupeKey UK
    string type
    string status
    date nextAttemptAt
  }
  BOOKING_QUOTAS {
    ObjectId id PK
    ObjectId userId FK
    ObjectId scheduleId FK
    int heldCount
    int confirmedCount
  }
  AUDIT_LOGS {
    ObjectId id PK
    ObjectId actorId FK
    string action
    string entityType
    ObjectId entityId
    date createdAt
  }
  VERIFICATIONS {
    ObjectId id PK
    string identifier
    string value
    date expiresAt
  }
  JWKS {
    ObjectId id PK
    string publicKey
    string privateKey
    date createdAt
  }
```

Relationship summary:

| Relationship | Cardinality | Notes |
|---|---|---|
| `users` → `sessions` | 1:N | TTL-bound |
| `users` → `accounts` | 1:N | credential/OAuth providers |
| `users` → `bookings` | 1:N | owner |
| `users` → `booking_quotas` | 1:N | per schedule |
| `stations` ↔ `routes` | N:N | via embedded `stops` |
| `trains` → `coaches` | 1:N | physical stock |
| `coaches` → `seats` | 1:N | physical stock |
| `trains` → `schedules` | 1:N | departure instances |
| `routes` → `schedules` | 1:N | route template |
| `schedules` → `bookings` | 1:N | sold bookings |
| `schedules` → `seat_inventory` | 1:N | one per seat |
| `seats` → `seat_inventory` | 1:N | one per schedule |
| `bookings` → `seat_inventory` | 1:N | via `intervals.bookingId` |
| `bookings` → `passengers` | 1:N | embedded, 1–6 |
| `bookings` → `payments` | 1:N | one per attempt |
| `payments` → `refunds` | 1:0..1 | one refund obligation per payment in v1 |
| `bookings` → `booking_events` | 1:N | append-only |
| `payments` → `payment_events` | 1:N | append-only |
| `bookings` → `outbox` | 1:N | ticket/email/refund jobs |

---

## 4. Authentication collections (Better Auth owned)

These collections follow Better Auth's schema. Configure `modelName` so Better Auth uses `users` and `sessions`; do not build parallel auth tables.

### 4.1 `users`

| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | PK |
| `name` | string | 1–120 chars |
| `email` | string | lowercase, unique |
| `emailVerified` | boolean | default `false` |
| `image` | string \| null | optional avatar URL |
| `role` | string | `passenger` \| `admin` \| `operator`; server-owned, `input: false`, default `passenger` |
| `createdAt` | Date | |
| `updatedAt` | Date | |

Indexes:

- `{ email: 1 }` unique.
- `{ role: 1 }` for admin listings.

Rules:

- `role` is never accepted from registration or profile update input.
- Role changes happen only through the admin API and are audit-logged.
- A demoted admin's existing JWT may still carry the old role for up to 15 minutes; sensitive admin writes re-read `users.role` and reject mismatches.

### 4.2 `sessions`

| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | PK |
| `userId` | ObjectId | ref `users._id` |
| `token` | string | unique session token |
| `expiresAt` | Date | TTL |
| `ipAddress` | string \| null | Better Auth field name (not `ip`) |
| `userAgent` | string \| null | |
| `createdAt` | Date | |
| `updatedAt` | Date | |

Indexes:

- `{ token: 1 }` unique.
- `{ userId: 1 }`.
- `{ expiresAt: 1 }` TTL, `expireAfterSeconds: 0`.

Rules:

- Session fallback (when JWKS is unavailable) uses `auth.api.getSession()`, which validates this collection.
- A raw token lookup is allowed only as a last resort and must check `expiresAt`.

### 4.3 `accounts`

| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | PK |
| `userId` | ObjectId | ref `users._id` |
| `accountId` | string | provider account id |
| `providerId` | string | `credential` for email/password |
| `password` | string \| null | hashed by Better Auth; never returned |
| `accessToken` / `refreshToken` / `idToken` | string \| null | OAuth only |
| `accessTokenExpiresAt` / `refreshTokenExpiresAt` | Date \| null | OAuth only |
| `scope` | string \| null | OAuth only |
| `createdAt` / `updatedAt` | Date | |

Indexes:

- `{ providerId: 1, accountId: 1 }` unique.
- `{ userId: 1 }`.

This collection replaces the earlier `users.passwordHash` field in `docs/SCHEMA.md`.

### 4.4 `verifications`

| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | PK |
| `identifier` | string | email or token identifier |
| `value` | string | verification secret/hash |
| `expiresAt` | Date | TTL |
| `createdAt` | Date | |
| `updatedAt` | Date | |

Indexes:

- `{ identifier: 1 }`.
- `{ expiresAt: 1 }` TTL, `expireAfterSeconds: 0`.

### 4.5 `jwks`

Better Auth's JWT plugin owns this collection.

| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | PK |
| `publicKey` | string | public JWK material |
| `privateKey` | string | encrypted/sensitive; never exposed |
| `createdAt` | Date | key creation |

Indexes: adapter-managed. Do not hand-roll key rotation.

## 5. Catalog collections

### 5.1 `stations`

| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | PK |
| `code` | string | uppercase, 3–5 chars, unique (e.g. `DAC`) |
| `name` | string | required |
| `city` | string | required |
| `active` | boolean | default `true` |
| `createdAt` / `updatedAt` | Date | |

Indexes:

- `{ code: 1 }` unique.
- `{ city: 1, active: 1 }`.

### 5.2 `routes`

| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | PK |
| `name` | string | human label |
| `stops` | array | ordered, at least 2 entries |
| `stops[].stationId` | ObjectId | ref `stations` |
| `stops[].sequence` | int | 0..n, strictly ascending |
| `stops[].distanceKm` | Decimal128 | cumulative from origin |
| `stops[].arrivalOffsetMin` | int | minutes from origin departure |
| `stops[].departureOffsetMin` | int | minutes from origin departure |
| `pairs` | array | generated for every ordered station pair |
| `pairs[].fromStationId` | ObjectId | |
| `pairs[].toStationId` | ObjectId | |
| `pairs[].fromIdx` / `toIdx` | int | segment bounds |
| `pairs[].distanceKm` | Decimal128 | `to.distanceKm - from.distanceKm` |
| `totalDistanceKm` | Decimal128 | last stop distance |
| `active` | boolean | default `true` |
| `createdAt` / `updatedAt` | Date | |

Indexes:

- `{ "pairs.fromStationId": 1, "pairs.toStationId": 1 }` for origin→destination search.
- `{ "stops.stationId": 1 }`.
- `{ active: 1 }`.

Rules:

- `stops.length >= 2`, sequences strictly ascending, first stop `departureOffsetMin = 0`.
- `pairs` is regenerated on every route write in the same operation; it is a derived cache, never hand-edited.
- A route is never deleted while a schedule references it; retire with `active: false`.

### 5.3 `trains`

| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | PK |
| `number` | string | unique, e.g. `701` |
| `name` | string | required |
| `operator` | string | |
| `active` | boolean | default `true` |
| `createdAt` / `updatedAt` | Date | |

Indexes:

- `{ number: 1 }` unique.
- `{ active: 1 }`.

### 5.4 `coaches`

| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | PK |
| `trainId` | ObjectId | ref `trains` |
| `code` | string | e.g. `S1`, unique within train |
| `class` | string | `general` \| `sleeper` \| `ac` \| `business` |
| `seatCount` | int | 1–120 |
| `layout` | object | seat grid JSON: `{ rows, columns, aisleAfter }` |
| `active` | boolean | default `true` |
| `createdAt` / `updatedAt` | Date | |

Indexes:

- `{ trainId: 1, code: 1 }` unique.
- `{ trainId: 1, class: 1 }`.

### 5.5 `seats`

Seats are physical stock per train coach. They are **not** per-schedule. Availability per departure lives in `seat_inventory`.

| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | PK |
| `trainId` | ObjectId | denormalized for queries |
| `coachId` | ObjectId | ref `coaches` |
| `seatNumber` | string | e.g. `12A` |
| `class` | string | denormalized from coach |
| `position` | object | `{ row, column }` for the seat map |
| `active` | boolean | default `true` |
| `createdAt` / `updatedAt` | Date | |

Indexes:

- `{ coachId: 1, seatNumber: 1 }` unique.
- `{ trainId: 1, class: 1, active: 1 }`.

### 5.6 `schedules`

| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | PK |
| `trainId` | ObjectId | ref `trains` |
| `routeId` | ObjectId | ref `routes` |
| `date` | Date | date-only key: UTC midnight of the Dhaka service date. Never interpreted as an instant. |
| `departureTime` | Date | real UTC instant of origin departure |
| `arrivalTime` | Date | real UTC instant of destination arrival |
| `status` | string | `scheduled` \| `cancelled` \| `completed` |
| `fareByClass` | object | `{ general, sleeper, ac, business }` as `Decimal128` |
| `currency` | string | `BDT` |
| `version` | int | optimistic concurrency for admin edits |
| `createdAt` / `updatedAt` | Date | |

Indexes:

- `{ trainId: 1, departureTime: 1 }` unique — catches exact duplicate departures.
- `{ routeId: 1, date: 1 }`.
- `{ status: 1, date: 1 }`.
- `{ departureTime: 1 }` for "upcoming" scans.

Rules:

- Only `scheduled` schedules are bookable (BR3).
- `arrivalTime > departureTime`.
- The admin service also checks BR4 (no overlapping time range for the same train). A unique index alone cannot enforce range overlap.
- `date` is a grouping key; all "is it in the future / today" logic uses `departureTime` instants and the Dhaka UTC+6 offset.

---

## 6. Bookings and passengers

### 6.1 `bookings`

| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | PK |
| `pnr` | string | 8-char Crockford base32, unique, ≤ 30 chars (see §6.3) |
| `userId` | ObjectId | ref `users._id` |
| `scheduleId` | ObjectId | ref `schedules._id` |
| `status` | string | `held` \| `confirmed` \| `cancelled` \| `expired` |
| `paymentStatus` | string | `pending` \| `paid` \| `refund_pending` \| `refunded` \| `partially_refunded` |
| `seatIds` | array<ObjectId> | one per passenger, 1–6 |
| `segments` | array | `{ seatId, fromIdx, toIdx, distanceKm, fare }` |
| `passengers` | array | embedded, see §6.2 |
| `journey` | object | immutable snapshot: train number/name, origin/destination names, departure/arrival, class |
| `contact` | object | `{ name, email, phone }` for ticket delivery |
| `fareBreakdown` | object | `{ subtotal, taxRate, taxAmount, discount, total }` |
| `totalFare` | Decimal128 | server-computed; source of truth for payment amount |
| `currency` | string | `BDT` |
| `holdExpiresAt` | Date | required while `held`; 10 minutes after creation |
| `activePaymentId` | ObjectId \| null | latest payment attempt |
| `successfulPaymentId` | ObjectId \| null | the one successful payment |
| `idempotencyKey` | string | client `Idempotency-Key` |
| `idempotencyPayloadHash` | string | SHA-256 of canonical request body |
| `version` | int | optimistic concurrency, starts at 0 |
| `confirmedAt` / `paidAt` / `cancelledAt` | Date \| null | |
| `cancellation` | object \| null | `{ reason, requestedBy, refundPolicy, refundAmount }` |
| `createdAt` / `updatedAt` | Date | |

Indexes:

- `{ pnr: 1 }` unique.
- `{ userId: 1, idempotencyKey: 1 }` unique partial `{ idempotencyKey: { $type: "string" } }` — scoped per user.
- `{ userId: 1 }` unique partial `{ status: "held" }` — enforces BR13 (one active hold per user) at the database level.
- `{ userId: 1, createdAt: -1 }`.
- `{ scheduleId: 1, status: 1 }`.
- `{ status: 1, holdExpiresAt: 1 }` for the expiry sweeper.
- `{ "passengers.idNumber": 1 }` optional, only if support workflows require it (PII index).

Rules:

- `totalFare` is computed from `schedules.fareByClass` and stored as a snapshot. It is never trusted from the client.
- `paymentStatus` is a summary mirror; the `payments` collection is the per-attempt source of truth. Both are updated in the same transaction.
- Invariants: `status = confirmed` ⇔ `paymentStatus = paid`; `status = held` ⇔ `paymentStatus = pending`; `status = cancelled` with a refund obligation ⇒ `refund_pending`/`partially_refunded`/`refunded`. An admin override with no refund records `cancellation.refundPolicy = "none"` and may keep `paymentStatus = paid`.
- `pnr` and `segments`/`passengers` are immutable after creation. Cancellation changes status only.
- `seatIds` is a derived convenience copy of `segments[].seatId`; `segments` is authoritative for segment bounds and fare.

### 6.2 Passengers (embedded)

`passengers` is an array inside `bookings`, not a separate collection.

| Field | Type | Notes |
|---|---|---|
| `passengerId` | ObjectId | stable id for ticket/QR references |
| `name` | string | 1–120 |
| `age` | int | 0–120 |
| `gender` | string | `male` \| `female` \| `other` |
| `idType` | string | `nid` \| `passport` \| `birth_registration` |
| `idNumber` | string | PII, redacted in logs |
| `seatId` | ObjectId | ref `seats._id` |
| `fare` | Decimal128 | per-seat fare snapshot |

Why embedded:

- A booking always reads/writes all passengers at once.
- The 1–6 limit keeps the document small (well under 16 MB).
- Atomic confirmation with the booking requires no cross-collection join.
- Tickets are per booking; there is no cross-booking passenger query in v1.

If a future requirement needs a global passenger registry, add a separate collection fed from the outbox; do not normalize now.

### 6.3 PNR format (hard constraint)

SSLCommerz `tran_id` must be unique and at most 30 characters. The approved design uses the PNR as `tran_id`.

| Property | Decision |
|---|---|
| Alphabet | Crockford base32: `0123456789ABCDEFGHJKMNPQRSTVWXYZ` (excludes `I`, `L`, `O`, `U`) |
| Length | exactly 8 characters |
| Regex | `^[0-9A-HJKMNP-TV-Z]{8}$` |
| Generation | `crypto.randomBytes` mapped to the alphabet, rejection sampling to avoid modulo bias |
| Collision handling | retry insert up to 5 times on `E11000` for `bookings.pnr`; after that return `503` |
| Case | stored and compared uppercase only |
| Separator | PNR never contains `-`; hyphens belong to retry transaction IDs |

Why 8 characters is safe:

- `32^8 = 1,099,511,627,776` combinations.
- 8 ≤ 30, so `tran_id = pnr` always satisfies SSLCommerz.
- With 1,000,000 bookings the birthday collision probability is still below 0.05%, and the unique index plus retry handles it deterministically.

Retry attempts:

- Attempt 1: `transactionId = pnr` → 8 chars.
- Attempt `n ≥ 2`: `transactionId = ${pnr}-R${n}` → 11 chars for `n ≤ 99`.
- Enforce `transactionId.length <= 30` in Zod and in the collection validator.
- Because PNR cannot contain `-`, a retry id can never collide with a different booking's PNR.

### 6.4 `booking_quotas` (BR14)

A counter document makes "max 2 bookings per user per schedule" atomic without a read-then-write race.

| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | PK |
| `userId` | ObjectId | ref `users` |
| `scheduleId` | ObjectId | ref `schedules` |
| `heldCount` | int | starts at 0 |
| `confirmedCount` | int | starts at 0 |
| `version` | int | |
| `updatedAt` | Date | |

Indexes:

- `{ userId: 1, scheduleId: 1 }` unique.

Booking creation:

1. Ensure the quota document exists with an idempotent upsert **outside** the booking transaction (or catch `E11000` at the transaction boundary and restart the whole transaction). An `E11000` inside a transaction aborts it, so it cannot be ignored in place.
2. Inside the transaction, `findOneAndUpdate` with `{ $expr: { $lt: [ { $add: ["$heldCount", "$confirmedCount"] }, 2 ] } }` and `$inc: { heldCount: 1 }`.
3. If no match, abort with `409 BOOKING_LIMIT_REACHED`.
4. On `held → confirmed`, run `$inc: { heldCount: -1, confirmedCount: 1 }` in the confirmation transaction.
5. On expiry/cancel of a held booking, `$inc: { heldCount: -1 }`; on cancellation of a confirmed booking, `$inc: { confirmedCount: -1 }`.

`bookings` remains the source of truth; the quota can be rebuilt by aggregating active bookings if it ever drifts.

### 6.5 `booking_events`

Append-only audit trail for booking state changes.

| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | PK |
| `bookingId` | ObjectId | ref `bookings` |
| `type` | string | `created` \| `seats_held` \| `confirmed` \| `expired` \| `cancelled` \| `refund_queued` \| `refunded` |
| `fromStatus` / `toStatus` | string \| null | |
| `actor` | object | `{ type: user\|admin\|system, userId? }` |
| `paymentId` | ObjectId \| null | |
| `metadata` | object | small, redacted |
| `dedupeKey` | string | deterministic, unique |
| `createdAt` | Date | |

Indexes:

- `{ dedupeKey: 1 }` unique — e.g. `booking:<id>:confirmed`.
- `{ bookingId: 1, createdAt: 1 }`.

## 7. Seat holds and inventory

### 7.1 `seat_inventory`

One document per `(scheduleId, seatId)`. Holds and confirmed reservations are intervals inside that document. This is the only double-booking guard.

When an admin publishes a schedule, the service bulk-creates one document per seat with `intervals: []`, keyed by `(scheduleId, seatId)`. This is idempotent and makes acquisition a pure conditional update; it removes the in-transaction upsert race entirely. A missing document is treated as a data-integrity fault and repaired, not as "available".

| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | PK |
| `scheduleId` | ObjectId | ref `schedules` |
| `seatId` | ObjectId | ref `seats` |
| `trainId` | ObjectId | denormalized |
| `coachId` | ObjectId | denormalized |
| `class` | string | denormalized from seat |
| `intervals` | array | see §7.2 |
| `version` | int | incremented on every interval write |
| `createdAt` / `updatedAt` | Date | |

Interval shape:

| Field | Type | Notes |
|---|---|---|
| `bookingId` | ObjectId | ref `bookings` |
| `paymentId` | ObjectId \| null | set on confirmation |
| `fromIdx` / `toIdx` | int | segment `[fromIdx, toIdx)`, `fromIdx < toIdx` |
| `status` | string | `held` \| `confirmed` |
| `heldUntil` | Date \| null | required for `held`; `null` for `confirmed` |
| `createdAt` | Date | |
| `confirmedAt` | Date \| null | |

Indexes:

- `{ scheduleId: 1, seatId: 1 }` unique.
- `{ scheduleId: 1, class: 1 }` for availability counts.
- `{ "intervals.bookingId": 1 }` for release/confirm by booking.

### 7.2 Availability invariant

A seat is available for `[fromIdx, toIdx)` on a schedule when its document has **no** interval that:

- overlaps (`interval.fromIdx < toIdx && interval.toIdx > fromIdx`), and
- is either `confirmed`, or `held` with `heldUntil > now`.

Expired holds are ignored by reads immediately, even before the sweeper removes them. This makes expiry correct on Vercel where a 30-second cron is impossible.

### 7.3 Atomic acquire

```js
const now = new Date();
const heldUntil = new Date(now.getTime() + 10 * 60 * 1000);

async function acquireSeat({ scheduleId, seatId, bookingId, fromIdx, toIdx, session }) {
  return seatInventory.findOneAndUpdate(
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
      $push: {
        intervals: {
          bookingId,
          paymentId: null,
          fromIdx,
          toIdx,
          status: "held",
          heldUntil,
          createdAt: now,
          confirmedAt: null
        }
      },
      $inc: { version: 1 },
      $set: { updatedAt: now }
    },
    { returnDocument: "after", session }
  );
}
```

- `null` result → `409 SEAT_UNAVAILABLE` for that segment.
- Concurrent writes to the same seat serialize on one document.
- Non-overlapping segments on the same seat are allowed (BR18).
- **No upsert inside the booking transaction.** An in-transaction `E11000` aborts the transaction, so retrying the same session is invalid. Schedule publish pre-creates every document (§7.1); a missing document is a data-integrity fault (`INVENTORY_NOT_SEEDED`), repaired outside the transaction before the booking is retried.
- If a document is missing, create it with an idempotent upsert **outside** the transaction, then restart the whole transaction. Never treat the insert race as a successful hold.

### 7.4 Multi-seat booking transaction

1. Start a transaction with `readConcern: "snapshot"`, `writeConcern: { w: "majority" }`.
2. Sort `seatIds` ascending before acquiring, to reduce write conflicts between two multi-seat bookings.
3. Acquire each seat with §7.3.
4. If any returns `null`, abort the transaction → all partial holds roll back.
5. Insert the booking (with quota increment and `booking_events`) in the same transaction.
6. Commit. Retry on `TransientTransactionError` / `UnknownTransactionCommitResult` (max 3).

On `E11000` for `pnr`, regenerate the PNR and retry the whole transaction. On `E11000` for `idempotencyKey`, return the existing booking. On `E11000` for the `userId` partial unique index, return `409 ACTIVE_HOLD_EXISTS` (BR13). Any other duplicate-key error aborts the transaction; inspect the index name before mapping it to a response.

### 7.5 Confirm, release, and expiry

Confirm one interval:

```js
await seatInventory.updateOne(
  {
    scheduleId,
    seatId,
    intervals: {
      $elemMatch: { bookingId, status: "held", heldUntil: { $gt: now } }
    }
  },
  {
    $set: {
      "intervals.$.status": "confirmed",
      "intervals.$.heldUntil": null,
      "intervals.$.confirmedAt": now,
      "intervals.$.paymentId": paymentId
    },
    $inc: { version: 1 }
  },
  { session }
);
```

If `modifiedCount !== 1`, abort the confirmation transaction. A booking is never confirmed with a missing seat.

Release:

- Cancel: `$pull: { intervals: { bookingId } }`.
- Expiry: `$pull: { intervals: { status: "held", heldUntil: { $lte: now } } }`.
- Audit is preserved in `booking_events`, so pulling intervals does not lose the record.

Expiry must update three things atomically: booking status, seat intervals, and the quota counters. Do not use a blind `updateMany` for the whole transition.

```js
async function expireBooking(bookingId, now) {
  return withTransaction(async (session) => {
    const booking = await bookings.findOne({ _id: bookingId }, { session });
    if (!booking || booking.status !== "held" || booking.holdExpiresAt > now) return;

    const updated = await bookings.updateOne(
      { _id: bookingId, status: "held", holdExpiresAt: { $lte: now } },
      { $set: { status: "expired" }, $inc: { version: 1 } },
      { session }
    );
    if (updated.modifiedCount !== 1) return; // lost the race; already handled

    await bookingQuotas.updateOne(
      { userId: booking.userId, scheduleId: booking.scheduleId },
      { $inc: { heldCount: -1 } },
      { session }
    );
    await seatInventory.updateMany(
      { scheduleId: booking.scheduleId, "intervals.bookingId": booking._id },
      { $pull: { intervals: { bookingId: booking._id, status: "held" } } },
      { session }
    );
    await recordBookingEvent(session, booking._id, "expired");
  });
}
```

The sweeper selects expired candidates in batches and calls `expireBooking` for each. Lazy reads that observe `holdExpiresAt <= now` call the same idempotent function best-effort; if it loses the race, it is a no-op. Seat cleanup by `updateMany` alone is not sufficient because it would leave the quota and booking state inconsistent.

### 7.6 Why there is no `seat_holds` collection

The earlier draft used separate hold documents plus an overlap query. Under snapshot isolation, two transactions can each see no overlap and insert different hold documents, so both commit. A unique index on `(scheduleId, seatId, fromIdx, toIdx)` only catches exact duplicates, not partial overlaps.

Do not reintroduce `seat_holds` or a `seats.status` field as a second source of truth. Availability is derived from `seat_inventory.intervals`; `seats` holds physical stock only.

---

## 8. Payments

### 8.1 `payments`

One document per SSLCommerz attempt. `transactionId` is the gateway `tran_id`.

| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | PK |
| `bookingId` | ObjectId | ref `bookings` |
| `pnr` | string | snapshot of `bookings.pnr` |
| `userId` | ObjectId | snapshot for owner/admin queries |
| `provider` | string | `sslcommerz` |
| `mode` | string | `sandbox` \| `live` — must match the server config |
| `storeId` | string | snapshot of the configured store; used to reject foreign IPNs |
| `transactionId` | string | SSLCommerz `tran_id`, unique, ≤ 30 chars |
| `attemptNumber` | int | 1..n, unique per booking |
| `idempotencyKey` | string | client `Idempotency-Key` for initiation |
| `idempotencyPayloadHash` | string | SHA-256 of canonical request body |
| `amount` | Decimal128 | must equal `bookings.totalFare` at initiation |
| `currency` | string | `BDT` |
| `status` | string | see §9.2 |
| `fundsCaptured` | boolean | true when validation says money moved |
| `active` | boolean | true only for the current attempt |
| `leaseUntil` | Date \| null | initiation lease, ~30 s |
| `sessionKey` | string \| null | SSLCommerz `sessionkey` |
| `gatewayUrl` | string \| null | `GatewayPageURL` |
| `gatewaySessionExpiresAt` | Date \| null | gateway session TTL (~30 min) |
| `valId` | string \| null | SSLCommerz validation id |
| `bankTranId` | string \| null | bank transaction id |
| `cardType` / `cardIssuer` | string \| null | non-sensitive metadata |
| `cardMasked` | string \| null | last 4 only, never full PAN |
| `riskLevel` / `riskTitle` | int / string \| null | from validation |
| `gatewayResponse` | object | latest redacted IPN fields |
| `validationResponse` | object | redacted Order Validation API result |
| `ipnPayloadHash` | string \| null | SHA-256 of the raw form body, for diagnostics |
| `ipnState` | string | `none` \| `received` \| `validating` \| `validated` \| `rejected` \| `error` |
| `ipnAttempts` | int | number of IPN deliveries processed |
| `ipnReceivedAt` | Date \| null | |
| `ipnProcessedAt` | Date \| null | |
| `ipnLastStatus` | string \| null | raw gateway status (`VALID`, `FAILED`, ...) |
| `ipnLastError` | string \| null | redacted error code/message |
| `failureCode` | string \| null | e.g. `amount_mismatch`, `validation_rejected` |
| `refundStatus` | string | `none` \| `pending` \| `processing` \| `refunded` \| `failed` |
| `refundedAmount` | Decimal128 | starts at 0 |
| `paidAt` | Date \| null | |
| `version` | int | optimistic concurrency |
| `createdAt` / `updatedAt` | Date | |

Indexes:

- `{ transactionId: 1 }` unique — the IPN lookup key and the primary replay guard.
- `{ bookingId: 1, attemptNumber: 1 }` unique.
- `{ bookingId: 1 }` unique partial `{ active: true }` — at most one active attempt per booking.
- `{ bookingId: 1 }` unique partial `{ status: "success" }` — at most one successful payment per booking.
- `{ userId: 1, idempotencyKey: 1 }` unique partial `{ idempotencyKey: { $type: "string" } }` — scoped per user.
- `{ valId: 1 }` unique partial `{ valId: { $type: "string" } }`.
- `{ bankTranId: 1 }` unique partial `{ bankTranId: { $type: "string" } }`.
- `{ bookingId: 1, createdAt: -1 }`.
- `{ status: 1, createdAt: -1 }`.
- `{ ipnState: 1, updatedAt: 1 }` for operational dashboards.

Notes:

- The document is written **before** calling SSLCommerz, so an IPN can always find it by `transactionId`, even if the initiation response is lost.
- `storeId`, `mode`, `pnr`, `bookingId`, and `amount` are snapshots. Never recompute them from the gateway payload.
- `gatewayResponse` and `validationResponse` store whitelisted, redacted fields only: `status`, `amount`, `currency`, `currency_type`, `currency_amount`, `store_amount`, `bank_tran_id`, `card_type`, `card_issuer`, `risk_level`, `risk_title`, `tran_date`. Never store `card_no`, `store_passwd`, `verify_sign`, or `verify_key`.
- `transactionId` must never be reused by two payment documents. The unique index is the final guard.
- `docs/architecture.md` uses `tranId` as shorthand for `transactionId`, and `rawValidation` for `validationResponse`. The stored field names in this document are canonical.

### 8.2 Multiple payment attempts

Business rules allow retry after a failed or cancelled attempt while the booking hold is still alive (BR24).

| Rule | Implementation |
|---|---|
| One active attempt | `active: true` partial unique index on `bookingId` |
| One row per attempt | unique `(bookingId, attemptNumber)` |
| Unique gateway id per attempt | attempt 1 = `pnr`; attempt `n` = `pnr-Rn` |
| Old attempts kept | never delete; keep `active: false` and terminal status |
| Attempt cap | 5 attempts per booking; then require a new booking |
| Late IPN for an inactive attempt | still processed by `transactionId`; it may confirm the booking if the hold is alive |
| Two attempts both paid | the first confirmation wins; the second becomes `duplicate_success` + refund |
| Captured but unresolved | if any attempt is `review` or `amount_mismatch` with `fundsCaptured: true`, block new initiations (`409 PAYMENT_REVIEW_REQUIRED`) until an admin resolves it |

New attempt flow (transaction):

1. Load booking; require `status: held` and `holdExpiresAt > now`.
2. Set all current `active: true` attempts to `active: false` and `status` to `expired`/`failed` if still `initiated`, unless an unexpired `leaseUntil` exists (then return `409 PAYMENT_INITIATION_IN_PROGRESS`).
3. Insert a new payment with `attemptNumber = last + 1`, `active: true`, `status: "initiating"`, `leaseUntil = now + 30s`.
4. Call SSLCommerz.
5. On success, set `status: "initiated"`, store `sessionKey`, `gatewayUrl`, `gatewaySessionExpiresAt`, clear the lease.
6. On timeout/ambiguous response, keep `initiating` until the lease expires; then query the SSLCommerz Transaction Query API by `transactionId` before creating another attempt.

The `active` flag governs initiation only. Confirmation always resolves by `transactionId`, so an IPN for an older attempt is never dropped.

### 8.3 `refunds`

| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | PK |
| `paymentId` | ObjectId | ref `payments` |
| `bookingId` | ObjectId | ref `bookings` |
| `amount` | Decimal128 | ≤ captured amount |
| `currency` | string | `BDT` |
| `refundTranId` | string | unique, `RF-<pnr>-<n>` (≤ 30) |
| `reason` | string | `customer_cancel` \| `duplicate_payment` \| `paid_after_expiry` \| `schedule_cancelled` \| `admin_override` |
| `status` | string | `pending` \| `processing` \| `succeeded` \| `failed` \| `abandoned` |
| `bankTranId` | string \| null | original bank transaction id |
| `gatewayRef` | string \| null | refund API reference |
| `attempts` | int | |
| `nextAttemptAt` | Date | retry schedule |
| `lastError` | string \| null | redacted |
| `requestedBy` | object | `{ type: system\|admin\|user, userId? }` |
| `createdAt` / `updatedAt` / `processedAt` | Date | |

Indexes:

- `{ refundTranId: 1 }` unique.
- `{ paymentId: 1 }` unique — exactly one refund obligation per payment in v1; retries update that row.
- `{ status: 1, nextAttemptAt: 1 }`.

### 8.4 `payment_events`, `outbox`, and `audit_logs`

`payment_events`:

| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | PK |
| `transactionId` | string | ref `payments.transactionId` |
| `paymentId` | ObjectId | ref `payments` |
| `type` | string | `ipn_received` \| `validated` \| `confirmed` \| `rejected` \| `duplicate_success` \| `refund_queued` \| `refunded` |
| `valId` | string \| null | |
| `dedupeKey` | string | deterministic, unique |
| `metadata` | object | redacted |
| `createdAt` | Date | |

Indexes: `{ dedupeKey: 1 }` unique; `{ transactionId: 1, createdAt: 1 }`.

`outbox`:

| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | PK |
| `type` | string | `ticket_email` \| `refund` \| `admin_alert` \| `booking_email` |
| `dedupeKey` | string | unique, e.g. `refund:<paymentId>` |
| `payload` | object | ids only, no secrets |
| `status` | string | `pending` \| `processing` \| `done` \| `dead` |
| `attempts` | int | |
| `nextAttemptAt` | Date | exponential backoff |
| `lockedUntil` | Date \| null | worker lease |
| `lastError` | string \| null | redacted |
| `createdAt` / `updatedAt` | Date | |

Indexes: `{ dedupeKey: 1 }` unique; `{ status: 1, nextAttemptAt: 1 }`; `{ lockedUntil: 1 }`.

`audit_logs`:

| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | PK |
| `actorId` | ObjectId | ref `users` |
| `actorRole` | string | |
| `action` | string | e.g. `schedule.cancel`, `booking.override` |
| `entityType` / `entityId` | string / ObjectId | |
| `before` / `after` | object | redacted diffs |
| `reason` | string \| null | required for overrides |
| `requestId` | string | correlation id |
| `createdAt` | Date | |

Indexes: `{ actorId: 1, createdAt: -1 }`; `{ entityType: 1, entityId: 1, createdAt: -1 }`.

## 9. Status transitions

### 9.1 Booking status

```mermaid
stateDiagram-v2
  [*] --> held: POST /bookings, seats locked
  held --> confirmed: verified payment before holdExpiresAt
  held --> expired: holdExpiresAt elapsed (lazy or sweeper)
  held --> cancelled: user or admin releases the hold
  confirmed --> cancelled: cancellation and refund
  expired --> [*]
  cancelled --> [*]
```

| From | To | Trigger | Guard | Side effects |
|---|---|---|---|---|
| — | `held` | `POST /bookings` | idempotency, availability, BR11–BR14 | lock intervals, issue PNR, quota +1 |
| `held` | `confirmed` | verified IPN or reconcile | `holdExpiresAt > now`, all intervals held | `paymentStatus: paid`, intervals confirmed, quota held→confirmed, outbox ticket/email |
| `held` | `expired` | TTL, lazy read, sweeper | `holdExpiresAt <= now` | pull intervals, quota -1 |
| `held` | `cancelled` | user/admin releases | status `held` | pull intervals, quota -1 |
| `confirmed` | `cancelled` | cancel request | departure > `now`, refund policy | pull intervals, `refund_pending`, outbox refund |
| `expired` / `cancelled` | — | terminal | — | never confirm |

`paymentStatus` transitions:

| From | To | Trigger |
|---|---|---|
| `pending` | `pending` | failed/cancelled/expired attempt; retry allowed |
| `pending` | `paid` | confirmed booking |
| `paid` | `refund_pending` | cancellation, duplicate payment, or paid-after-expiry |
| `refund_pending` | `refunded` / `partially_refunded` | refund succeeded |
| `refund_pending` | `refund_pending` | refund failed; retry via outbox |

There is no booking-level `failed` status. A failed payment attempt leaves the booking `held` and `pending` so the user can retry (BR24).

### 9.2 Payment status

```mermaid
stateDiagram-v2
  [*] --> initiating: POST /api/payments/checkout
  initiating --> initiated: gateway session created
  initiating --> failed: gateway error or lease lost
  initiated --> success: validation passed and booking confirmed
  initiated --> failed: validation rejected or gateway FAILED
  initiated --> cancelled: customer cancelled
  initiated --> expired: gateway session TTL
  failed --> success: late VALID IPN while hold is alive
  cancelled --> success: late VALID IPN while hold is alive
  expired --> success: late VALID IPN while hold is alive
  initiated --> amount_mismatch: amount or currency differs
  initiated --> duplicate_success: booking already confirmed by another attempt
  initiated --> paid_after_expiry: booking expired or cancelled
  initiated --> review: risk_level 1 or finalize retries exhausted
```

| From | To | Trigger | Guard | Notes |
|---|---|---|---|---|
| — | `initiating` | initiate | booking owner, `held`, hold alive | doc inserted before gateway call |
| `initiating` | `initiated` | gateway `SUCCESS` | `GatewayPageURL` host allowlisted | store session key/url |
| `initiating` | `failed` | gateway error, lease expired | | attempt inactive, retryable |
| `initiated` | `success` | validated finalize | amount/currency/still held | booking confirmed in same tx |
| `initiated` | `failed` | validation rejected / gateway FAILED | | booking stays held |
| `initiated` | `cancelled` | gateway CANCELLED | | booking stays held |
| `initiated` | `expired` | gateway session TTL | | booking stays held |
| `failed` / `cancelled` / `expired` | `success` | late VALID IPN | booking still held | same finalize path |
| `initiated` | `duplicate_success` | another attempt already succeeded | | `fundsCaptured: true`, refund pending |
| `initiated` | `paid_after_expiry` | booking expired/cancelled | | refund pending |
| `initiated` | `amount_mismatch` | validated amount ≠ booking total | | refund if captured, alert admin |
| `initiated` | `review` | `risk_level === 1` or 3 failed finalizations | | manual review, alert admin |

Steady states per attempt: `success`, `failed`, `cancelled`, `expired`, `amount_mismatch`, `duplicate_success`, `paid_after_expiry`, `review`. Only `success` means the booking was confirmed. `failed`/`cancelled`/`expired` may still move to `success` if a late valid IPN arrives while the hold is alive; `review` requires manual resolution.

`refundStatus` lifecycle (separate from payment status):

| From | To | Trigger |
|---|---|---|
| `none` | `pending` | refund required (cancel, duplicate, paid-after-expiry, mismatch) |
| `pending` | `processing` | refund API call started |
| `processing` | `refunded` | gateway confirms |
| `processing` | `failed` | gateway/network error |
| `failed` | `processing` | outbox retry, bounded |

### 9.3 Invariants

1. `bookings.status = confirmed` ⇒ exactly one `payments` row with `status = success` for that booking.
2. `payments.status = success` ⇒ the booking is `confirmed`, or the booking was later cancelled and this payment has a refund obligation (`refundStatus` `pending`/`processing`/`failed`) or is `refunded`.
3. At most one `payments` row per booking has `status = success` (partial unique index).
4. At most one `payments` row per booking has `active = true`.
5. A `seat_inventory` interval with `status = confirmed` has `heldUntil = null` and a non-null `paymentId`.
6. A booking is never confirmed unless **every** seat interval for its `bookingId` was transitioned to `confirmed` in the same transaction.
7. `transactionId` is globally unique and ≤ 30 characters.
8. `bookings.pnr` is globally unique, 8 characters, and is the `transactionId` of attempt 1.

---

## 10. Indexes and constraints

### 10.1 Unique and partial-unique indexes

| Collection | Index | Type | Partial filter | Purpose |
|---|---|---|---|---|
| `users` | `{ email: 1 }` | unique | — | identity |
| `sessions` | `{ token: 1 }` | unique | — | session lookup |
| `accounts` | `{ providerId: 1, accountId: 1 }` | unique | — | provider identity |
| `stations` | `{ code: 1 }` | unique | — | station code |
| `trains` | `{ number: 1 }` | unique | — | train number |
| `coaches` | `{ trainId: 1, code: 1 }` | unique | — | coach code per train |
| `seats` | `{ coachId: 1, seatNumber: 1 }` | unique | — | seat number per coach |
| `schedules` | `{ trainId: 1, departureTime: 1 }` | unique | — | duplicate departure |
| `bookings` | `{ pnr: 1 }` | unique | — | PNR |
| `bookings` | `{ userId: 1, idempotencyKey: 1 }` | unique | `idempotencyKey` is string | booking replay, per user |
| `bookings` | `{ userId: 1 }` | unique | `status: "held"` | one active hold per user (BR13) |
| `booking_quotas` | `{ userId: 1, scheduleId: 1 }` | unique | — | quota counter |
| `seat_inventory` | `{ scheduleId: 1, seatId: 1 }` | unique | — | one doc per seat per trip |
| `payments` | `{ transactionId: 1 }` | unique | — | `tran_id` |
| `payments` | `{ bookingId: 1, attemptNumber: 1 }` | unique | — | attempt numbering |
| `payments` | `{ bookingId: 1 }` | unique | `active: true` | one active attempt |
| `payments` | `{ bookingId: 1 }` | unique | `status: "success"` | one success per booking |
| `payments` | `{ userId: 1, idempotencyKey: 1 }` | unique | `idempotencyKey` is string | initiation replay, per user |
| `payments` | `{ valId: 1 }` | unique | `valId` is string | validation id |
| `payments` | `{ bankTranId: 1 }` | unique | `bankTranId` is string | bank transaction id |
| `refunds` | `{ refundTranId: 1 }` | unique | — | refund idempotency |
| `refunds` | `{ paymentId: 1 }` | unique | — | one refund obligation per payment |
| `booking_events` | `{ dedupeKey: 1 }` | unique | — | event idempotency |
| `payment_events` | `{ dedupeKey: 1 }` | unique | — | event idempotency |
| `outbox` | `{ dedupeKey: 1 }` | unique | — | side-effect idempotency |

### 10.2 Non-unique indexes

| Collection | Index | Purpose |
|---|---|---|
| `sessions` | `{ userId: 1 }` | user sessions |
| `sessions` | `{ expiresAt: 1 }` TTL 0 | cleanup |
| `verifications` | `{ expiresAt: 1 }` TTL 0 | cleanup |
| `routes` | `{ pairs.fromStationId: 1, pairs.toStationId: 1 }` | search |
| `routes` | `{ stops.stationId: 1 }` | station usage |
| `schedules` | `{ routeId: 1, date: 1 }` | date search |
| `schedules` | `{ status: 1, date: 1 }` | bookable trips |
| `schedules` | `{ departureTime: 1 }` | upcoming scans |
| `seat_inventory` | `{ scheduleId: 1, class: 1 }` | availability counts |
| `seat_inventory` | `{ intervals.bookingId: 1 }` | confirm/release by booking |
| `bookings` | `{ userId: 1, createdAt: -1 }` | my bookings |
| `bookings` | `{ scheduleId: 1, status: 1 }` | manifest |
| `bookings` | `{ status: 1, holdExpiresAt: 1 }` | expiry sweeper |
| `bookings` | `{ "passengers.idNumber": 1 }` | optional support lookup (PII) |
| `payments` | `{ bookingId: 1, createdAt: -1 }` | attempt history |
| `payments` | `{ status: 1, createdAt: -1 }` | finance views |
| `payments` | `{ ipnState: 1, updatedAt: 1 }` | IPN operations |
| `refunds` | `{ status: 1, nextAttemptAt: 1 }` | retry worker |
| `outbox` | `{ status: 1, nextAttemptAt: 1 }` | worker polling |
| `audit_logs` | `{ actorId: 1, createdAt: -1 }` | audit by actor |
| `audit_logs` | `{ entityType: 1, entityId: 1, createdAt: -1 }` | audit by entity |

### 10.3 Constraints not expressible as a simple index

| Rule | Enforcement |
|---|---|
| BR4 no overlapping schedules per train | admin service range query inside a transaction |
| BR14 max 2 bookings per user per schedule | `booking_quotas` conditional `$inc` |
| Segment overlap | atomic `seat_inventory` filter (§7.3) |
| Amount equals booking total | compare paisa in the confirmation transaction |
| One active hold per user | partial unique index on `bookings` |
| One success per booking | partial unique index on `payments` |

### 10.4 Validation

- `bookings.pnr` matches `^[0-9A-HJKMNP-TV-Z]{8}$`.
- `payments.transactionId` length 1–30, `^[0-9A-HJKMNP-TV-Z]{8}(-R[0-9]{1,2})?$`.
- `payments.amount > 0` and exactly 2 decimal places; `currency = "BDT"`.
- `segments[].fromIdx < toIdx` and within the route stop count.
- `passengers.length` 1–6; `age` 0–120.
- All status fields restricted to their enum.
- `version` is a non-negative integer.

Optional `$jsonSchema` validators for `payments` and `bookings` mirror the enums and `maxLength: 30` on `transactionId`. Zod remains the primary validator.

---

## 11. Idempotency strategy

### 11.1 Booking creation

- Client sends `Idempotency-Key`.
- `(userId, idempotencyKey)` is unique partial on `bookings`.
- Store `idempotencyPayloadHash` = SHA-256 of the canonical body.
- Replay with the same key and same hash → return the existing booking (`200`).
- Look up `(userId, idempotencyKey)` **before** acquiring seats; only then run the booking transaction.
- Same key with a different hash → `409 IDEMPOTENCY_KEY_REUSED`.
- Concurrent duplicates: one insert wins. The loser's transaction aborts with `E11000`; at the transaction boundary it re-reads by key and returns the winner. Never swallow an `E11000` inside an open transaction.
- The key is scoped per user by the compound unique index (`userId` + `idempotencyKey`), so two users may use the same key.

### 11.2 Payment initiation

- `Idempotency-Key` is required.
- `payments` has a compound unique partial index on (`userId`, `idempotencyKey`).
- Same key + same booking → return the same attempt and `gatewayUrl`.
- Same key + different payload → `409`.
- `active: true` partial unique prevents two live attempts even with different keys.
- Concurrent initiation: loser gets `E11000` on `(bookingId, active)` and returns the winner.
- `initiating` with an unexpired `leaseUntil` → `409 PAYMENT_INITIATION_IN_PROGRESS` or the existing URL.
- Expired lease → query the Transaction Query API before creating a new attempt.

### 11.3 IPN

The IPN handler is idempotent at five layers:

1. **Lookup key** — `payments.transactionId` is unique. One row per `tran_id`.
2. **Early exit** — if `payments.status === "success"` and `ipnState === "validated"`, return `200` without side effects.
3. **Conditional state transition** — every write includes the expected current status/version. A duplicate update matches zero documents and is treated as already processed.
4. **Event dedupe** — `payment_events.dedupeKey` is unique:
   - `ipn:<transactionId>:<valId>:received`
   - `ipn:<transactionId>:<valId>:validated`
   - `payment:<transactionId>:success`
   - `refund:<transactionId>:queued`
   Inside the transaction, write events with `updateOne({ dedupeKey }, { $setOnInsert: {...} }, { upsert: true })`. A plain insert would raise `E11000` on a duplicate and abort the transaction. Same-key writers are serialized by the payment/booking row lock, so the upsert is race-free in this path.
5. **Side-effect dedupe** — `outbox.dedupeKey` is unique (`ticket:<bookingId>`, `refund:<paymentId>`). Enqueue with the same upsert-by-`dedupeKey` pattern, so a duplicate confirmation cannot send two emails or queue two refunds.

For non-`VALID` IPNs (`FAILED`, `CANCELLED`, `EXPIRED`, `UNATTEMPTED`), the terminal transition is guarded by the current status, and the event key is `ipn:<transactionId>:status:<status>`. Repeated notifications are no-ops.

### 11.4 Refund retries

- `refunds.refundTranId` is unique and deterministic (`RF-<pnr>-<n>`).
- The outbox row has `dedupeKey = refund:<paymentId>`.
- If the refund call times out, reuse the same `refundTranId` on retry; never generate a new one for the same obligation.
- `refunds.status` and `payments.refundStatus` move together in one transaction.

### 11.5 Reconcile endpoint

`POST /api/v1/bookings/:id/reconcile-payment` is owner/admin only and rate-limited. It calls the Transaction Query API and, if a valid transaction exists, runs the **same** finalization service as the IPN. It is idempotent by the same guards, so a late IPN plus a reconcile cannot double-confirm.

---

## 12. Atomic updates and transactions

### 12.1 Transaction settings

```js
const session = client.startSession();
await session.withTransaction(async () => { /* work */ }, {
  readConcern: { level: "snapshot" },
  writeConcern: { w: "majority" },
  readPreference: "primary"
});
```

- Retry `TransientTransactionError` and `UnknownTransactionCommitResult` up to 3 times with jitter.
- Sort seat IDs before writing.
- Keep transactions short: no HTTP calls to SSLCommerz inside a transaction. The validation API call happens **before** opening the confirmation transaction.
- Local MongoDB must be a single-node replica set for transactions.

### 12.2 Finalize a verified payment

Called by the IPN handler and the reconcile endpoint after the Order Validation API returns a valid result.

```js
async function finalizeVerifiedPayment({ transactionId, ipn, validation, now }) {
  return withTransaction(async (session) => {
    const payment = await payments.findOne({ transactionId }, { session });
    if (!payment) throw new UnknownTransaction();

    if (payment.status === "success") return { idempotent: true };
    if (["duplicate_success", "paid_after_expiry", "amount_mismatch"].includes(payment.status)) {
      return { idempotent: true, alreadyRecorded: payment.status };
    }
    if (payment.status === "review") return { underReview: true };

    const booking = await bookings.findOne({ _id: payment.bookingId }, { session });
    if (!booking) throw new InvariantError("booking missing for payment");

    // Defense in depth: the handler already checked these before opening the
    // transaction, but re-assert them against trusted database values.
    if (toPaisa(validation.amount) !== toPaisa(booking.totalFare)) throw new AmountMismatch();
    if ((validation.currency ?? "BDT") !== booking.currency) throw new CurrencyMismatch();

    // 1. Try to confirm the booking. This is the serialization point.
    const confirmed = await bookings.findOneAndUpdate(
      {
        _id: booking._id,
        status: "held",
        holdExpiresAt: { $gt: now },
        version: booking.version
      },
      {
        $set: {
          status: "confirmed",
          paymentStatus: "paid",
          successfulPaymentId: payment._id,
          confirmedAt: now,
          paidAt: now
        },
        $inc: { version: 1 }
      },
      { session, returnDocument: "after" }
    );

    if (!confirmed) {
      // Re-read to distinguish "already confirmed by this payment" from
      // "confirmed by another payment", a concurrent update, and expiry.
      const current = await bookings.findOne({ _id: booking._id }, { session });

      if (current?.status === "confirmed" && String(current.successfulPaymentId) === String(payment._id)) {
        return { idempotent: true };
      }

      if (current?.status === "held" && current.holdExpiresAt > now) {
        // Not expired: the booking row changed under us. Retry the transaction
        // instead of misclassifying a valid payment as paid-after-expiry.
        throw new ConcurrentBookingUpdate();
      }

      const status = current?.status === "confirmed" ? "duplicate_success" : "paid_after_expiry";

      const recorded = await payments.updateOne(
        {
          _id: payment._id,
          status: { $nin: ["success", "duplicate_success", "paid_after_expiry"] }
        },
        {
          $set: {
            status,
            fundsCaptured: true,
            refundStatus: "pending",
            valId: validation.val_id,
            bankTranId: validation.bank_tran_id ?? null,
            validationResponse: redactValidation(validation),
            ipnState: "validated",
            ipnProcessedAt: now
          },
          $inc: { version: 1 }
        },
        { session }
      );

      if (recorded.modifiedCount !== 1) {
        return { idempotent: true }; // another notification already recorded this outcome
      }

      await enqueueRefund(session, payment, status);
      return { refundQueued: true, status };
    }

    // 1b. Move the quota from held to confirmed in the same transaction.
    await bookingQuotas.updateOne(
      { userId: booking.userId, scheduleId: booking.scheduleId },
      { $inc: { heldCount: -1, confirmedCount: 1 } },
      { session }
    );

    // 2. Confirm every seat interval. Any miss aborts the whole transaction,
    //    which rolls the booking update back.
    for (const segment of booking.segments) {
      const result = await seatInventory.updateOne(
        {
          scheduleId: booking.scheduleId,
          seatId: segment.seatId,
          intervals: {
            $elemMatch: { bookingId: booking._id, status: "held", heldUntil: { $gt: now } }
          }
        },
        {
          $set: {
            "intervals.$.status": "confirmed",
            "intervals.$.heldUntil": null,
            "intervals.$.confirmedAt": now,
            "intervals.$.paymentId": payment._id
          },
          $inc: { version: 1 }
        },
        { session }
      );

      if (result.modifiedCount !== 1) {
        throw new SeatConfirmationConflict(segment.seatId);
      }
    }

    // 3. Mark the payment successful only after the booking and seats are confirmed.
    const updated = await payments.updateOne(
      {
        _id: payment._id,
        status: { $nin: ["success", "duplicate_success", "paid_after_expiry", "amount_mismatch"] }
      },
      {
        $set: {
          status: "success",
          fundsCaptured: true,
          valId: validation.val_id,
          bankTranId: validation.bank_tran_id ?? null,
          cardType: validation.card_type ?? null,
          cardIssuer: validation.card_issuer ?? null,
          riskLevel: validation.risk_level ?? null,
          riskTitle: validation.risk_title ?? null,
          validationResponse: redactValidation(validation),
          gatewayResponse: redactIpn(ipn),
          ipnState: "validated",
          ipnProcessedAt: now,
          paidAt: now
        },
        $inc: { version: 1 }
      },
      { session }
    );

    if (updated.modifiedCount !== 1) throw new ConcurrentPaymentUpdate();

    await recordBookingEvent(session, booking._id, "confirmed", payment._id);
    await enqueueTicket(session, booking);
    return { confirmed: true };
  });
}
```

Why this order:

- The booking row is the serialization point. Two concurrent confirmations for the same booking cannot both match `status: "held"`.
- Seats are confirmed before the payment is marked `success`, so a missing seat aborts and rolls everything back.
- A captured-but-unconfirmable payment is still recorded and refunded; money is never forgotten.
- `AmountMismatch`/`CurrencyMismatch` abort confirmation; the handler records `amount_mismatch` (with `refundStatus: pending` when `fundsCaptured`) and alerts an admin.
- The unique `(bookingId, status: "success")` index is a second guard against double success.
- `ConcurrentBookingUpdate` and `ConcurrentPaymentUpdate` are retryable. After the bounded retries, set the payment to `review` and alert an admin rather than guessing.
- `recordBookingEvent`, `enqueueTicket`, and `enqueueRefund` use upsert by `dedupeKey`/unique key, not a plain insert, so a retry inside the transaction cannot abort on `E11000`.

### 12.3 Acquire path

See §7.3 (single seat) and §7.4 (multi-seat). Booking creation and seat acquisition share one transaction.

### 12.4 Cancellation and refund

1. Conditional update: booking `confirmed` → `cancelled`, compute refund policy.
2. Pull the seat intervals for the booking.
3. Decrement `booking_quotas.confirmedCount` (or `heldCount` for a hold release) in the same transaction.
4. Set `paymentStatus` to `refund_pending` (or `refunded` if zero refund).
5. Upsert a `refunds` row keyed by `paymentId`, with `status: pending` and a deterministic `refundTranId`.
6. Upsert an outbox row by `dedupeKey = refund:<paymentId>`.
7. Commit. The worker calls SSLCommerz outside the transaction and updates refund/payment status.

If any step fails, the transaction aborts and the booking remains confirmed. Never cancel the booking without queueing the refund obligation.

### 12.5 Error mapping

| Condition | HTTP | Code |
|---|---|---|
| Seat segment taken | 409 | `SEAT_UNAVAILABLE` |
| Hold expired | 409 | `BOOKING_EXPIRED` |
| User already has an active hold | 409 | `ACTIVE_HOLD_EXISTS` |
| Booking quota reached (BR14) | 409 | `BOOKING_LIMIT_REACHED` |
| PNR collision after retries | 503 | `PNR_GENERATION_FAILED` |
| Idempotency key reuse with different body | 409 | `IDEMPOTENCY_KEY_REUSED` |
| Two live initiations | 409 | `PAYMENT_INITIATION_IN_PROGRESS` |
| Captured payment awaiting review | 409 | `PAYMENT_REVIEW_REQUIRED` |
| Unknown `tran_id` on IPN | 404 | `UNKNOWN_TRANSACTION` |
| Foreign `store_id` | 400 | `INVALID_STORE` |
| Validation API timeout/5xx | 503 | `VALIDATION_UNAVAILABLE` (no state change) |
| Amount/currency mismatch | 200 + `amount_mismatch` | logged, refunded, alerted |
| Already processed IPN | 200 | no-op |

---

## 13. Concurrent payment notifications

### 13.1 Guarantees

- The database, not the handler, is the arbiter. Every transition is conditional.
- Duplicate IPNs are safe to process in parallel; at most one confirmation commits.
- A payment is never marked `success` unless the booking and all seats were confirmed in the same transaction.
- A captured payment that cannot confirm the booking is recorded and refunded, never dropped.
- Transient validation failures return `503` so SSLCommerz retries; they do not mutate state.

### 13.2 Scenario matrix

| Scenario | Result | Mechanism |
|---|---|---|
| Same IPN delivered twice, sequentially | Second returns `200`, no side effects | status short-circuit + unique events |
| Same IPN delivered twice, concurrently | One commits; the other retries, sees `success`, returns `200` | conditional booking update + write conflict retry |
| Two different attempts both paid | First confirms; second becomes `duplicate_success` and is refunded | partial unique success index + booking status guard |
| IPN arrives while initiation is still `initiating` | Validation proceeds; payment can go straight to `success` | lookup by `transactionId`; status guard allows `initiating` |
| Validation API times out | `503`, `ipnState: error`, no state change | no transaction opened |
| IPN after hold expiry | Payment `paid_after_expiry`, refund queued, booking stays `expired` | conditional booking update fails |
| IPN after user cancellation | Payment `paid_after_expiry`, refund queued, booking stays `cancelled` | conditional booking update fails |
| IPN for unknown `tran_id` | `404`, audit log, no state change | unique lookup miss |
| IPN with wrong `store_id` | `400`, no state change | store snapshot comparison |
| IPN with tampered amount | `amount_mismatch`, refund if captured, admin alert | paisa comparison against `bookings.totalFare` |
| Seat confirmation fails mid-transaction | Whole transaction aborts; `500/503`; retry | seat `modifiedCount` guard |
| Repeated finalization failures | Payment `review`, admin alert | bounded attempts counter |

### 13.3 Concurrent duplicate IPN

```mermaid
sequenceDiagram
  participant G as SSLCommerz
  participant A as IPN handler A
  participant B as IPN handler B
  participant DB as MongoDB

  G->>A: IPN tran_id=T, val_id=V
  G->>B: duplicate IPN tran_id=T, val_id=V
  A->>DB: conditional booking update held to confirmed
  B->>DB: conditional booking update held to confirmed
  DB-->>A: matched, version 1
  DB-->>B: write conflict, retry
  A->>DB: confirm seats + payment success (same tx)
  A-->>G: 200
  B->>DB: retry sees booking confirmed by same payment
  B-->>G: 200 idempotent
```

### 13.4 IPN processing states

| `ipnState` | Meaning | Next |
|---|---|---|
| `none` | no IPN yet | — |
| `received` | payload parsed and recorded | `validating` for `VALID`; terminal handling otherwise |
| `validating` | Order Validation API in flight | `validated` / `rejected` / `error` |
| `validated` | validation accepted | finalization committed |
| `rejected` | validation rejected or amount mismatch | terminal for this notification |
| `error` | timeout/5xx | retry returns `503` |

---

## 14. Money, time, and retention

### 14.1 Money

- Store `Decimal128` with 2 decimals; the gateway sends fixed 2-decimal strings.
- Convert to integer paisa before comparing:

```js
function toPaisa(value) {
  const raw = value.toString();
  const negative = raw.startsWith("-");
  const [whole, fraction = ""] = (negative ? raw.slice(1) : raw).split(".");
  const paisa = Number(whole) * 100 + Number((fraction + "00").slice(0, 2));
  return negative ? -paisa : paisa;
}
```

- Compare `toPaisa(validation.amount)` with `toPaisa(bookings.totalFare)`.
- Never use `parseFloat` equality, `==`, or `===` on money.
- Format gateway amounts with `toFixed(2)` only after converting from paisa.

### 14.2 Time

- All timestamps UTC.
- `schedules.date` is a date-only key at UTC midnight of the Dhaka service date; use `departureTime` for instant comparisons.
- Dhaka is UTC+6 with no DST; a local-day query maps to `[local midnight − 6h, next midnight − 6h)`.
- Hold TTL: 10 minutes. `holdExpiresAt` and each interval's `heldUntil` are written from the same `now`.

### 14.3 Retention

| Data | Retention |
|---|---|
| `sessions`, `verifications` | TTL via `expiresAt` |
| `bookings`, `payments`, `refunds`, `booking_events`, `payment_events` | no TTL; financial/audit record |
| `audit_logs` | ≥ 2 years |
| `outbox` | delete `done` rows after 30 days |
| `seat_inventory` | delete documents whose schedule is completed by > 90 days and has no active intervals |
| Raw gateway metadata | keep redacted only; no PAN, no store password |

---

## 15. Supersessions

| Earlier design | New design |
|---|---|
| `users.passwordHash` | Credentials live in `accounts.password`; `users` holds profile + role |
| `sessions.ip` | `sessions.ipAddress` |
| `seats.status`, `seats.heldBy`, `seats.heldUntil`, `seats.bookingId` | Removed. Availability is derived from `seat_inventory.intervals` |
| `bookings.seatIds` + separate `seat_holds` | `bookings.segments` (authoritative) + derived `seatIds` + `seat_inventory.intervals` |
| `payments.transactionId` as an opaque gateway id | `transactionId` **is** SSLCommerz `tran_id`, unique, 1–30 chars |
| `payments.status` only `initiated/success/failed/refunded` | Full lifecycle + separate `refundStatus` and `ipnState` |
| `bookings.status` `held/confirmed/cancelled/expired` | Unchanged; `paymentStatus` adds `refund_pending` and `partially_refunded` |
| `seat_holds` collection | Not used; see §7.6 |
| Passengers as a separate collection (not previously specified) | Embedded in `bookings`; see §6.2 |

---

## 16. Related documents

- `docs/architecture.md` — modules, flows, Vercel deployment, supersessions.
- `docs/business-rules.md` — BR1–BR39.
- `docs/seat-allocation.md` — concurrency goals and test cases (locking algorithm superseded).
- `docs/api-specification.md` — REST contract and permission matrix.
- `docs/SCHEMA.md` — concise collection index; defers to this document.



