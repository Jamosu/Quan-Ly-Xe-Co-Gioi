# syntax=docker/dockerfile:1.7
#
# Build context = repository root (see docker-compose.yml), because the frontend
# imports shared utilities from ../backend/src (catalog codes, permissions,
# report codes...). Only frontend/ and backend/src are sent (see
# frontend/Dockerfile.dockerignore); backend code is used at build time only.

# ---------- Build stage ----------
FROM node:22-bookworm-slim AS build
WORKDIR /app/frontend
ENV NPM_CONFIG_UPDATE_NOTIFIER=false \
    NPM_CONFIG_FUND=false \
    NPM_CONFIG_AUDIT=false

# Re-runs only when the lockfile changes; downloads cached between builds
COPY frontend/package.json frontend/package-lock.json ./
RUN --mount=type=cache,target=/root/.npm \
    npm ci --prefer-offline

# Shared backend utilities imported via ../../../../backend/src/...
COPY backend/src /app/backend/src

# Only the files the build needs (keeps the cache stable)
COPY frontend/index.html frontend/vite.config.ts frontend/tsconfig.json frontend/tsconfig.node.json frontend/postcss.config.js frontend/tailwind.config.js ./
COPY frontend/public ./public
COPY frontend/src ./src

# Same-origin API by default. Without this the bundle falls back to the old
# Render backend (see src/api/client.ts). .env* files are excluded.
ARG VITE_API_URL=/api
ENV VITE_API_URL=${VITE_API_URL}

# Type checking (tsc) is skipped by default to speed up deploy builds; run
# `npm run build` locally/CI before pushing, or build with --build-arg TYPECHECK=true
ARG TYPECHECK=false
RUN if [ "$TYPECHECK" = "true" ]; then npx tsc; fi \
 && npx vite build

# ---------- Runtime stage ----------
FROM nginx:1.27-alpine
COPY frontend/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/frontend/dist /usr/share/nginx/html
EXPOSE 80
