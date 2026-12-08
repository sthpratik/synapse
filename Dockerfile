FROM node:26.14.0-bookworm

ARG TARGETARCH
ARG K6_VERSION=v2.4.0

# Chromium + deps for Puppeteer; k6 from GitHub (apt repo has no arm64)
RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates \
      curl \
      chromium \
      fonts-liberation \
      libasound2 \
      libatk-bridge2.0-0 \
      libatk1.0-0 \
      libcups2 \
      libdbus-1-3 \
      libdrm2 \
      libgbm1 \
      libgtk-3-0 \
      libnspr4 \
      libnss3 \
      libx11-xcb1 \
      libxcomposite1 \
      libxdamage1 \
      libxrandr2 \
      xdg-utils \
  && K6_ARCH=$(case "${TARGETARCH}" in amd64) echo amd64 ;; arm64) echo arm64 ;; *) echo amd64 ;; esac) \
  && curl -fsSL "https://github.com/grafana/k6/releases/download/${K6_VERSION}/k6-${K6_VERSION}-linux-${K6_ARCH}.tar.gz" \
     | tar -xz -C /tmp \
  && mv /tmp/k6-${K6_VERSION}-linux-${K6_ARCH}/k6 /usr/local/bin/k6 \
  && chmod +x /usr/local/bin/k6 \
  && rm -rf /tmp/k6-${K6_VERSION}-linux-${K6_ARCH} /var/lib/apt/lists/* \
  && k6 version

ENV PUPPETEER_SKIP_DOWNLOAD=true \
    PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium \
    PORT=3000 \
    DATA_DIR=/data \
    CONFIG_DIR=/configs \
    MAX_CONCURRENT_RUNS=1 \
    REPORT_TTL_DAYS=30

WORKDIR /app

COPY package.json package-lock.json ./
COPY scripts ./scripts
# skip postinstall (host k6 installer) and prepare (needs src/)
# do not set NODE_ENV=production yet — need typescript (devDependency) to build
RUN npm ci --ignore-scripts

COPY tsconfig.json ./
COPY src ./src
RUN npm run build \
  && npm prune --omit=dev

ENV NODE_ENV=production

COPY configs ./configs

EXPOSE 3000
VOLUME ["/data", "/configs"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD curl -fsS http://127.0.0.1:3000/api/health || exit 1

CMD ["node", "dist/server.js"]
