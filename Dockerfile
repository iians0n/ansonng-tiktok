# ============================================================================
# Baton — Production Container Image (Railway / DigitalOcean / Render / Fly)
# ============================================================================
# Multi-stage Debian-slim build keeps better-sqlite3 native bindings working
# cleanly while minimizing runtime RAM (<150 MB) for Railway's 512 MB Free tier.

FROM node:22-bookworm-slim AS builder
WORKDIR /app

# Native build toolchain for better-sqlite3 fallback compilation
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 make g++ \
  && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM node:22-bookworm-slim AS runner
WORKDIR /app

# git is needed only for the safe sandboxed /tmp/baton-demo 1-click demo repos
RUN apt-get update && apt-get install -y --no-install-recommends \
    git ca-certificates \
  && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV HOSTNAME=0.0.0.0
ENV PORT=3000
ENV BATON_CLOUD_MODE=1

COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/next.config.ts ./next.config.ts
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/.next ./.next
COPY --from=builder /app/cli ./cli

RUN mkdir -p /app/data

EXPOSE 3000

CMD ["sh", "-c", "./node_modules/.bin/next start -H 0.0.0.0 -p ${PORT:-3000}"]
