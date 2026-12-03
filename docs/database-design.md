# MongoDB Database Design — Railway Express Tickets

Native MongoDB driver (no Mongoose). Types below use BSON types. All `_id` are `ObjectId` unless noted. Timestamps are `Date`.

## 1. users
| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | PK |
| `email` | string | lowercase, unique |
| `name` | string | required |
| `role` | string | enum `passenger \| admin \| tte` |
| `passwordHash` | string | Better Auth managed |
| `emailVerified` | boolean | default false |
| `createdAt` / `updatedAt` | Date | audit |

Indexes / constraints:
- Unique: `{ email: 1 }`
- Validation: email regex, role enum, name length 1–120.

## 2. sessions
| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | PK |
| `userId` | ObjectId | ref users |
| `token` | string | unique |
| `expiresAt` | Date | TTL |
| `ip` / `userAgent` | string | optional |
| `createdAt` | Date | |

Indexes:
- Unique: `{ token: 1 }`
- TTL: `{ expiresAt: 1 }` expireAfterSeconds 0
- `{ userId: 1 }`

## 3. stations
| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | PK |
| `code` | string | uppercase, unique |
| `name` | string | required |
| `city` | string | required |
| `createdAt` / `updatedAt` | Date | |

Indexes:
- Unique: `{ code: 1 }`
- `{ city: 1 }`

## 4. trains
| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | PK |
| `number` | string | unique |
| `name` | string | required |
| `operator` | string | |
| `active` | boolean | default true |
| `createdAt` / `updatedAt` | Date | |

Indexes:
- Unique: `{ number: 1 }`
- `{ active: 1 }`

## 5. routes
| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | PK |
| `name` | string | |
| `stops` | array<object> | ordered |
| `stops[].stationId` | ObjectId | ref stations |
| `stops[].sequence` | int | 0..n, unique within route |
| `stops[].distanceKm` | number | |
| `stops[].arrivalOffsetMin` | int | from origin |
| `stops[].departureOffsetMin` | int | from origin |
| `createdAt` / `updatedAt` | Date | |

Indexes:
- `{ "stops.stationId": 1 }`
- Validation: stops length ≥ 2, sequence strictly ascending, first departure = 0.

## 6. schedules
| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | PK |
| `trainId` | ObjectId | ref trains |
| `routeId` | ObjectId | ref routes |
| `date` | Date | travel date (UTC midnight) |
| `departureTime` | Date | |
| `arrivalTime` | Date | > departure |
| `status` | string | `scheduled \| cancelled \| completed` |
| `fareByClass` | object | `{ general, sleeper, ac, business }` numbers |
| `createdAt` / `updatedAt` | Date | |

Indexes:
- Compound: `{ routeId: 1, date: 1 }`
- Compound: `{ trainId: 1, date: 1 }`
- `{ status: 1, date: 1 }`
- Unique (optional): `{ trainId: 1, departureTime: 1 }` to prevent duplicate schedules.

## 7. coaches
| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | PK |
| `trainId` | ObjectId | ref trains |
| `code` | string | e.g. "S1" |
| `class` | string | `general \| sleeper \| ac \| business` |
| `seatCount` | int | |
| `layout` | object | seat grid JSON |
| `createdAt` / `updatedAt` | Date | |

Indexes:
- Unique: `{ trainId: 1, code: 1 }`

## 8. seats
| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | PK |
| `coachId` | ObjectId | ref coaches |
| `seatNumber` | string | |
| `class` | string | denormalized from coach |
| `createdAt` | Date | |

Indexes:
- Unique: `{ coachId: 1, seatNumber: 1 }`
- `{ coachId: 1, class: 1 }`

## 9. bookings
| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | PK |
| `pnr` | string | unique, 6–10 chars |
| `userId` | ObjectId | ref users |
| `scheduleId` | ObjectId | ref schedules |
| `seatIds` | array<ObjectId> | ref seats |
| `segments` | array<object> | `{ seatId, fromIdx, toIdx }` |
| `passengers` | array<object> | `{ name, age, gender, idType, idNumber }` |
| `totalFare` | number | ≥ 0 |
| `currency` | string | e.g. BDT |
| `status` | string | `held \| confirmed \| cancelled \| expired` |
| `paymentStatus` | string | `pending \| paid \| failed \| refunded` |
| `holdExpiresAt` | Date | for held |
| `idempotencyKey` | string | unique partial |
| `version` | int | optimistic locking |
| `createdAt` / `updatedAt` | Date | |

Indexes:
- Unique: `{ pnr: 1 }`
- Unique partial: `{ idempotencyKey: 1 }` where `idempotencyKey` exists
- `{ userId: 1, createdAt: -1 }`
- `{ scheduleId: 1, status: 1 }`
- `{ status: 1, holdExpiresAt: 1 }` (sweeper)

## 10. payments
| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | PK |
| `bookingId` | ObjectId | ref bookings |
| `provider` | string | `sslcommerz` |
| `transactionId` | string | unique, gateway tran_id |
| `amount` | number | must equal booking total |
| `currency` | string | |
| `status` | string | `initiated \| success \| failed \| refunded` |
| `gatewayResponse` | object | raw IPN payload |
| `idempotencyKey` | string | unique partial |
| `createdAt` / `updatedAt` | Date | |

Indexes:
- Unique: `{ transactionId: 1 }`
- Unique partial: `{ idempotencyKey: 1 }` where exists
- `{ bookingId: 1 }`
- `{ status: 1, createdAt: -1 }`

## 11. seat_holds
| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | PK |
| `scheduleId` | ObjectId | ref schedules |
| `seatId` | ObjectId | ref seats |
| `bookingId` | ObjectId | ref bookings |
| `fromIdx` | int | ≥ 0 |
| `toIdx` | int | > fromIdx |
| `status` | string | `held \| confirmed \| expired \| cancelled` |
| `heldUntil` | Date | hold TTL |
| `createdAt` | Date | |

Indexes:
- Compound: `{ scheduleId: 1, seatId: 1, status: 1 }`
- `{ bookingId: 1 }`
- TTL (optional): `{ heldUntil: 1 }` partial `{ status: "held" }` — or use sweeper job for auditability.

## Booking Consistency Rules
- All seat allocation runs in a Mongo transaction (replica set required).
- Overlap query: active holds (`status in held,confirmed`) for `(scheduleId, seatId)` where `fromIdx < requestedTo && toIdx > requestedFrom`.
- If any overlap → abort; release partial holds.
- `bookings.pnr` and `idempotencyKey` unique prevent duplicates.
- Payment confirmation updates holds `held→confirmed` only if `heldUntil > now()`; else fail and refund.
- `version` field + conditional updates guard concurrent status changes.
- Sweeper expires `held` holds past `heldUntil` and marks bookings expired.

## ER Diagram
```mermaid
erDiagram
  USERS ||--o{ SESSIONS : has
  USERS ||--o{ BOOKINGS : places
  STATIONS ||--o{ ROUTES : "stops"
  ROUTES ||--o{ SCHEDULES : "route"
  TRAINS ||--o{ SCHEDULES : "runs"
  TRAINS ||--o{ COACHES : has
  COACHES ||--o{ SEATS : contains
  SCHEDULES ||--o{ BOOKINGS : "for"
  BOOKINGS ||--o{ SEAT_HOLDS : reserves
  SEATS ||--o{ SEAT_HOLDS : "held in"
  BOOKINGS ||--o{ PAYMENTS : paid_by
```

## Validation (JSON Schema highlights)
- `users.role` ∈ enum; `email` pattern.
- `routes.stops` minItems 2; sequence ascending.
- `schedules.arrivalTime > departureTime`; fareByClass values ≥ 0.
- `bookings.passengers` minItems 1, maxItems 6; age 0–120.
- `payments.amount` matches booking total (app-enforced + IPN check).
- `seat_holds.toIdx > fromIdx`.
