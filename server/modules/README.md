# Server modules

Each module is a self-contained feature slice. There is one Express entry
(`index.js`) and no second deployable service.

Layering convention inside a module (flat files, no extra folders):

```text
modules/<module>/
  <module>.routes.js        Express router: paths, auth guards, validation wiring
  <module>.controller.js    HTTP parsing and response shaping
  <module>.service.js       Business rules and orchestration
  <module>.repository.js    MongoDB queries for this module's collections
```

Rules:

- Routers are mounted from `routes/index.js` under `/api/v1`.
- Controllers never touch the MongoDB driver directly; they call services.
- Services own transactions and call repositories.
- Repositories receive the `db`/session and never build HTTP responses.
- SSLCommerz-specific code lives only in `modules/payments/sslcommerz/`.
- Cross-cutting helpers live in `lib/`, not inside a module.
