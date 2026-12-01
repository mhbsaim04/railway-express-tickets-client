# Schema — Railway Express Tickets

MongoDB collections (native driver, no Mongoose). All `_id` are ObjectId unless noted.

## users
- `_id`: ObjectId
- `email`: string (unique)
- `name`: string
- `passwordHash`: string (Better Auth managed)
- `role`: enum `passenger | admin | tte`
- `createdAt`, `updatedAt`: Date

Indexes:
- unique `email`

## stations
- `_id`: ObjectId
- `code`: string (unique, e.g. "DAC")
- `name`: string
- `city`: string
- `createdAt`, `updatedAt`: Date

Indexes:
- unique `code`

## trains
- `_id`: ObjectId
- `number`: string (unique)
- `name`: string
- `operator`: string
- `coaches`: array of ObjectId (ref coaches) OR coach type refs
- `active`: boolean
- `createdAt`, `updatedAt`: Date

Indexes:
- unique `number`

## coaches
- `_id`: ObjectId
- `type`: enum `sleeper | ac | general | business`
- `layout`: object (seat grid config, JSON)
- `seatCount`: number
- `createdAt`, `updatedAt`: Date

## schedules
- `_id`: ObjectId
- `trainId`: ObjectId (ref trains)
- `route`: object `{ origin: ObjectId(station), destination: ObjectId(station), stops: [{stationId, arrival, departure}] }`
- `date`: Date (travel date)
- `departureTime`: Date
- `arrivalTime`: Date
- `fareByClass`: object `{ general, sleeper, ac, business }` (number)
- `status`: enum `scheduled | cancelled | completed`
- `createdAt`, `updatedAt`: Date

Indexes:
- compound `route.origin + route.destination + date`
- `trainId + date`

## seats
- `_id`: ObjectId
- `scheduleId`: ObjectId (ref schedules)
- `coachId`: ObjectId (ref coaches)
- `seatNumber`: string
- `class`: enum `general | sleeper | ac | business`
- `status`: enum `available | held | booked`
- `heldBy`: ObjectId (user, nullable)
- `heldUntil`: Date (nullable, TTL)
- `bookingId`: ObjectId (ref bookings, nullable)
- `createdAt`, `updatedAt`: Date

Indexes:
- compound `scheduleId + status`
- compound `scheduleId + coachId + seatNumber` (unique)

## bookings
- `_id`: ObjectId
- `pnr`: string (unique)
- `userId`: ObjectId (ref users)
- `scheduleId`: ObjectId (ref schedules)
- `seats`: array of ObjectId (ref seats)
- `passengers`: array of `{ name, age, gender, idType, idNumber }`
- `totalFare`: number
- `status`: enum `held | confirmed | cancelled | expired`
- `holdExpiresAt`: Date
- `paymentId`: ObjectId (ref payments, nullable)
- `createdAt`, `updatedAt`: Date

Indexes:
- unique `pnr`
- `userId + createdAt`
- `scheduleId + status`

## payments
- `_id`: ObjectId
- `bookingId`: ObjectId (ref bookings)
- `provider`: string (`sslcommerz`)
- `transactionId`: string (unique, from gateway)
- `amount`: number
- `currency`: string
- `status`: enum `initiated | success | failed | refunded`
- `gatewayResponse`: object (raw IPN payload)
- `createdAt`, `updatedAt`: Date

Indexes:
- unique `transactionId`
- `bookingId`
- `status + createdAt`

## Notes
- Concurrency: seat status transitions use atomic `findOneAndUpdate` with status precondition.
- TTL cleanup: held seats/bookings expired via background job (BullMQ) or Mongo TTL on `heldUntil`.
- No Mongoose; schemas enforced at app layer (Zod) + DB indexes.
