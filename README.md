# Railway Express Tickets

A production-style railway ticket booking platform: simulated train inventory,
sandbox payments, and a separate Next.js client and Express API.

> Current stage: **project structure and initial setup**. Authentication,
> search, booking, seat allocation, and payment processing are not implemented
> yet.

## Stack

| Layer | Technology |
|---|---|
| Client | Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS 4, shadcn/ui |
| Server | Node.js, Express 4, JavaScript ESM, native MongoDB driver |
| Auth | Better Auth (JWT + JWKS verification with `jose`) |
| Payments | SSLCommerz Hosted Checkout (sandbox by default) |
| Database | MongoDB (local single-node replica set; Atlas in production) |
| Deploy | Vercel (two projects: `client/` and `server/`) |

## Repository layout

```text
.
├── client/                  Next.js app
│   ├── public/              images, icons, logos
│   └── src/
│       ├── app/             App Router routes and route groups
│       ├── components/      ui, shared, layout, features
│       ├── features/        feature-specific modules
│       ├── hooks/
│       ├── lib/             env, utils, shadcn helpers
│       ├── services/        API service modules (all fetch calls)
│       ├── types/           shared TypeScript types
│       └── utils/
├── server/                  Express API (single entry: index.js)
│   ├── auth/                Better Auth instance and middleware
│   ├── config/              environment parsing and validation
│   ├── constants/
│   ├── db/                  Mongo client, transactions, indexes
│   ├── jobs/                cron/external job logic
│   ├── lib/                 logger, errors, shared helpers
│   ├── middleware/          request id, error handling
│   ├── modules/             feature modules (see modules/README.md)
│   ├── routes/              route registration and health
│   └── validators/
└── docs/                    product, architecture, and planning documents
```

## Prerequisites

- Node.js `>= 20.19`
- npm `>= 10`
- MongoDB running locally as a **single-node replica set** for transactions:
  `mongod --replSet rs0`, then `rs.initiate()` once in `mongosh`.

Local development **must** use a non-SRV MongoDB URI
(`mongodb://127.0.0.1:27017/...`). SRV URIs fail locally due to DNS.

## Setup

```bash
# Client
cd client
cp .env.example .env.local
npm install

# Server
cd ../server
cp .env.example .env
npm install
```

Fill `server/.env` with local values. Never commit real credentials.

## Run

```bash
# Terminal 1 - API on http://localhost:4000
cd server
npm run dev

# Terminal 2 - client on http://localhost:3000
cd client
npm run dev
```

The browser calls same-origin `/api/*`. `client/next.config.ts` rewrites
`/api/auth/*`, `/api/v1/*`, and `/api/payments/*` to `API_ORIGIN`.

## Scripts

| App | Command | Purpose |
|---|---|---|
| client | `npm run dev` | Next dev server (Turbopack) |
| client | `npm run build` | Production build |
| client | `npm run start` | Serve the production build |
| client | `npm run lint` | ESLint |
| server | `npm run dev` | Express with file watching |
| server | `npm run start` | Express once |
| server | `npm run lint` | ESLint |
| server | `npm run check` | Node syntax checks |

## Health check

`GET /health` returns `200` when the process is up and MongoDB answers a
`ping`, and `503` otherwise:

```json
{ "status": "ok", "mongo": "ok", "version": "0.1.0", "uptimeSeconds": 12 }
```

## Deployment notes

- `server/index.js` exports the Express app and only calls `app.listen` when
  `VERCEL` is not set. Vercel runs it as a single Function.
- `server/vercel.json` sets a 60 s function duration. The cron entry is added
  with the expire-holds job; until then the job route does not exist.
- Top-level `await` connects to MongoDB before the module finishes evaluating.
- Better Auth is mounted at `/api/auth` **before** `express.json()` when the
  auth module lands.
- SSLCommerz credentials exist only in the server environment. The client
  never receives them.

## Documentation

- `docs/architecture.md`
- `docs/database-design.md`
- `docs/api-specification.md`
- `docs/ui-ux.md`
- `docs/planning/` — dependency map, epics, milestones, timeline, tasks
