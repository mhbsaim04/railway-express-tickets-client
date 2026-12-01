# System Architecture — Railway Express Tickets

## Fixed Stack
- Frontend: Next.js 15 (App Router), TypeScript, shadcn/ui in `/client`.
- Backend: Express + native MongoDB driver, single `/server/index.js` (ESM, top-level await).
- Auth: Better Auth with JWT (jose JWKS verification, session-collection fallback).
- Payments: SSLCommerz Checkout (per AGENTS.md; IPN-based).
- Deploy: Vercel.

## Frontend Responsibilities
- UI rendering, routing, form validation, seat map interaction.
- Calls backend REST API; stores JWT; handles redirects (payment).
- No direct DB access.

## Backend Responsibilities
- REST API, business logic, validation, auth, payments, ticket generation.
- MongoDB access via native driver.
- Webhook/IPN handling.

## Authentication Architecture
- Better Auth issues JWT (access) + refresh; user/role stored in Mongo.
- Protected routes verify JWT via jose using JWKS endpoint.
- If JWKS unavailable (cold start/network), fall back to Better Auth session collection lookup in Mongo.
- RBAC enforced by middleware reading role claim / session.

## JWT & JWKS Verification
- JWKS published by Better Auth; cached with TTL.
- Verify signature, issuer, audience, expiry.
- On verification failure, attempt session-collection fallback before 401.

## Session-Collection Fallback
- Query `sessions` collection by token/session id; validate expiry and user.
- Used when JWKS fetch fails or during local dev.

## MongoDB Access
- Native driver; single client created via top-level await in `index.js`.
- Connection string: non-SRV locally (`mongodb://`); SRV allowed in prod.
- Collections per docs/SCHEMA.md (if present) / users, stations, trains, schedules, coaches, seats, bookings, payments.

## Payment Flow (SSLCommerz)
- Client requests checkout → API creates SSLCommerz session (tran_id = booking PNR).
- User redirected to gateway; on completion, IPN POST to `/api/payments/ipn`.
- IPN handler verifies transaction (hash/amount) → updates payment + booking + seats.
- Idempotent by tran_id.

## API Communication
- REST over HTTPS; JSON; JWT in Authorization header.
- Next.js rewrites or direct `NEXT_PUBLIC_API_URL`.
- Idempotency-Key header on booking/payment initiation.

## Vercel Deployment Architecture
- Frontend deployed as Next.js on Vercel (Edge/Node runtime).
- Backend: Express as a single serverless function (`api/index.js`) OR separate service; top-level await establishes Mongo connection per cold start.
- Compatibility: Vercel Node serverless supports ESM and top-level await in ES modules; ensure `package.json` has `"type": "module"` and function exports default handler. Better Auth works in serverless with Mongo adapter. JWKS endpoints must be reachable (same origin or configured URL).
- Env vars configured in Vercel dashboard; use SRV URI in prod if DNS allows.

```mermaid
flowchart LR
  U[User Browser] --> W[Next.js on Vercel]
  W -->|REST JWT| A[Express Serverless Function]
  A --> M[(MongoDB Atlas)]
  A --> G[SSLCommerz Gateway]
  G -->|IPN| A
  A --> S[(Object Storage PDFs)]
```

## Notes
- If Stripe is required instead, replace SSLCommerz IPN with Stripe webhook signature verification; flow otherwise identical.
- No application code in this document.
