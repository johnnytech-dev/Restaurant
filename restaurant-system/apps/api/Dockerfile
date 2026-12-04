# syntax=docker/dockerfile:1.7
# API image. Build from the REPO ROOT (the API depends on the packages/shared workspace):
#   docker build -f apps/api/Dockerfile -t studio-cafe-api .
# Runs as the non-root "node" user with production dependencies only. On start it applies pending
# migrations (prisma migrate deploy) and then boots the server (apps/api/scripts/start.mjs).

ARG NODE_IMAGE=node:20-alpine

# 1. All dependencies (for building)
FROM ${NODE_IMAGE} AS deps
WORKDIR /app
RUN apk add --no-cache openssl
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
# The lockfile lists every workspace, so npm needs the web manifest too (its dependencies are not installed).
COPY apps/web/package.json apps/web/
RUN npm ci --workspace @studio-cafe/shared --workspace @studio-cafe/api --include-workspace-root --ignore-scripts --no-audit --no-fund

# 2. Build shared + API (TypeScript -> dist)
FROM deps AS build
COPY packages/shared packages/shared
COPY apps/api apps/api
RUN npm run build -w @studio-cafe/shared \
 && npx --workspace @studio-cafe/api prisma generate \
 && npm run build -w @studio-cafe/api

# 3. Production dependencies only, plus the Prisma client generated for this (musl) platform
FROM ${NODE_IMAGE} AS prod-deps
WORKDIR /app
RUN apk add --no-cache openssl
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/api/prisma apps/api/prisma
RUN npm ci --omit=dev --workspace @studio-cafe/shared --workspace @studio-cafe/api --ignore-scripts --no-audit --no-fund \
 && npx --workspace @studio-cafe/api prisma generate \
 && npm cache clean --force

# 4. Runtime
FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production \
    PORT=4000
RUN apk add --no-cache openssl tini
WORKDIR /app
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=prod-deps --chown=node:node /app/package.json ./package.json
COPY --from=build --chown=node:node /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=build --chown=node:node /app/packages/shared/dist ./packages/shared/dist
COPY --from=build --chown=node:node /app/apps/api/package.json ./apps/api/package.json
COPY --from=build --chown=node:node /app/apps/api/dist ./apps/api/dist
COPY --from=build --chown=node:node /app/apps/api/prisma ./apps/api/prisma
COPY --from=build --chown=node:node /app/apps/api/scripts/start.mjs ./apps/api/scripts/start.mjs
# Local photo uploads (use STORAGE_PROVIDER=s3 in production: container disks are wiped on deploy).
RUN mkdir -p /app/apps/api/uploads && chown node:node /app/apps/api/uploads

USER node
WORKDIR /app/apps/api
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD wget -q -O /dev/null "http://127.0.0.1:${PORT}/health" || exit 1
# tini forwards SIGTERM to Node so the graceful shutdown in server.ts runs.
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "scripts/start.mjs"]
