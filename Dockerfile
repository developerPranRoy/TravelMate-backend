# syntax=docker/dockerfile:1

FROM node:20-alpine AS base
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm install
COPY prisma ./prisma
RUN npx prisma generate
COPY . .

# Local development stage (used by docker-compose)
FROM base AS development
EXPOSE 5000
CMD ["npm", "run", "dev"]

# Production stage (default, used by Render)
FROM base AS production
RUN npm run build
ENV NODE_ENV=production
# Neon's pooled connection (PgBouncer) cannot hold the session-level advisory
# lock Prisma takes before migrating, which fails deploys with P1002. This flag
# makes Prisma skip the lock; safe because the service runs a single instance.
ENV PRISMA_SCHEMA_DISABLE_ADVISORY_LOCK=true
EXPOSE 5000
# Apply migrations and seed demo data (idempotent upserts) before serving traffic.
# migrations run over the direct database host; see scripts/migrate.js.
CMD ["sh", "-c", "node scripts/migrate.js && npx tsx prisma/seed.ts && node dist/index.js"]
