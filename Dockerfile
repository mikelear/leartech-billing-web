FROM node:22-alpine AS builder

WORKDIR /app
COPY . .
# npm install already ran in the pipeline step (with GitHub Packages auth).
# node_modules are in the kaniko build context. Just build.
RUN npm run build

# leartech-nginx bakes in: port 8080, SPA try_files fallback to index.html,
# /health JSON probe, gzip, 1y cache on hashed static assets. Runs as uid 101.
# auth-ui overrides default.conf because we need CORS headers for the
# Module Federation runtime that the base doesn't include.
# Renovate bumps this tag on each new leartech-nginx release.
FROM ghcr.io/mikelear/leartech-nginx:0.54.59

COPY nginx/default.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/dist/leartech-billing-web/browser /usr/share/nginx/html

# USER inherited from base (101). Declared explicitly so semgrep's
# missing-user rule + kyverno runAsNonRoot are satisfied without the
# tool chasing base-image layers.
USER 101

EXPOSE 8080
CMD ["nginx", "-g", "daemon off;"]
