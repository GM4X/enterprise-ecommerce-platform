# syntax=docker/dockerfile:1.7

ARG NODE_IMAGE=node:26-alpine

# -----------------------------------------------------------------------------
# Stage 1: Build shared package, Fastify API, and React/Vite Web SPA + Courier PWA
# -----------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS builder
WORKDIR /app

# Copy workspace manifests first for optimal layer caching
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json ./packages/shared/package.json
COPY apps/api/package.json ./apps/api/package.json
COPY apps/web/package.json ./apps/web/package.json

RUN npm ci

# Copy source trees
COPY packages ./packages
COPY apps ./apps

# Build workspace packages in dependency order
RUN npm --workspace @ecommerce/shared run build \
 && npm --workspace @ecommerce/api run build \
 && npm --workspace @ecommerce/web run build

# Prune devDependencies for minimal runtime node_modules
RUN npm prune --omit=dev

# -----------------------------------------------------------------------------
# Stage 2: Nginx Web/PWA + TLS Reverse Proxy image
# -----------------------------------------------------------------------------
FROM nginx:1.27-alpine AS web-nginx

COPY --from=builder /app/apps/web/dist /usr/share/nginx/html
COPY nginx/nginx.conf /etc/nginx/nginx.conf

EXPOSE 80 443

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -q --spider http://127.0.0.1:80/nginx-health || exit 1

# -----------------------------------------------------------------------------
# Stage 3: Production API & Job Runner Runtime (default final target)
# -----------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS api
WORKDIR /app

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=4000

COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/node_modules ./node_modules

COPY --from=builder /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist

COPY --from=builder /app/apps/api/package.json ./apps/api/package.json
COPY --from=builder /app/apps/api/dist ./apps/api/dist
COPY --from=builder /app/apps/api/assets ./apps/api/assets
COPY --from=builder /app/apps/api/src/db/migrations ./apps/api/src/db/migrations
COPY --from=builder /app/apps/web/dist ./apps/web/dist

WORKDIR /app/apps/api

RUN mkdir -p /app/apps/api/storage/uploads /app/apps/api/storage/backups \
 && chown -R node:node /app

USER node

EXPOSE 4000

HEALTHCHECK --interval=15s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4000/api/v1/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "dist/index.js"]
