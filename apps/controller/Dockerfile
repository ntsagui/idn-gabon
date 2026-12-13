# syntax=docker/dockerfile:1.7
# Build context = monorepo root.

ARG NODE_VERSION=22

FROM node:${NODE_VERSION}-slim AS deps
COPY --from=oven/bun:1.3.11-slim /usr/local/bin/bun /usr/local/bin/bun
WORKDIR /app
COPY . .
RUN bun install --frozen-lockfile

FROM deps AS builder
ARG NEXT_PUBLIC_CONVEX_URL
ENV NEXT_PUBLIC_CONVEX_URL=${NEXT_PUBLIC_CONVEX_URL}
ARG NEXT_PUBLIC_CONVEX_SITE_URL
ARG NEXT_PUBLIC_SITE_URL
ENV NEXT_PUBLIC_CONVEX_SITE_URL=${NEXT_PUBLIC_CONVEX_SITE_URL}
ENV NEXT_PUBLIC_SITE_URL=${NEXT_PUBLIC_SITE_URL}
ENV CONVEX_SITE_URL=${NEXT_PUBLIC_CONVEX_SITE_URL}
ENV NEXT_TELEMETRY_DISABLED=1
RUN cd apps/controller && node ../../node_modules/next/dist/bin/next build --webpack

FROM node:${NODE_VERSION}-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
ARG NEXT_PUBLIC_CONVEX_SITE_URL
ARG NEXT_PUBLIC_SITE_URL
ENV NEXT_PUBLIC_CONVEX_SITE_URL=${NEXT_PUBLIC_CONVEX_SITE_URL}
ENV NEXT_PUBLIC_SITE_URL=${NEXT_PUBLIC_SITE_URL}
ENV CONVEX_SITE_URL=${NEXT_PUBLIC_CONVEX_SITE_URL}
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=8080
ENV HOSTNAME=0.0.0.0

RUN groupadd -g 1001 nodejs && useradd -u 1001 -g nodejs nextjs

COPY --from=builder --chown=nextjs:nodejs /app/apps/controller/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/apps/controller/.next/static ./apps/controller/.next/static
# apps/controller has no public/ folder — add a COPY line here if/when one is added.

USER nextjs
EXPOSE 8080
CMD ["node", "apps/controller/server.js"]
