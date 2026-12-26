# Main User Workflows — Railway Express Tickets

## 1. Registration & Login
- User registers with email+password; Better Auth creates account + JWT.
- Login returns access/refresh tokens; protected routes verify via jose JWKS (session fallback).
- Role assigned: passenger (default), admin or operator by an admin.

```mermaid
flowchart TD
  A[Start] --> B{Has account?}
  B -- No --> C[Register]
  C --> D[Verify email optional]
  D --> E[Login]
  B -- Yes --> E
  E --> F[Dashboard]
```

## 2. Search Trains
- Inputs: origin, destination, date, class (optional), passengers.
- Validate origin != destination, date >= today, passengers 1–6.
- API returns schedules with availability counts and fares.

## 3. Select Route, Date, Class
- User filters/sorts results (time, price, class).
- Select a schedule → load coach/seat availability.

## 4. Check Seat Availability
- Seat map per coach: available/held/booked states.
- Real-time-ish via API; holds reflected.

## 5. Select Seats
- User selects up to 6 seats; same class (rule).
- System holds seats atomically (10-min TTL) on proceed.

## 6. Passenger Information
- Enter name, age, gender, ID details per seat.
- Validate required fields and formats.

## 7. Checkout & Payment
- Fare computed server-side; coupon optional.
- Initiate SSLCommerz Checkout; redirect; IPN confirms.

## 8. Ticket Confirmation
- On IPN success: booking confirmed, seats booked, ticket generated.
- Confirmation page + email with PNR and PDF link.

## 9. Booking History & Cancellation
- My Bookings list with status.
- Cancel eligible bookings; seats released; refund initiated (sandbox).

## 10. Admin Management
- CRUD stations, trains, coaches, schedules, fares.
- Publish/cancel schedules; view bookings/payments/reports; manage users/roles; audit log.

```mermaid
flowchart TD
  Admin[Admin Login] --> S[Stations]
  Admin --> T[Trains/Coaches]
  Admin --> Sch[Schedules/Fares]
  Admin --> B[Bookings]
  Admin --> P[Payments/Reports]
  Admin --> U[Users/Roles]
  Admin --> A[Audit Log]
```

## Failure Paths
- Seat race → partial rollback + error.
- Payment timeout → booking expired; seats released.
- IPN duplicate → idempotent ignore.
- Schedule cancel → bulk cancel + refund jobs.
