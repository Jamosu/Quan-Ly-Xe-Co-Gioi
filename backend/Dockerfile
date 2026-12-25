# syntax=docker/dockerfile:1.7
#
# Layer strategy (fast rebuilds):
#   deps      -> npm ci            (re-runs only when package-lock.json changes)
#   prod-deps -> prune + generate  (re-runs only when lockfile or schema changes)
#   build     -> nest build        (re-runs when src changes)
#   runtime   -> dist copied last, so a code change only replaces that layer
# npm and apt downloads are kept in BuildKit cache mounts between builds.

# ---------- Base: runtime OS packages ----------
FROM node:22-bookworm-slim AS base
RUN --mount=type=cache,target=/var/cache/apt,sharing=locked \
    --mount=type=cache,target=/var/lib/apt,sharing=locked \
    rm -f /etc/apt/apt.conf.d/docker-clean \
 && apt-get update \
 && apt-get install -y --no-install-recommends openssl
WORKDIR /app
ENV NPM_CONFIG_UPDATE_NOTIFIER=false \
    NPM_CONFIG_FUND=false \
    NPM_CONFIG_AUDIT=false

# ---------- All dependencies (dev + prod) ----------
FROM base AS deps
# Toolchain only as a fallback when a native module (bcrypt) has no prebuilt binary
RUN --mount=type=cache,target=/var/cache/apt,sharing=locked \
    --mount=type=cache,target=/var/lib/apt,sharing=locked \
    apt-get update \
 && apt-get install -y --no-install-recommends python3 make g++
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm \
    npm ci --prefer-offline

# ---------- Compile ----------
FROM deps AS build
COPY prisma/schema.prisma ./prisma/schema.prisma
RUN npx prisma generate
COPY tsconfig.json tsconfig.build.json nest-cli.json ./
COPY src ./src
RUN npx nest build

# ---------- Production node_modules ----------
FROM deps AS prod-deps
COPY prisma/schema.prisma ./prisma/schema.prisma
RUN npm prune --omit=dev \
 && npx prisma generate

# ---------- Runtime ----------
FROM base AS runtime
ENV NODE_ENV=production \
    PORT=3001

# Stable layers first ...
COPY --from=prod-deps /app/node_modules ./node_modules
COPY package.json package-lock.json ./
# Import templates are resolved from process.cwd()/FileTemplate_mau
COPY FileTemplate_mau ./FileTemplate_mau
COPY prisma/schema.prisma ./prisma/schema.prisma
COPY prisma/migrations ./prisma/migrations
# Evidence photos are written to process.cwd()/uploads (mount a volume here)
RUN mkdir -p /app/var/driver-push && chown node:node /app/var/driver-push && chmod 700 /app/var/driver-push
RUN mkdir -p uploads/mobile-evidence uploads/work-evidence \
 && chown -R node:node /app/uploads
# ... compiled code last (changes on every release)
COPY --from=build /app/dist ./dist

USER node
EXPOSE 3001

# Migrations are NOT applied automatically: back up the DB, then run
#   docker compose run --rm backend npx prisma migrate deploy
CMD ["node", "dist/main.js"]
