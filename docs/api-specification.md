# REST API Specification — Railway Express Tickets

## Conventions
- Base: `/api/v1`
- Auth: `Authorization: Bearer <JWT>`
- Content-Type: `application/json`
- Error envelope: `{ "error": { "code": "STRING", "message": "...", "details": [] } }`
- Idempotency: `Idempotency-Key` header on `POST /bookings` and `POST /payments/initiate`.
- Common errors: `400 VALIDATION_ERROR`, `401 UNAUTHENTICATED`, `403 FORBIDDEN`, `404 NOT_FOUND`, `409 CONFLICT`, `422 UNPROCESSABLE`, `429 RATE_LIMITED`, `500 INTERNAL_ERROR`.

## Endpoint Permission Matrix

| Endpoint | Public | Passenger | TTE | Admin |
|---|---|---|---|---|
| `POST /auth/register` | ✅ | – | – | – |
| `POST /auth/login` | ✅ | – | – | – |
| `POST /auth/refresh` | ✅ | – | – | – |
| `POST /auth/logout` | – | ✅ | ✅ | ✅ |
| `GET /auth/me` | – | ✅ | ✅ | ✅ |
| `GET /stations` | ✅ | ✅ | ✅ | ✅ |
| `GET /schedules` | ✅ | ✅ | ✅ | ✅ |
| `GET /schedules/:id` | ✅ | ✅ | ✅ | ✅ |
| `GET /schedules/:id/seats` | ✅ | ✅ | ✅ | ✅ |
| `POST /holds` | – | ✅ | – | – |
| `DELETE /holds/:id` | – | ✅ (owner) | – | – |
| `POST /bookings` | – | ✅ | – | – |
| `GET /bookings` | – | ✅ (own) | – | ✅ (all) |
| `GET /bookings/:id` | – | ✅ (owner) | – | ✅ |
| `POST /bookings/:id/cancel` | – | ✅ (owner) | – | ✅ |
| `POST /payments/initiate` | – | ✅ (owner) | – | – |
| `POST /payments/ipn` | ✅ (gateway) | – | – | – |
| `GET /payments/:id` | – | ✅ (owner) | – | ✅ |
| `GET /bookings/:id/ticket` | – | ✅ (owner) | – | ✅ |
| `GET /tickets/validate/:pnr` | – | – | ✅ | ✅ |
| `POST /admin/stations` | – | – | – | ✅ |
| `PATCH /admin/stations/:id` | – | – | – | ✅ |
| `DELETE /admin/stations/:id` | – | – | – | ✅ |
| `POST /admin/trains` | – | – | – | ✅ |
| `PATCH /admin/trains/:id` | – | – | – | ✅ |
| `DELETE /admin/trains/:id` | – | – | – | ✅ |
| `POST /admin/trains/:id/coaches` | – | – | – | ✅ |
| `PATCH /admin/coaches/:id` | – | – | – | ✅ |
| `DELETE /admin/coaches/:id` | – | – | – | ✅ |
| `POST /admin/routes` | – | – | – | ✅ |
| `POST /admin/schedules` | – | – | – | ✅ |
| `PATCH /admin/schedules/:id` | – | – | – | ✅ |
| `POST /admin/schedules/:id/cancel` | – | – | – | ✅ |
| `GET /admin/bookings` | – | – | – | ✅ |
| `GET /admin/payments` | – | – | – | ✅ |
| `GET /admin/reports/revenue` | – | – | – | ✅ |
| `GET /admin/reports/occupancy` | – | – | – | ✅ |
| `GET /admin/users` | – | – | – | ✅ |
| `PATCH /admin/users/:id/role` | – | – | – | ✅ |
| `GET /admin/audit-logs` | – | – | – | ✅ |

Legend: ✅ allowed; – denied. “owner” = only the booking/hold owner; Admin has global access.

## 1. Authentication

### POST /auth/register
- Auth: public
- Body: `{ email, password, name }`
- Response 201: `{ user: { id, email, name, role }, token }`
- Validation: email format; password ≥ 8 chars; name 1–120.
- Errors: 409 EMAIL_EXISTS; 400 VALIDATION_ERROR.

### POST /auth/login
- Auth: public
- Body: `{ email, password }`
- Response 200: `{ user, accessToken, refreshToken }`
- Errors: 401 INVALID_CREDENTIALS; 429 RATE_LIMITED.

### POST /auth/refresh
- Auth: refresh token
- Body: `{ refreshToken }`
- Response 200: `{ accessToken }`
- Errors: 401 INVALID_TOKEN.

### POST /auth/logout
- Auth: required
- Response 204.
- Errors: 401.

### GET /auth/me
- Auth: required
- Response 200: `{ id, email, name, role }`
- Errors: 401.

## 2. Train Search

### GET /stations
- Auth: public
- Query: `q` (optional), `limit` (default 20)
- Response 200: `{ data: [{ id, code, name, city }] }`

### GET /schedules
- Auth: public
- Query: `origin` (station code), `destination`, `date` (YYYY-MM-DD), `class` (optional), `passengers` (1–6)
- Response 200:
```json
{
  "data": [{
    "id": "...", "train": { "number": "...", "name": "..." },
    "route": { "id": "...", "origin": "DAC", "destination": "CTG" },
    "departureTime": "...", "arrivalTime": "...",
    "durationMin": 320,
    "fareByClass": { "general": 300, "sleeper": 500, "ac": 800, "business": 1200 },
    "seatsAvailable": 42
  }]
}
```
- Validation: origin != destination; date >= today; passengers 1–6.
- Errors: 400 INVALID_ROUTE; 400 INVALID_DATE.

### GET /schedules/:id
- Auth: public
- Response 200: schedule detail incl. route stops and coach summary.
- Errors: 404 NOT_FOUND.

## 3. Seat Availability

### GET /schedules/:id/seats
- Auth: public (or required for holds)
- Query: `fromIdx`, `toIdx`, `class` (optional)
- Response 200:
```json
{
  "scheduleId": "...",
  "coaches": [{ "id": "...", "code": "S1", "class": "sleeper",
    "seats": [{ "id": "...", "number": "12", "status": "available|held|booked" }] }]
}
```
- Validation: 0 ≤ fromIdx < toIdx < stops.length.
- Errors: 400 INVALID_SEGMENT; 404 NOT_FOUND.

## 4. Seat Holds

### POST /holds
- Auth: passenger
- Body: `{ scheduleId, fromIdx, toIdx, seatIds: [] }`
- Response 201: `{ holdId, bookingId, expiresAt, seats }`
- Validation: 1–6 seats; same class; seats exist on schedule; segment valid.
- Errors: 409 SEAT_UNAVAILABLE; 422 LIMIT_EXCEEDED; 409 ACTIVE_HOLD_EXISTS.

### DELETE /holds/:id
- Auth: owner
- Response 204.
- Errors: 404; 403.

## 5. Bookings

### POST /bookings
- Auth: passenger
- Headers: `Idempotency-Key`
- Body:
```json
{ "scheduleId": "...", "fromIdx": 0, "toIdx": 3,
  "seats": [{ "seatId": "..." }],
  "passengers": [{ "name": "...", "age": 30, "gender": "M", "idType": "NID", "idNumber": "..." }],
  "couponCode": "optional" }
```
- Response 201: `{ bookingId, pnr, status: "held", totalFare, holdExpiresAt }`
- Validation: passengers count = seats count; age 0–120; gender enum; name required; coupon valid.
- Errors: 409 SEAT_UNAVAILABLE; 422 FARE_MISMATCH; 422 INVALID_PASSENGER; 409 DUPLICATE_REQUEST.

### GET /bookings
- Auth: passenger
- Query: `status`, `page`, `limit`
- Response 200: `{ data: [...], page, total }`
- Errors: 401.

### GET /bookings/:id
- Auth: owner or admin
- Response 200: booking detail incl. passengers, seats, payment status.
- Errors: 404; 403.

### POST /bookings/:id/cancel
- Auth: owner or admin
- Body: `{ reason? }`
- Response 200: `{ status: "cancelled", refund: { amount, status } }`
- Validation: status = confirmed; departure > 24h (passenger) or admin override.
- Errors: 409 NOT_CANCELLABLE; 422 AFTER_DEPARTURE; 403.

## 6. Payments

### POST /payments/initiate
- Auth: passenger (owner)
- Headers: `Idempotency-Key`
- Body: `{ bookingId, currency? }`
- Response 200: `{ paymentId, gatewayUrl, transactionId }`
- Validation: booking status = held; not expired; amount matches.
- Errors: 409 BOOKING_EXPIRED; 422 AMOUNT_MISMATCH; 404.

### POST /payments/ipn
- Auth: public (gateway), verified via hash/signature
- Body: SSLCommerz IPN payload
- Response 200: `{ status: "ok" }` (always 200 to stop retries after processing)
- Validation: transaction exists; amount matches; idempotent by transactionId.
- Errors: 400 INVALID_SIGNATURE; 404 UNKNOWN_TRANSACTION (logged).

### GET /payments/:id
- Auth: owner or admin
- Response 200: `{ id, bookingId, amount, status, transactionId }`
- Errors: 404; 403.

## 7. Tickets (TTE)

### GET /bookings/:id/ticket
- Auth: owner or admin
- Response 200: PDF stream (`application/pdf`).
- Errors: 404 NOT_GENERATED; 403.

### GET /tickets/validate/:pnr
- Auth: TTE or admin
- Response 200: `{ pnr, status, schedule, passengers, seats, valid: true|false }`
- Errors: 404 INVALID_TICKET; 403.

## 8. Admin

### Stations
- `POST /admin/stations` — admin; body `{ code, name, city }`; 201.
- `PATCH /admin/stations/:id` — admin; partial update; 200.
- `DELETE /admin/stations/:id` — admin; 204; 409 if referenced.

### Trains & Coaches
- `POST /admin/trains` — admin; `{ number, name, operator }`.
- `PATCH /admin/trains/:id`; `DELETE /admin/trains/:id`.
- `POST /admin/trains/:id/coaches` — `{ code, class, seatCount, layout }`.
- `PATCH /admin/coaches/:id`; `DELETE /admin/coaches/:id`.

### Routes & Schedules
- `POST /admin/routes` — `{ name, stops: [{ stationId, sequence, distanceKm, arrivalOffsetMin, departureOffsetMin }] }`.
- `POST /admin/schedules` — `{ trainId, routeId, date, departureTime, fareByClass }`.
- `PATCH /admin/schedules/:id`; `POST /admin/schedules/:id/cancel` (bulk cancels bookings + refunds).

### Bookings & Reports
- `GET /admin/bookings` — filters `status`, `scheduleId`, `pnr`, pagination.
- `GET /admin/payments` — filters `status`, date range.
- `GET /admin/reports/revenue?from=&to=`
- `GET /admin/reports/occupancy?scheduleId=`

### Users & Audit
- `GET /admin/users`; `PATCH /admin/users/:id/role`.
- `GET /admin/audit-logs` — filters `actorId`, `action`, date range.

Admin validation:
- All IDs valid ObjectIds; referenced entities exist.
- Schedule date not in past for creation; fare values ≥ 0.
- Deleting referenced entities → 409 CONFLICT.
- All admin mutations audit-logged.
- Admin errors: 401, 403, 404, 409, 422.
