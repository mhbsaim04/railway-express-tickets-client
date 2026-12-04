# AGENTS.md

## Project
- Full-stack railway ticket booking platform (portfolio, production-style).
- Simulated train inventory + sandbox payments only; no official railway APIs.

## Stack
- Frontend: Next.js 15 (App Router), TypeScript, shadcn/ui — lives in `/client`.
- Backend: Express + native MongoDB driver — single `/server/index.js` (ESM, top-level await for Mongo connection).
- Auth: Better Auth with JWT (jose for JWKS verification, session-collection fallback).
- Payments: SSLCommerz Checkout.
- Deploy: Vercel.

## Repo Layout
- `/client` — Next.js app (`src/app` routes, `src/components`, `src/features`, `src/services`).
- `/server` — Express API (`index.js` single entry, `app.js`, `modules/`, `db/`).
- `/docs` — product, architecture, and planning documents.
- Module conventions: `server/modules/README.md`.
- Shared types: keep in `/client` or `/server` as needed (no monorepo tooling).

## MongoDB (IMPORTANT)
- Atlas SRV connection strings FAIL locally due to DNS.
- Always use the non-SRV/legacy connection string locally (`mongodb://...`).
- Production may use SRV; local dev must not.

## Conventions
- ESM throughout (`"type": "module"`).
- Server entry uses top-level await to establish Mongo connection before listening.
- Use native Mongo driver (no Mongoose).
- Auth: Better Auth JWT; verify via jose JWKS; fall back to session collection when JWKS unavailable.
- Payments: SSLCommerz Checkout sessions; IPN handler verifies transaction.
- Keep `/server/index.js` as the single entry; modularize via imported modules if needed.

## Dev Commands
- Client: `cd client && npm run dev`
- Server: `cd server && node index.js` (or `npm run dev`)
- Ensure `.env` has non-SRV Mongo URI locally.

## Environment
- `MONGODB_URI` — non-SRV locally.
- `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`
- `SSLCOMMERZ_STORE_ID`, `SSLCOMMERZ_STORE_PASSWORD`, `SSLCOMMERZ_IS_SANDBOX`
- `SSLCOMMERZ_IPN_URL` (or webhook/IPN callback)
- `API_ORIGIN` (client rewrite target; same-origin `/api` in the browser)

## Notes for Agents
- Do not introduce Mongoose or Prisma.
- Do not switch to SRV Mongo URIs in local config.
- Prefer editing existing files over creating new abstractions.
- Keep changes minimal and aligned with the single-`index.js` server pattern.


## Project Planning and Progress Management

Before implementing any feature:
1. Read the relevant project requirements and architecture documents.
2. Read `/docs/planning/dependency_map.md`.
3. Read `/docs/planning/epics.md` and `/docs/planning/milestones.md`.
4. Find the relevant task in `/docs/planning/task_breakdown.md`.
5. Check whether its dependencies are completed.

During implementation:
- Work on one bounded task at a time.
- Do not start blocked tasks.
- Do not silently change approved requirements.
- Update task status when work starts, becomes blocked, or is completed.
- Record newly discovered dependencies and risks.
- Update the project timeline when significant changes affect estimates.

After implementation:
- Run relevant tests and checks.
- Mark a task Completed only after its acceptance criteria pass.
- Update related documentation.
- Report completed tasks, changed files, test results, and remaining blockers.

Never mark an entire milestone complete while its required tasks or verification criteria remain incomplete.