# leartech-billing-web

The **billing console SPA** — the Payment Admin journey for buying a cluster.
Angular 20, SP-hosted on the controlling cluster (ship-proven ns), served by nginx.
Derived from the leartech-angular-service-template (via leartech-auth-ui).

## What it is

A customer's **Payment Admin** signs in (OAuth2 authorization-code + PKCE against
sp-infra Hydra, logging in through auth-ui) and buys a cluster:

1. **Plans** — choose a plan (Pay as you go £150/mo, or Enterprise "Contact sales"),
   name the cluster, optionally apply a **promotion code**.
2. **Review** — confirm the order; a promotion covers the amount. Confirm creates the
   order and pays it via leartech-billing-api (mock PSP — no card during preview).
3. **Success** — "Your subscription is active." The create-cluster handoff is a
   separate service; this journey ends here.
4. **Manage** (standing) — the Payment Admin's clusters (orders), one per cluster,
   with an "Add a cluster" that re-enters the journey.

One order == one cluster == one subscription; an account has many.

## Auth

A **pre-registered PUBLIC OAuth2 client** (`billing-web`, auth-method none,
frontend-services shape) in auth-service. The SPA requests a token audienced to
`leartech-billing-service`; the OIDC interceptor attaches it to every billing-api
call, which billing-api accepts and tenant-fences. Runtime config
(`/assets/api.conf.json`) sets the issuer, client id and billing-api base URL
per-cluster via the chart's config ConfigMap.

## Control-plane

SP-hosted at `billing-ui-ship-proven.jx.leartech.com`; deployed from the
`leartech-sp-control-umbrella`. **NOT** promoted to customer clusters.

## Layout

| Path | Purpose |
|---|---|
| `src/app/billing/` | the journey: plans, review, success, manage + the billing-api HTTP seam |
| `src/app/auth.guard.ts` | sends an unauthenticated visitor to Hydra (auth-ui), returns after |
| `src/app/app.module.ts` | routes + `provideLeartechAuth()` (OIDC) + runtime-config loader |
| `charts/leartech-billing-web/` | Helm chart — deployment, service, ingress, config ConfigMap |
| `end2end-ui/` | Playwright smoke (app loads without JS errors) |
| `end2end/NONE` | no backend-driving preview e2e; unit + e2e-ui cover it |
