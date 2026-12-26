# Project Discovery Report — Railway Express Tickets

## Roles
- Passenger: searches trains, selects seats, books, pays, receives e-ticket, cancels booking.
- Admin: manages trains, routes, schedules, fares, and views bookings.
- Operator: verifies tickets onboard via QR validation endpoint.

## MVP Flows (one line each)
- Search trains: passenger enters origin, destination, date, class; results list trains with availability.
- View seat map: passenger opens a train run and sees coach/seat availability states.
- Book seats: passenger selects available seats and creates a held booking with passenger details.
- Pay: passenger completes SSLCommerz Checkout; IPN confirms payment and finalizes booking.
- Get e-ticket: system generates PDF with QR code and emails download link to passenger.
- Cancel: passenger cancels eligible booking; seats released back to inventory.

## Deferred Features
- Waitlist auto-promotion
- Multi-leg journeys
- Dynamic pricing
- Refund policies

## Notes
- Simulated train inventory; sandbox payments only; no official railway APIs.
- Stack: Next.js 15 + TypeScript + shadcn/ui (/client); Express + native MongoDB driver (/server/index.js, ESM, top-level await); Better Auth JWT; Stripe Checkout; Vercel.
