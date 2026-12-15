# syntax=docker/dockerfile:1.7
# AUDIUS bot image. Targets: `migrate` (applies database migrations) and `runtime` (the bot).

FROM node:26-bookworm-slim AS base
WORKDIR /app
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*

# Full dependency install (includes the Prisma CLI and TypeScript) for building and migrating.
FROM base AS deps
COPY package.json package-lock.json prisma.config.ts ./
COPY dashboard/package.json dashboard/package.json
COPY prisma ./prisma
RUN npm ci

FROM deps AS build
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npx prisma generate && npx tsc -p tsconfig.build.json

# One-shot job: `prisma migrate deploy`.
FROM deps AS migrate
ENV NODE_ENV=production
CMD ["npx", "prisma", "migrate", "deploy"]

# Production dependencies only (the dashboard workspace is excluded).
FROM base AS prod-deps
COPY package.json package-lock.json ./
COPY dashboard/package.json dashboard/package.json
RUN npm ci --omit=dev --ignore-scripts --workspaces=false

FROM base AS runtime
ENV NODE_ENV=production
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
USER node
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.HEALTH_PORT||3001)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/index.js"]
