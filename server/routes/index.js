import healthRouter from "./health.js";

export function registerRoutes(app) {
  app.use(healthRouter);

  // Domain routers mount here as modules land:
  //   /api/v1/<resource>       versioned application API
  //   /api/payments/*          stable SSLCommerz callback alias
}
