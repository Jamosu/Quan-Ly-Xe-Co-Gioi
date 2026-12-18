FROM node:22-bookworm-slim AS base
WORKDIR /app
FROM base AS ui
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci --legacy-peer-deps --no-audit
COPY backend/src /app/backend/src
COPY frontend/ .
RUN VITE_API_URL=/api npx vite build
FROM caddy:2 AS web
COPY --from=ui /app/frontend/dist /srv
COPY Caddyfile /etc/caddy/Caddyfile
FROM base AS api
RUN apt-get update && apt-get install -y openssl && rm -rf /var/lib/apt/lists/*
COPY backend/package*.json ./
RUN npm ci --legacy-peer-deps --no-audit
COPY backend/ .
RUN npx prisma generate && npm run build
ENV NODE_ENV=production
CMD ["node","dist/main.js"]
