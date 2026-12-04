# Seat Allocation System — Concurrency Design (MongoDB)

> **Implementation note (superseded locking algorithm):** The “query for overlaps, then insert a hold” approach described below is not sufficient under MongoDB snapshot isolation: two transactions can each see no overlap and insert different hold documents, so both commit. The approved design is the per-`(scheduleId, seatId)` `seat_inventory` document with atomic conditional interval updates described in `docs/architecture.md` §6.3 and `docs/database-design.md` §7. Use this document for goals, state transitions, and test cases; use those documents for the locking algorithm and schema.

## Goal
Prevent double booking while allowing temporary holds and segment-aware reuse, using only atomic MongoDB operations.

## Data Model (relevant, superseded)
- `seats`: physical stock only — `{ _id, trainId, coachId, seatNumber, class, position }`
- `seatReservations` (superseded): the implemented model is `seat_inventory` with `intervals[]`; see `docs/database-design.md` §7.
- `bookings`: `{ _id, pnr, userId, scheduleId, segments[], status, paymentStatus, holdExpiresAt }`

## Concurrency Strategy
1. **Atomic conditional update** as the primary guard: use `findOneAndUpdate` with a filter requiring the seat to be free for the requested segment. No read-modify-write in app code.
2. **Segment overlap check** performed inside the update filter using `$nor` over active reservations for that seat+schedule.
3. **Optimistic concurrency** via `version` field; retries on conflict (max 3).
4. **Idempotency keys** on booking creation and payment confirmation.
5. **TTL sweeper** releases expired holds; also lazy expiry on read.

## Required Database Operations

### Hold seats (transaction)
- Start Mongo transaction (replica set required).
- For each seat (sorted by seatId to avoid deadlocks):
  - `findOneAndUpdate` seat reservation document? Actually insert a reservation doc with status=held only if no overlapping active reservation exists.
  - Use aggregation `$lookup`/`$match`? Simpler: attempt insert; rely on partial unique index + overlap query.
- Recommended: maintain a `seatAvailability` snapshot per (seat, schedule) updated atomically; OR use reservation collection with overlap query inside transaction + unique compound index on (seatId, scheduleId, fromIdx, toIdx) for exact duplicates only (does not catch partial overlaps).
- To catch partial overlaps robustly: within transaction, query active reservations for seat where intervals overlap; if any → abort; else insert held reservation.

### Confirm on payment
- Transaction: update reservations held→confirmed where `heldUntil > now()` and `bookingId` match; if count != expected → abort (expired).
- Update booking status→confirmed.

### Expire holds
- Background job: find reservations status=held with heldUntil < now(); set status=expired; set related bookings expired if no confirmed reservations.

### Failed/abandoned payments
- No state change until TTL; sweeper releases; user can retry while held.

### Duplicate webhooks
- Key by transactionId; store in payments collection with unique index; on duplicate, return success without re-processing.

### Prevention of double booking
- Overlap query inside transaction + status filter ensures no two active reservations overlap.
- Atomic updates + transactions provide isolation.
- Partial unique indexes prevent exact duplicate reservations.

## State Transitions
- Reservation: held → confirmed | expired | cancelled.
- Booking: held → confirmed | expired | cancelled.
- Payment: initiated → success | failed; success → refunded.

## Failure Handling
- Transaction abort on any conflict → client gets "seat unavailable", retries with fresh availability.
- Payment after expiry → reject + refund (sandbox).
- Ticket generation async with retries; booking stays confirmed.

## Test Cases (concurrency)
1. Two simultaneous holds same seat/segment → one succeeds.
2. Non-overlapping segments same seat → both succeed.
3. Hold then overlapping hold → second fails.
4. Expired hold → seat free.
5. Payment after expiry → rejected.
6. Duplicate IPN → idempotent.
7. Concurrent holds different seats → both succeed.

## Notes
- Mongo transactions require replica set (Atlas provides).
- Local dev: run Mongo as replica set or use Atlas non-SRV URI.
- No application code in this document.
