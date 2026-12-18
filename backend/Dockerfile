# ---------- Build stage ----------
FROM node:22-bookworm-slim AS build

# openssl: Prisma engines; python3/make/g++: fallback build for native modules (bcrypt)
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl python3 make g++ \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY prisma/schema.prisma ./prisma/schema.prisma
COPY prisma/migrations ./prisma/migrations
COPY tsconfig.json tsconfig.build.json nest-cli.json ./
COPY src ./src

# Generate the client before compiling Nest.
RUN npx prisma generate && npm run build \
 && npm prune --omit=dev \
 && npx prisma generate

# ---------- Runtime stage ----------
FROM node:22-bookworm-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
ENV NODE_ENV=production \
    PORT=3001

COPY --from=build /app/package.json /app/package-lock.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/prisma ./prisma
# Import templates are resolved from process.cwd()/FileTemplate_mau
COPY FileTemplate_mau ./FileTemplate_mau

# Evidence photos are written to process.cwd()/uploads (mount a volume here)
RUN mkdir -p uploads/mobile-evidence uploads/work-evidence \
 && chown -R node:node /app/uploads

USER node
EXPOSE 3001

# Migrations are NOT applied automatically: back up the DB, then run
#   docker compose run --rm backend npx prisma migrate deploy
CMD ["node", "dist/main.js"]
