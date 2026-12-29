# AGENTS.md

## Project
- Railway ticket booking platform. Simulated inventory and SSLCommerz sandbox only; no real railway APIs.
- Two independent npm projects: `client/` (Next.js 15) and `server/` (Express 5 + TypeScript ESM under `server/src/`). No root `package.json` or workspace tooling; run npm in each directory.
- Node `>=20.19` (server `engines`; required by MongoDB 7).
- Current state: foundation, Better Auth/RBAC (`/api/auth/*`, `/api/v1/me`), public `GET /api/v1/stations`, admin railway master data (`/api/v1/admin/stations`, `/trains`, `/trains/:id/coaches`, `/coaches/:id`, `/coaches/:id/seats`, `/routes`), admin schedules (`/api/v1/admin/schedules` with create/list/detail/PATCH/publish/cancel/repair-inventory, `seat_inventory` seeding, and booking fan-out on cancel), public train search (`GET /api/v1/schedules`, `/:id`, `/:id/seats`), bookings (`POST/GET /api/v1/bookings`, `GET /:id`, `DELETE /:id/hold`, `POST /:id/cancel`, `POST /:id/reconcile-payment` with atomic seat holds, quotas, PNR + idempotency, lazy expiry, and the `POST /internal/jobs/expire-holds` sweeper), admin booking queries (`GET /api/v1/admin/bookings`, `/:id` with events), and SSLCommerz payments (`POST /api/payments/checkout` + `/api/v1/payments/checkout` alias, `POST /api/payments/ipn` (+ alias), `GET /api/payments/:id/status` (+ alias); Hosted Checkout sessions with PNR-as-`tran_id`, Order Validation API mandatory before confirmation, idempotent IPN, refunds/outbox obligations recorded) are implemented, with passenger search/detail/seat-selection/checkout/booking/payment-return UI, the admin schedule editor, and the admin bookings list. Ticket generation/workers, reports, users, and audit-log APIs are not implemented (refund *execution* also pending the outbox worker). Do not assume other endpoints exist. Regression tests live in `server/test/booking/` (`npm test` in `server/`, needs Mongo + API env; payments tests mock the gateway via non-production base-URL overrides; no general runner/CI yet).
- Contracts live in `docs/architecture.md`, `docs/api-specification.md`, `docs/database-design.md`, and `docs/ui-ux.md`; domain rules are in `docs/PRD.md`, `docs/business-rules.md`, and `docs/workflows.md`. `docs/srs.md` consolidates them into testable requirements (draft until `PLAN-007`). Follow them over older prose.

## Commands
Run from each app directory. Env files live at `server/.env` and `client/.env.local`.

```bash
# client - http://localhost:3000
cd client
npm run dev        # next dev --turbopack
npm run lint
npm run typecheck
npm run build      # next build --turbopack (do not run while a dev server is using .next)
npm run start

# server - http://localhost:5000 locally (PORT in server/.env)
cd server
npm run dev        # tsx watch src/server.ts
npm run typecheck  # tsc --noEmit
npm run build      # tsc -p tsconfig.build.json -> dist/
npm run start      # node dist/server.js
npm run test       # booking + payments regression suites (needs Mongo/env)
```

- No test runner is configured. Verify with client `lint`/`typecheck`, server `typecheck`/`build`, and scripted/browser checks.
- `cd server && npm run dev` exits if Mongo is unreachable: `src/server.ts` top-level-awaits the connection and runs `ensureIndexes()`. For route work without Mongo, import the default app from `server/src/app.ts` and call `.listen()` yourself; `app.ts` does not connect and `/health` reports `503`.
- `GET /health` is on the API origin (`http://localhost:5000/health` locally), not under `/api/v1`, and Next does not proxy it.

## Architecture
- `server/src/server.ts` is the only entry: connect Mongo, deploy indexes, default-export the app from `server/src/app.ts`, and `listen` only when `!process.env.VERCEL`. Keep it Vercel-compatible.
- Mongo is the only durable state; no in-memory state is authoritative across invocations.
- Auth: Better Auth runs inside Express (not Next.js). Protected APIs try a Bearer JWT (`jose` + JWKS) first, then the session cookie, else `401`. Mutations require the Bearer JWT; the cookie alone cannot mutate. The JWT stays in memory only, is never logged or placed in URLs, and is cleared on `401`.
- Role checks: JWT `role` is coarse gating. Admin mutations re-read `users.role` from Mongo and write an audit record. Operator is validation-only.
- `server/src/app.ts` owns middleware order. Better Auth must mount at `/api/auth/*splat` before `express.json()`; do not reorder.
- Seat holds expire lazily on read; correctness must not depend on the cron/sweeper firing. Allocation uses per-seat `seat_inventory` documents with atomic interval updates, never query-then-insert overlap checks.
- Mount domain routers in `server/src/routes/index.ts` under `/api/v1`; SSLCommerz callbacks use the stable `/api/payments/*` alias. Module code lives under `server/src/modules/<domain>/`, with shared middleware in `server/src/middleware/` and libraries in `server/src/lib/`.
- Payments: SSLCommerz Hosted Checkout. `POST /api/payments/checkout` requires `Idempotency-Key` and accepts only `{ bookingId }`; amount, currency, PNR, and `tran_id` come from the database. The IPN is untrusted: the Order Validation API is mandatory before confirmation, and paid-after-expiry is refunded, never confirmed.
- `/payment/{success,fail,cancel}` read only an opaque `bookingId`, call `reconcile-payment`, and never trust URL status. Production session cookie is `SameSite=None; Secure`.
- Module layering: domain modules live in `server/src/modules/<domain>/`; SSLCommerz code stays in `server/src/modules/payments/sslcommerz/`.
- Use `withTransaction` from `server/src/db/transaction.ts` for multi-document writes.
- Browser calls same-origin `/api/*`; `client/next.config.ts` rewrites `/api/auth/*`, `/api/v1/*`, and `/api/payments/*` to `API_ORIGIN`. All client fetches go through `client/src/services/api-client.ts`.
- `API_ORIGIN` (client rewrite target) and `APP_ORIGIN` (server CORS/trusted origin) are different; do not swap them.
- Follow `docs/api-specification.md` for envelopes, error codes, and decimal-string money (never JSON numbers). Compare money in integer paisa.

## MongoDB
- Local must use a non-SRV URI (`mongodb://127.0.0.1:27017/...`); Atlas SRV fails locally due to DNS.
- Local Mongo must be a single-node replica set (`mongod --replSet rs0`, then `rs.initiate()`); transactions do not work on standalone.
- Native driver only. Do not add Mongoose or Prisma.
- `server/src/config/env.ts` loads `server/.env` with `dotenv` (existing process env wins, so Vercel/CI values override the file) and fails fast on missing or invalid values via Zod. `ensureIndexes()` in `server/src/db/indexes.ts` deploys every documented index idempotently at startup.

## Client conventions
- App Router route groups: `(public)`, `(auth)`, `(booking)`, `(dashboard)`; payment returns are `/payment/{success,fail,cancel}`. Route groups do not change URLs.
- shadcn uses `base-nova` with Base UI, not Radix. `cn` comes from `@/lib/utils`, which re-exports the `cn` package.
- Tailwind CSS 4: no `tailwind.config.*`; theme tokens are in `client/src/app/globals.css`.
- Keep API calls in `client/src/services/*.service.ts`; do not fetch from components.

## Environment
- Client: `API_ORIGIN` (default `http://localhost:4000`), `NEXT_PUBLIC_APP_URL`.
- Server (validated now in `server/src/config/env.ts`): `MONGODB_URI`, `MONGODB_DB`, `APP_ORIGIN`, `BETTER_AUTH_SECRET` (min 32 chars), `BETTER_AUTH_URL`, optional `PORT` (default 4000), `JWKS_ORIGIN` (default `http://localhost:$PORT`, or `VERCEL_URL` on Vercel), `VERCEL_URL`, `NODE_ENV`, optional `CRON_SECRET` (min 16 chars; required when `NODE_ENV=production`, guards `POST /internal/jobs/expire-holds`).
- Server (payment module not yet implemented, validated when it lands): `SSLCOMMERZ_STORE_ID`, `SSLCOMMERZ_STORE_PASSWORD`, `SSLCOMMERZ_IS_SANDBOX`, `SSLCOMMERZ_SUCCESS_URL`, `SSLCOMMERZ_FAIL_URL`, `SSLCOMMERZ_CANCEL_URL`, `SSLCOMMERZ_IPN_URL`.
- Use `SSLCOMMERZ_IS_SANDBOX` (`true`/`false`). Do not introduce `SSLCOMMERZ_MODE` or `SSLCOMMERZ_IS_LIVE`.
- Copy `client/.env.example` to `client/.env.local`; copy `server/.env.example` to `server/.env`. Never expose `SSLCOMMERZ_*` or other secrets in the client.

## Planning workflow
- Before feature work, read `docs/PRD.md`, `docs/business-rules.md`, `docs/workflows.md`, then `docs/planning/dependency_map.md`, `epics.md`, `milestones.md`, and the relevant task in `task_breakdown.md`; check dependencies.
- One bounded task at a time. Do not start blocked tasks or silently change approved requirements.
- Update task status when starting, blocking, or completing; mark Completed only after acceptance criteria and checks pass.
- Update affected docs. `PLAN-006` (blocking decisions) and `PLAN-007` (baseline approval) are still open.
- Never mark a milestone complete while its tasks or verification criteria are incomplete.

## Deploy
- Vercel: `client/` and `server/` are separate projects. `server/vercel.json` sets a 60 s `maxDuration`; the cron entry is intentionally deferred until the expire-holds route exists.
