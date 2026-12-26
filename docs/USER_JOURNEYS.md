# User Journeys & Business Rules — Railway Express Tickets

## Personas
- Passenger, Admin, Operator (ticket validation).

## 1. Train Search
- Input: origin station, destination station, travel date, class (optional), passengers count.
- Validation: origin != destination; date >= today; passengers 1–6.
- Output: list of schedules with availability count, departure/arrival, fare range.
- Failure: no results → empty state with suggestions (nearby dates).

## 2. Journey Selection
- Passenger picks a schedule; system loads coach/seat availability summary.
- Validation: schedule status = scheduled; not in past.

## 3. Seat Selection
- Interactive seat map per coach; states: available/held/booked.
- Rules: max 6 seats per booking; all seats same class? (unresolved: mixed classes in one booking).
- Validation: selected seats must be available at selection time.

## 4. Temporary Hold
- On "Proceed", server atomically holds selected seats (status held, heldUntil = now+10min, heldBy=user).
- Concurrency: atomic findOneAndUpdate with status=available precondition; partial failure releases held seats.
- TTL: 10 minutes unpaid → auto-expire (job releases seats, booking→expired).
- One active hold per user? (unresolved).

## 5. Booking
- Create booking (status held) with passenger details per seat.
- Validation: passenger name required; age 0–120; gender enum; id number format (unresolved which IDs).
- Fare computed server-side from schedule.fareByClass + taxes + discounts.
- Idempotency key prevents duplicate booking on retry.

## 6. Payment (SSLCommerz)
- Initiate Checkout session (amount, currency, tran_id = booking.pnr).
- Redirect to gateway; on success IPN callback verifies transaction.
- Rules: payment amount must equal booking total; currency fixed (unresolved: BDT vs USD).
- On IPN success → booking confirmed, seats booked, ticket generation queued.
- On failure/cancel → booking remains held until TTL; user can retry.

## 7. Confirmation
- Booking status → confirmed; seats status → booked.
- Confirmation page + email with PNR and e-ticket link.

## 8. Ticket Generation
- Async job generates PDF (QR with PNR + validation URL) and stores in object storage.
- Email link to download; retry on failure.

## 9. Cancellation
- Passenger cancels confirmed booking if departure > policy threshold.
- Policy (unresolved exact): full refund if >24h before departure; 50% if within 24h; none after.
- On cancel: booking→cancelled, seats→available, refund initiated (sandbox).

## Admin Workflows
- CRUD stations, trains, coaches, schedules, fares.
- Publish/cancel schedules; cancelling a schedule releases all held/booked seats and marks bookings cancelled+refunded.
- View bookings, payments, reports (revenue, occupancy, cancellations).
- Manage users/roles, audit log.

## Operator Workflow
- Scan QR → validation endpoint returns booking status, passenger list, seat, schedule.
- Mark ticket as used (optional) to prevent reuse.

## State Transitions

### Booking
```
held -> confirmed -> cancelled
held -> expired
confirmed -> cancelled
```

### Seat
```
available -> held -> booked
held -> available (expiry/cancel)
booked -> available (cancellation)
```

### Payment
```
initiated -> success | failed
success -> refunded (on cancellation)
```

## Validation Rules
- Origin/destination distinct stations.
- Travel date not in past.
- Passenger count 1–6.
- Selected seats available at hold time.
- Payment amount matches booking total (server-verified).
- IPN signature/transaction verified before confirming.

## Failure Scenarios
- Seat race: second user's hold fails for contested seats → partial rollback + error message.
- Payment timeout: booking expires; seats released.
- IPN duplicate/replay: idempotent by transactionId; ignore duplicates.
- Gateway mismatch amount: reject, mark payment failed, alert admin.
- Ticket gen failure: retry job; booking stays confirmed; ticket link regenerated.
- Schedule cancellation: bulk cancel bookings + refund jobs.

## Mermaid: Booking Flow
```mermaid
sequenceDiagram
  participant P as Passenger
  participant W as Web
  participant A as API
  participant DB as Mongo
  participant G as SSLCommerz
  P->>W: Search trains
  W->>A: GET /schedules
  A->>DB: query
  DB-->>A: results
  A-->>W: list
  P->>W: Select seats
  W->>A: POST /bookings + Idempotency-Key
  A->>DB: atomic hold seats + create booking
  DB-->>A: ok
  A-->>W: bookingId + pnr + holdExpiresAt
  P->>W: Checkout
  W->>A: POST /api/payments/checkout
  A->>G: create session
  G-->>A: redirectUrl
  A-->>W: redirectUrl
  W->>G: redirect user
  G-->>A: IPN callback
  A->>DB: confirm booking + book seats
  A-->>W: success
  W-->>P: confirmation + e-ticket
```

## Mermaid: Booking State Machine
```mermaid
stateDiagram-v2
  [*] --> held
  held --> confirmed: payment success
  held --> expired: TTL elapsed
  held --> cancelled: user cancel
  confirmed --> cancelled: user/admin cancel
  cancelled --> [*]
  expired --> [*]
```

## Unresolved Business Rules
1. Mixed classes in a single booking allowed? (default: no, same class only)
2. One active hold per user or many? (default: one)
3. Accepted passenger ID types (NID/passport/birth cert) and validation format.
4. Currency for v1 (BDT vs USD).
5. Exact refund thresholds/percentages and who approves refunds.
6. Whether guest checkout allowed (default: account required).
7. Ticket reuse prevention: mark used on first scan or allow multiple scans until departure?
8. Whether admin can override hold TTL or seat release.
9. Multi-leg / connecting journeys in v1? (deferred)
10. Waitlist auto-promotion rules (deferred).
