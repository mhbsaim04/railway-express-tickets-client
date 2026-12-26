# Schema — Railway Express Tickets

Concise collection index. **`docs/database-design.md` is authoritative**; this file is a quick reference and must not contradict it.

Native MongoDB driver, no Mongoose. All `_id` are `ObjectId`. Money is `Decimal128` with 2 decimals. All timestamps are UTC.

## Auth (Better Auth owned)

| Collection | Key fields | Key indexes |
|---|---|---|
| `users` | `name`, `email`, `emailVerified`, `image`, `role` (`passenger`/`admin`/`operator`), `createdAt`, `updatedAt` | unique `email`; `role` |
| `sessions` | `userId`, `token`, `expiresAt`, `ipAddress`, `userAgent` | unique `token`; `userId`; TTL `expiresAt` |
| `accounts` | `userId`, `providerId`, `accountId`, `password`, OAuth tokens | unique (`providerId`, `accountId`); `userId` |
| `verifications` | `identifier`, `value`, `expiresAt` | `identifier`; TTL `expiresAt` |
| `jwks` | `publicKey`, `privateKey`, `createdAt` | adapter-managed |

Credentials live in `accounts`, not `users.passwordHash`.

## Catalog

| Collection | Key fields | Key indexes |
|---|---|---|
| `stations` | `code`, `name`, `city`, `active` | unique `code`; (`city`, `active`) |
| `routes` | `name`, ordered `stops[]`, derived `pairs[]`, `totalDistanceKm`, `active` | (`pairs.fromStationId`, `pairs.toStationId`); `stops.stationId` |
| `trains` | `number`, `name`, `operator`, `active` | unique `number`; `active` |
| `coaches` | `trainId`, `code`, `class`, `seatCount`, `layout`, `active` | unique (`trainId`, `code`); (`trainId`, `class`) |
| `seats` | `trainId`, `coachId`, `seatNumber`, `class`, `position`, `active` | unique (`coachId`, `seatNumber`); (`trainId`, `class`, `active`) |
| `schedules` | `trainId`, `routeId`, `date`, `departureTime`, `arrivalTime`, `status`, `fareByClass`, `currency`, `version` | unique (`trainId`, `departureTime`); (`routeId`, `date`); (`status`, `date`); `departureTime` |

`routes.pairs` is generated on every route write. `schedules.date` is a date-only key at UTC midnight of the Dhaka service date; use `departureTime` for instant comparisons.

## Booking

`bookings`:

- `pnr` — 8-char Crockford base32, unique, matches `^[0-9A-HJKMNP-TV-Z]{8}$`.
- `userId`, `scheduleId`, `status`, `paymentStatus`, `seatIds[]`, `segments[]`.
- `passengers[]` — embedded: `passengerId`, `name`, `age`, `gender`, `idType`, `idNumber`, `seatId`, `fare`.
- `journey` snapshot, `contact`, `fareBreakdown`, `totalFare` (Decimal128), `currency`.
- `holdExpiresAt`, `activePaymentId`, `successfulPaymentId`.
- `idempotencyKey`, `idempotencyPayloadHash`, `version`, timestamps.

Indexes: unique `pnr`; unique partial (`userId`, `idempotencyKey`); unique partial `userId` where `status: "held"`; (`userId`, `createdAt`); (`scheduleId`, `status`); (`status`, `holdExpiresAt`).

`booking_quotas`: unique (`userId`, `scheduleId`); `heldCount`, `confirmedCount`. Enforces BR14 atomically.

`booking_events`: append-only; unique `dedupeKey`; (`bookingId`, `createdAt`).

## Inventory (seat holds)

`seat_inventory` — one document per (`scheduleId`, `seatId`).

- `intervals[]`: `{ bookingId, paymentId, fromIdx, toIdx, status: held|confirmed, heldUntil, createdAt, confirmedAt }`.
- `version`, timestamps.

Indexes: unique (`scheduleId`, `seatId`); (`scheduleId`, `class`); `intervals.bookingId`.

There is **no `seat_holds` collection** and no `seats.status`. Availability is derived from non-overlapping, non-expired intervals.

## Payments

`payments` — one document per SSLCommerz attempt.

- `bookingId`, `pnr`, `userId`, `provider: "sslcommerz"`, `mode: sandbox|live`, `storeId`.
- `transactionId` — SSLCommerz `tran_id`, unique, 1–30 chars. Attempt 1 = PNR; attempt `n` = `PNR-Rn`.
- `attemptNumber`, `idempotencyKey`, `idempotencyPayloadHash`.
- `amount` (Decimal128), `currency: "BDT"`, `status`, `fundsCaptured`, `active`, `leaseUntil`.
- `sessionKey`, `gatewayUrl`, `gatewaySessionExpiresAt`.
- `valId`, `bankTranId`, `cardType`, `cardIssuer`, `cardMasked`, `riskLevel`, `riskTitle`.
- `gatewayResponse`, `validationResponse` (redacted), `ipnPayloadHash`.
- `ipnState`, `ipnAttempts`, `ipnReceivedAt`, `ipnProcessedAt`, `ipnLastStatus`, `ipnLastError`, `failureCode`.
- `refundStatus`, `refundedAmount`, `paidAt`, `version`, timestamps.

Indexes: unique `transactionId`; unique (`bookingId`, `attemptNumber`); unique partial (`bookingId`) where `active: true`; unique partial (`bookingId`) where `status: "success"`; unique partial (`userId`, `idempotencyKey`); unique partial `valId`; unique partial `bankTranId`; (`bookingId`, `createdAt`); (`status`, `createdAt`); (`ipnState`, `updatedAt`).

`refunds`: unique `refundTranId`; unique `paymentId`; (`status`, `nextAttemptAt`).

`payment_events`: unique `dedupeKey`; (`transactionId`, `createdAt`).

`outbox`: unique `dedupeKey`; (`status`, `nextAttemptAt`); `lockedUntil`.

`audit_logs`: (`actorId`, `createdAt`); (`entityType`, `entityId`, `createdAt`).

## Status enums

| Field | Values |
|---|---|
| `bookings.status` | `held`, `confirmed`, `cancelled`, `expired` |
| `bookings.paymentStatus` | `pending`, `paid`, `refund_pending`, `refunded`, `partially_refunded` |
| `payments.status` | `initiating`, `initiated`, `success`, `failed`, `cancelled`, `expired`, `amount_mismatch`, `duplicate_success`, `paid_after_expiry`, `review` |
| `payments.refundStatus` | `none`, `pending`, `processing`, `refunded`, `failed` |
| `payments.ipnState` | `none`, `received`, `validating`, `validated`, `rejected`, `error` |
| `intervals[].status` | `held`, `confirmed` |
| `schedules.status` | `scheduled`, `cancelled`, `completed` |

## Non-negotiable rules

1. `transactionId` is globally unique and ≤ 30 characters; the unique index is the final guard.
2. A booking is confirmed only inside the transaction that also confirms every seat interval.
3. At most one `payments` row per booking has `status: "success"`; a second captured payment becomes `duplicate_success` and is refunded.
4. A captured payment that cannot confirm the booking becomes `paid_after_expiry` and is refunded; it is never dropped.
5. IPN handlers are idempotent by `transactionId`, conditional status updates, and unique event `dedupeKey`s.
6. Amount checks use integer paisa, never float equality.
7. Expiry is lazy-first and authoritative; the sweeper is cleanup only.
