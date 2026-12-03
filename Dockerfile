# syntax=docker/dockerfile:1

# ---------- stage 1: dependencies ----------
# Production dependencies only, resolved from the lockfile. Copied verbatim into
# the runtime image so the shipped tree is exactly what was tested.
FROM oven/bun:1.4-alpine AS deps
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production

# ---------- stage 2: build ----------
# Needs dev dependencies (Vite, TypeScript, Tailwind).
FROM oven/bun:1.4-alpine AS build
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY . .
# Vite reads nothing secret at build time — all config is injected at runtime.
RUN bun run build


# ---------- stage 3: runtime ----------
# Node 22 runs the bundled server (server/index.ts targets Node, not Bun), which
# keeps the production runtime boring and widely supported.
FROM node:22-alpine AS runtime
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000

# tini reaps zombies and forwards SIGTERM so `docker stop` is graceful.
RUN apk add --no-cache tini

COPY --from=deps  /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/shared ./shared
# Migrations run automatically on boot; the SQL files must ship with the image.
COPY --from=build /app/drizzle ./drizzle
COPY package.json ./

# Writable upload dir for the local-storage fallback (mount a volume over it).
RUN mkdir -p /app/public/uploads && chown -R node:node /app
USER node

EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "dist/server/index.js"]
