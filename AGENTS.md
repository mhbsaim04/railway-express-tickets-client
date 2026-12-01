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
- `/client` — Next.js app.
- `/server` — Express API (`index.js` single entry).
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
- `SSLCOMMERZ_STORE_ID`, `SSLCOMMERZ_STORE_PASSWORD`, `SSLCOMMERZ_IS_LIVE`
- `SSLCOMMERZ_IPN_URL` (or webhook/IPN callback)
- `NEXT_PUBLIC_API_URL`

## Notes for Agents
- Do not introduce Mongoose or Prisma.
- Do not switch to SRV Mongo URIs in local config.
- Prefer editing existing files over creating new abstractions.
- Keep changes minimal and aligned with the single-`index.js` server pattern.
