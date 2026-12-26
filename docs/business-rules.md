# Business Rules — Railway Express Tickets

Each rule is explicit and testable.

## Train Schedules & Routes
- BR1 A schedule must have origin != destination station.
- BR2 Travel date must be >= current date (no past schedules).
- BR3 Schedule status ∈ {scheduled, cancelled, completed}; only scheduled are bookable.
- BR4 A train cannot have overlapping schedules (same train, overlapping time ranges).
- BR5 Stops in a route must be ordered by sequence index ascending.

## Seat Classes & Pricing
- BR6 Seat classes ∈ {general, sleeper, ac, business}.
- BR7 Fare is defined per schedule per class (schedule.fareByClass).
- BR8 Total fare = sum(seat fares) + taxes - discounts; computed server-side only.
- BR9 Tax rate configurable (default 0%); applied to subtotal.
- BR10 Discount/coupon applied once per booking; cannot exceed subtotal.

## Booking Limits
- BR11 Passengers per booking between 1 and 6 inclusive.
- BR12 All seats in a booking must be same class (v1).
- BR13 A user may have at most one active hold at a time (v1).
- BR14 Max 2 bookings per user per schedule (v1).

## Seat Availability
- BR15 A seat is available iff no active (held/confirmed) reservation overlaps its segment.
- BR16 Segment defined as [fromStopIndex, toStopIndex) with from < to.
- BR17 Overlapping reservations on same seat+trip are forbidden.
- BR18 Non-overlapping reservations on same seat+trip are allowed.

## Booking Expiration
- BR19 Unpaid hold expires after 10 minutes.
- BR20 On expiry: booking→expired, seats→available.
- BR21 Sleeper job runs every 30 seconds to expire holds.

## Payment Success & Failure
- BR22 Payment amount must equal booking total (server-verified).
- BR23 On IPN success: booking→confirmed, seats→booked.
- BR24 On payment failure/cancel: booking remains held until TTL; retry allowed.
- BR25 Duplicate IPN (same transactionId) is idempotent: no state change, return success.
- BR26 Mismatched amount → payment failed, booking not confirmed, admin alerted.

## Cancellation & Refunds
- BR27 Passenger may cancel confirmed booking if departure > 24h away → full refund.
- BR28 Cancellation within 24h of departure → 50% refund.
- BR29 No cancellation after departure.
- BR30 On cancel: booking→cancelled, seats→available, refund initiated (sandbox).
- BR31 Admin may cancel any booking; refund per policy (or override with reason logged).

## Ticket Confirmation
- BR32 E-ticket generated only after booking confirmed.
- BR33 Ticket contains PNR, QR (validation URL), passenger and journey details.
- BR34 Validation endpoint returns booking status; invalid/unknown PNR → 404.

## Admin Permissions
- BR35 Admin role can CRUD stations, trains, coaches, schedules, fares.
- BR36 Finance role can view payments/refunds/reports; cannot edit catalog.
- BR37 Operator role can validate tickets only.
- BR38 Super admin manages users/roles/config/audit log.
- BR39 All admin mutations are audit-logged with actor and timestamp.

## Testability
- Each BRx maps to at least one automated test (unit/integration).
- Concurrency rules BR15–BR18 covered by concurrent test cases.
