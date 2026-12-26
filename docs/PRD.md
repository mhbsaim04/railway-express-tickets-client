# Product Requirements Document — Railway Express Tickets

## 1. Project Objectives
- Digitize end-to-end railway ticket booking: search → seat selection → payment → e-ticket → cancellation.
- Provide single source of truth for schedules, inventory, pricing, bookings.
- Guarantee no double-booking via concurrency-safe seat allocation.
- Demonstrate production-grade full-stack engineering (auth, RBAC, tests, CI/CD, docs).

## 2. User Roles
- Passenger: search, book, pay, manage/cancel bookings, download e-tickets.
- Admin: manage catalog (stations, trains, coaches, schedules, fares), view bookings/payments/reports.
- Operator: validate tickets via QR scan.

## 3. Functional Requirements
- FR1 Search trains by origin, destination, date, class.
- FR2 View seat map with availability states.
- FR3 Hold seats temporarily (10-min TTL).
- FR4 Create booking with passenger details.
- FR5 Pay via SSLCommerz Checkout; IPN confirmation.
- FR6 Generate e-ticket PDF with QR + email link.
- FR7 Cancel booking per policy; release seats; refund (sandbox).
- FR8 Admin CRUD for stations/trains/coaches/schedules/fares.
- FR9 Admin view bookings, payments, reports.
- FR10 Operator ticket validation endpoint.
- FR11 Auth: register/login, JWT, role-based access.
- FR12 Concurrency-safe seat allocation over journey segments.

## 4. Non-Functional Requirements
- NFR1 Search response < 3s perceived.
- NFR2 No double-booking under concurrent requests (proven by tests).
- NFR3 80%+ test coverage on domain logic; E2E happy path.
- NFR4 Deployable via Docker Compose; one-command local setup.
- NFR5 Secure: input validation, rate limiting, audit logging.
- NFR6 Responsive web; accessibility baseline (WCAG AA target).

## 5. MVP Scope
- Web app (passenger + admin) + Operator validation.
- Simulated inventory; sandbox payments.
- Seat maps for 2 coach templates.
- Roles: Passenger, Admin, Operator.
- Booking lifecycle: hold → pay → confirm → cancel.
- E-ticket PDF + QR.
- Basic reports (revenue, occupancy, cancellations).

## 6. Future Features
- Waitlist auto-promotion.
- Multi-leg journeys.
- Dynamic pricing.
- Advanced refund policies / partial refunds.
- Native mobile apps.
- Real railway API integration.
- Multi-language (Bangla).
- Loyalty program.

## 7. Acceptance Criteria
- AC1 Passenger can search, select seats, pay (sandbox), and receive e-ticket.
- AC2 Two concurrent bookings for same seat/segment → exactly one succeeds.
- AC3 Non-overlapping segment bookings on same seat both succeed.
- AC4 Expired hold releases seat within TTL + sweeper window.
- AC5 Cancelled booking releases seats and initiates refund.
- AC6 Admin can create schedule and it appears in search.
- AC7 Operator validation endpoint returns correct booking status.
- AC8 All domain tests pass; coverage ≥ 80%.
- AC9 App runs locally via Docker Compose with documented steps.
