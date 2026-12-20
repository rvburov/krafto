# syntax=docker/dockerfile:1
FROM node:24-bookworm-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530 AS build
ENV DEBIAN_FRONTEND=noninteractive ELECTRON_SKIP_BINARY_DOWNLOAD=1 PUPPETEER_SKIP_DOWNLOAD=1 \
    npm_config_jobs=2 NODE_OPTIONS=--max-old-space-size=2304
RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential python3 pkg-config libsecret-1-dev libx11-dev libxkbfile-dev git ca-certificates \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /opt/krafto
COPY package.json package-lock.json ./
COPY apps/service/package.json apps/service/package.json
COPY apps/mobile/package.json apps/mobile/package.json
COPY packages/contracts/package.json packages/contracts/package.json
RUN npm ci --no-audit --no-fund
COPY platform/package.json platform/yarn.lock platform/
COPY platform/apps/browser/package.json platform/apps/browser/package.json
COPY platform/apps/electron/package.json platform/apps/electron/package.json
COPY platform/packages/workspace/package.json platform/packages/workspace/package.json
RUN node node_modules/yarn/bin/yarn.js --cwd platform install --frozen-lockfile --network-timeout 120000
COPY . .
RUN npm run test:service && npm run build:foundation && npm run build \
    && node node_modules/tsx/dist/cli.mjs --test tests/deploy/gateway-origin.test.ts \
    && npm run build:theia-web

FROM node:24-bookworm-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530 AS app
ENV NODE_ENV=production HOME=/home/node SHELL=/bin/bash \
    KRAFTO_HOST=127.0.0.1 KRAFTO_PORT=4317 KRAFTO_SERVICE_URL=http://127.0.0.1:4317 \
    KRAFTO_DATA_DIR=/data/chats THEIA_CONFIG_DIR=/data/theia
RUN apt-get update && apt-get install -y --no-install-recommends \
    libsecret-1-0 libx11-6 libxkbfile1 git openssh-client bash python3 ca-certificates \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /opt/krafto
COPY --from=build /opt/krafto /opt/krafto
RUN mkdir -p /workspace /data/chats /data/theia /home/node \
    && chown -R node:node /workspace /data /home/node
USER node
EXPOSE 3001
CMD ["node", "deploy/start.mjs"]

FROM mcr.microsoft.com/playwright:v1.65.1-noble AS checks
WORKDIR /opt/checks
COPY --from=build /opt/krafto/node_modules/playwright-core ./node_modules/playwright-core
COPY tests/platform/smoke.cjs ./smoke.cjs
COPY tests/deploy/proxy-smoke.cjs ./proxy-smoke.cjs
CMD ["node", "smoke.cjs", "web"]
