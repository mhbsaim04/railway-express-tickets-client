# Client services

Every call to the Express API lives in a service module in this folder. A
service owns the request path, request/response typing, and mapping of API
errors; components and hooks must not call `fetch` directly.

Naming convention: `<feature>.service.ts`, for example `auth.service.ts`,
`search.service.ts`, `bookings.service.ts`, and `payments.service.ts`.

All requests go through `api-client.ts`, which prefixes `/api/v1`, attaches
`X-Request-Id`, optionally attaches a Bearer token, and parses the documented
`{ data, meta }` / `{ error }` envelopes.
