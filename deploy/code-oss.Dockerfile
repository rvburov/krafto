# syntax=docker/dockerfile:1
FROM node:24.22.3-bookworm-slim AS build-tools
RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential ca-certificates git libkrb5-dev libsecret-1-dev libx11-dev \
    libxkbfile-dev pkg-config python-is-python3 && rm -rf /var/lib/apt/lists/*
RUN npm install --global pnpm@12.16.0

FROM build-tools AS source
ARG CODE_OSS_COMMIT=fd90a6deb021003d28f232fd2199a70348aa3d28
ENV BUILD_SOURCEVERSION=${CODE_OSS_COMMIT} \
    VSCODE_SEQUENTIAL_NATIVE_INSTALLS=1 \
    pnpm_config_frozen_lockfile=true \
    pnpm_config_child_concurrency=2 \
    MAKEFLAGS=-j2
WORKDIR /build/vscode
COPY --from=vscode --exclude=.git . .
RUN git init -q && pnpm install --frozen-lockfile

FROM source AS web-build
RUN VSCODE_QUALITY=stable GOMEMLIMIT=1024MiB GOMAXPROCS=2 \
    pnpm run gulp vscode-reh-web-linux-x64

FROM node:24.22.3-bookworm-slim AS code-oss
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates git libkrb5-3 libsecret-1-0 procps ripgrep && rm -rf /var/lib/apt/lists/*
COPY --from=web-build --chown=node:node /build/vscode-reh-web-linux-x64 /opt/code-oss

FROM node:24.22.3-bookworm-slim AS krafto-build
WORKDIR /opt/krafto
COPY package.json package-lock.json ./
COPY apps/service/package.json apps/service/package.json
COPY apps/mobile/package.json apps/mobile/package.json
COPY packages/contracts/package.json packages/contracts/package.json
RUN npm ci --no-audit --no-fund
COPY apps ./apps
COPY packages ./packages
RUN npm run test:service && npm run build:foundation
COPY platform/code-oss ./platform/code-oss
RUN mkdir -p platform/code-oss/krafto-chat/media && \
    cp -a apps/mobile/dist/. platform/code-oss/krafto-chat/media/ && \
    npm prune --omit=dev --no-audit --no-fund

FROM code-oss AS app
ENV NODE_ENV=production HOME=/home/node SHELL=/bin/bash \
    KRAFTO_HOST=127.0.0.1 KRAFTO_PORT=4317 KRAFTO_SERVICE_URL=http://127.0.0.1:4317 \
    KRAFTO_DATA_DIR=/data/chats KRAFTO_WELCOME_FILE=/workspace/README.md
WORKDIR /opt/krafto
COPY --from=krafto-build /opt/krafto /opt/krafto
COPY --from=krafto-build /opt/krafto/platform/code-oss/krafto-chat /opt/code-oss/extensions/krafto-chat
COPY --from=krafto-build /opt/krafto/platform/code-oss/krafto-theme /opt/code-oss/extensions/krafto-theme
COPY deploy/start-code-oss.mjs deploy/CODE-OSS-WORKSPACE.md ./deploy/
COPY scripts/configure-code-oss-web.mjs ./scripts/
RUN node scripts/configure-code-oss-web.mjs /opt/code-oss
RUN mkdir -p /workspace /data/chats /data/code-oss /run/krafto /home/node \
    && chown -R node:node /workspace /data /run/krafto /home/node
USER node
EXPOSE 3001
CMD ["node", "deploy/start-code-oss.mjs"]
