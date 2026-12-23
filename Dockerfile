# Production image for the Next.js app (standalone output). Built for
# linux/amd64 by scripts/deploy.sh, or by the manual GitHub release.

FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
COPY packages/scene-core ./packages/scene-core
RUN npm ci --no-audit --no-fund

FROM node:22-bookworm-slim AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# NEXT_PUBLIC_* values are inlined into the client bundle at build time.
ARG NEXT_PUBLIC_SITE_URL
ARG NEXT_PUBLIC_MEDIA_BASE_URL
ARG NEXT_PUBLIC_TIANDITU_KEY
# Commit identifier recorded with every error report (.git is not in the context).
ARG APP_RELEASE
ENV APP_RELEASE=$APP_RELEASE \
    NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL \
    NEXT_PUBLIC_MEDIA_BASE_URL=$NEXT_PUBLIC_MEDIA_BASE_URL \
    NEXT_PUBLIC_TIANDITU_KEY=$NEXT_PUBLIC_TIANDITU_KEY \
    NEXT_TELEMETRY_DISABLED=1 \
    NODE_OPTIONS=--max-old-space-size=4096
# Keep the traced Linux dependencies in their own layer. A new Next build ID
# changes the application bundle even if every dependency is unchanged.
RUN npm run build && npm run build:thumbnail-worker \
    && mv .next/standalone/node_modules .next/traced_modules

FROM node:22-bookworm-slim AS runner
WORKDIR /app
# The lockfile pins the browser installer and Chromium revision together. Only
# the headless shell is needed; its OS libraries are installed in the final image.
COPY --from=deps /app/node_modules/playwright-core /tmp/playwright-core
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
# Uploads use FFmpeg, sharp and an isolated software-WebGL model renderer.
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg \
    && node /tmp/playwright-core/cli.js install --with-deps --only-shell chromium \
    && chmod -R a+rX /ms-playwright \
    && rm -rf /tmp/playwright-core /var/lib/apt/lists/*
ENV NODE_ENV=production \
    HOSTNAME=0.0.0.0 \
    PORT=3000 \
    NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules/playwright-core ./node_modules/playwright-core
COPY --from=builder --chown=node:node /app/.next/traced_modules ./node_modules
COPY --from=builder /app/public ./public
COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static
# Read by /api/errors to map browser stacks; never served as static files.
COPY --from=builder --chown=node:node /app/.next/client-sourcemaps ./.next/client-sourcemaps
COPY --from=builder /app/.next/model-thumbnail-worker.cjs ./
COPY --chown=node:node scripts/standalone-http.cjs ./
USER node
RUN node model-thumbnail-worker.cjs --smoke
EXPOSE 3000
CMD ["node", "--require", "./standalone-http.cjs", "server.js"]
