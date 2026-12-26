# syntax=docker/dockerfile:1

# ==============================================================================
# Stage 1: Build monorepo packages, Express 5 API, and React 19 SPA
# ==============================================================================
FROM node:24-slim AS builder

WORKDIR /app

# Copy workspace manifests first for optimal Docker layer caching
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json ./packages/shared/
COPY packages/analyzer/package.json ./packages/analyzer/
COPY packages/graph/package.json ./packages/graph/
COPY packages/rules/package.json ./packages/rules/
COPY packages/ai/package.json ./packages/ai/
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/

RUN npm ci

# Copy application & package sources
COPY packages ./packages
COPY apps ./apps

# Optional public build-time variable for Google Identity Services button
ARG VITE_GOOGLE_CLIENT_ID=""
ENV VITE_GOOGLE_CLIENT_ID=${VITE_GOOGLE_CLIENT_ID}

# Compile all TypeScript 6.x packages, API, and production Vite SPA bundle
RUN npm run build

# ==============================================================================
# Stage 2: Minimal production runtime (single-origin API + static SPA)
# ==============================================================================
FROM node:24-slim AS runner

WORKDIR /app

RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates \
  && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production
ENV PORT=10000

# Install production dependencies only
COPY package.json package-lock.json ./
COPY packages/shared/package.json ./packages/shared/
COPY packages/analyzer/package.json ./packages/analyzer/
COPY packages/graph/package.json ./packages/graph/
COPY packages/rules/package.json ./packages/rules/
COPY packages/ai/package.json ./packages/ai/
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/

RUN npm ci --omit=dev && npm cache clean --force

# Copy compiled artifacts from builder stage
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/packages/analyzer/dist ./packages/analyzer/dist
COPY --from=builder /app/packages/graph/dist ./packages/graph/dist
COPY --from=builder /app/packages/rules/dist ./packages/rules/dist
COPY --from=builder /app/packages/ai/dist ./packages/ai/dist
COPY --from=builder /app/apps/api/dist ./apps/api/dist
COPY --from=builder /app/apps/web/dist ./apps/web/dist

# Ensure non-root runtime user owns /app and writable temp dirs
RUN chown -R node:node /app
USER node

EXPOSE 10000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 10000) + '/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "apps/api/dist/index.js"]
