# leartech-billing-web — Claude Context

Angular 20 **billing console SPA** — the Payment Admin journey for buying a cluster.
SP-hosted on the controlling cluster (ship-proven ns); derived from
leartech-auth-ui / the leartech-angular-service-template.

## What this repo is

- The Payment Admin journey: **plans → review → pay → success**, plus a standing
  **manage** screen. See `design/billing/*.html` in the workspace for the visual spec.
- Auth: a **pre-registered PUBLIC OAuth2 client** `billing-web` (PKCE, auth-method
  none) against sp-infra Hydra; login goes through auth-ui. Requests a token audienced
  to `leartech-billing-service`.
- Calls **leartech-billing-api** (`/api/v1/orders`, `/orders/:id/pay`) with the user's
  token; billing-api tenant-fences.
- **Control-plane**: `billing-ui-ship-proven.jx.leartech.com`, from
  `leartech-sp-control-umbrella`. NOT promoted to customer clusters.

## Layout

| Path | Purpose |
|---|---|
| `src/app/billing/` | plans / review / success / manage components + `billing-api.service.ts` |
| `src/app/auth.guard.ts` | OIDC guard — redirects to Hydra when unauthenticated |
| `src/app/app.module.ts` | routes + `provideLeartechAuth()` + runtime-config loader |
| `charts/leartech-billing-web/` | Helm chart (deployment, service, ingress, config ConfigMap) |
| `end2end-ui/` | Playwright smoke; `end2end/NONE` opts out of backend-driving preview e2e |

## Build

`npm ci --legacy-peer-deps` (needs `GIT_TOKEN` for the `@mikelear` GitHub Packages
registry), then `ng build` / `ng test` / `ng lint`. The pipeline runs these.
