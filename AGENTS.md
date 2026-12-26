# AGENTS.md

## Project
- Railway ticket booking platform. Simulated inventory and SSLCommerz sandbox only; no real railway APIs.
- Two independent npm projects: `client/` (Next.js 15) and `server/` (Express 4). No root `package.json` or workspace tooling; run npm in each directory.
- Node `>=20.19` (server `engines`; required by MongoDB 7 and `process.loadEnvFile`).
- Current state: scaffolding only. The API exposes `GET /health`; auth, search, booking, inventory, payments, and tickets are not implemented. Do not assume other endpoints exist.
- Contracts live in `docs/architecture.md`, `docs/api-specification.md`, `docs/database-design.md`, and `docs/ui-ux.md`; domain rules are in `docs/PRD.md`, `docs/business-rules.md`, and `docs/workflows.md`. `docs/srs.md` consolidates them into testable requirements (draft until `PLAN-007`). Follow them over older prose.

## Commands
Run from each app directory; env files are loaded relative to the working directory.

```bash
# client - http://localhost:3000
cd client
npm run dev        # next dev --turbopack
npm run lint
npm run build      # next build --turbopack
npm run start

# server - http://localhost:4000
cd server
npm run dev        # node --watch index.js
npm run lint
npm run check      # node --check on entry/config/db files
```

- No test runner is configured. Verify with the lint/build/check commands above.
- `cd server && npm run dev` exits if Mongo is unreachable: `index.js` top-level-awaits the connection. For route work without Mongo, set any `MONGODB_URI`, import `createApp` from `server/app.js`, and call `.listen()` yourself; `app.js` does not connect and `/health` reports `503`.
- `GET /health` is on the API origin (`http://localhost:4000/health`), not under `/api/v1`, and Next does not proxy it.

## Architecture
- `server/index.js` is the only entry: connect Mongo, `createApp()`, default-export the app, and `listen` only when `!process.env.VERCEL`. Keep it Vercel-compatible.
- Mongo is the only durable state; no in-memory state is authoritative across invocations.
- Auth: Better Auth runs inside Express (not Next.js). Protected APIs try a Bearer JWT (`jose` + JWKS) first, then the session cookie, else `401`. Mutations require the Bearer JWT; the cookie alone cannot mutate. The JWT stays in memory only, is never logged or placed in URLs, and is cleared on `401`.
- Role checks: JWT `role` is coarse gating. Admin mutations re-read `users.role` from Mongo and write an audit record. Operator is validation-only.
- `server/app.js` owns middleware order. Better Auth must mount at `/api/auth` before `express.json()`; do not reorder.
- Seat holds expire lazily on read; correctness must not depend on the cron/sweeper firing. Allocation uses per-seat `seat_inventory` documents with atomic interval updates, never query-then-insert overlap checks.
- Mount domain routers in `server/routes/index.js` under `/api/v1`; SSLCommerz callbacks use the stable `/api/payments/*` alias.
- Payments: SSLCommerz Hosted Checkout. `POST /api/payments/checkout` requires `Idempotency-Key` and accepts only `{ bookingId }`; amount, currency, PNR, and `tran_id` come from the database. The IPN is untrusted: the Order Validation API is mandatory before confirmation, and paid-after-expiry is refunded, never confirmed.
- `/payment/{success,fail,cancel}` read only an opaque `bookingId`, call `reconcile-payment`, and never trust URL status. Production session cookie is `SameSite=None; Secure`.
- Module layering: `server/modules/README.md`. SSLCommerz code stays in `server/modules/payments/sslcommerz/`.
- Use `withTransaction` from `server/db/mongo.js` for multi-document writes.
- Browser calls same-origin `/api/*`; `client/next.config.ts` rewrites `/api/auth/*`, `/api/v1/*`, and `/api/payments/*` to `API_ORIGIN`. All client fetches go through `client/src/services/api-client.ts`.
- `API_ORIGIN` (client rewrite target) and `APP_ORIGIN` (server CORS/trusted origin) are different; do not swap them.
- Follow `docs/api-specification.md` for envelopes, error codes, and decimal-string money (never JSON numbers). Compare money in integer paisa.

## MongoDB
- Local must use a non-SRV URI (`mongodb://127.0.0.1:27017/...`); Atlas SRV fails locally due to DNS.
- Local Mongo must be a single-node replica set (`mongod --replSet rs0`, then `rs.initiate()`); transactions do not work on standalone.
- Native driver only. Do not add Mongoose or Prisma.
- `server/config/env.js` loads `.env` with `process.loadEnvFile()`, not dotenv, and fails fast on missing or invalid values.

## Client conventions
- App Router route groups: `(public)`, `(auth)`, `(booking)`, `(dashboard)`; payment returns are `/payment/{success,fail,cancel}`. Route groups do not change URLs.
- shadcn uses `base-nova` with Base UI, not Radix. `cn` comes from `@/lib/utils`, which re-exports the `cn` package.
- Tailwind CSS 4: no `tailwind.config.*`; theme tokens are in `client/src/app/globals.css`.
- Keep API calls in `client/src/services/*.service.ts`; do not fetch from components.

## Environment
- Client: `API_ORIGIN` (default `http://localhost:4000`), `NEXT_PUBLIC_APP_URL`.
- Server: `MONGODB_URI`, `MONGODB_DB`, `APP_ORIGIN`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `SSLCOMMERZ_STORE_ID`, `SSLCOMMERZ_STORE_PASSWORD`, `SSLCOMMERZ_IS_SANDBOX`, `SSLCOMMERZ_SUCCESS_URL`, `SSLCOMMERZ_FAIL_URL`, `SSLCOMMERZ_CANCEL_URL`, `SSLCOMMERZ_IPN_URL`, `CRON_SECRET`.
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
