FROM node:22-bookworm-slim AS base
WORKDIR /app
FROM base AS ui
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci --no-audit
COPY backend/src /app/backend/src
COPY frontend/ .
RUN VITE_API_URL=/api VITE_FLEET_INTERNAL_LOGIN_OPTIONS=1 npx vite build
RUN gzip -k -9 dist/assets/*.js dist/assets/*.css
FROM caddy:2 AS web
COPY --from=ui /app/frontend/dist /srv
COPY Caddyfile /etc/caddy/Caddyfile
FROM base AS api
RUN apt-get update && apt-get install -y openssl python3 make g++ && rm -rf /var/lib/apt/lists/*
COPY backend/package*.json ./
RUN npm ci --legacy-peer-deps --no-audit
COPY backend/ .
COPY scripts/bootstrap-fleet.cjs ./
RUN npx prisma generate && npm run build && test -f dist/main.js
ENV NODE_ENV=production
CMD ["node","dist/main.js"]
