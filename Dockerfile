# syntax=docker/dockerfile:1
FROM node:24-bookworm-slim

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PLAYWRIGHT_BROWSERS_PATH=/ms-playwright

WORKDIR /app

COPY package.json package-lock.json ./
# devDependencies are needed for the build (tailwind, typescript).
RUN npm ci --include=dev

# System libraries + Chromium for real application submission.
RUN apt-get update && apt-get install -y --no-install-recommends postgresql-client \
    && npx playwright-core install --with-deps chromium chromium-headless-shell \
    && rm -rf /var/lib/apt/lists/*

COPY . .
RUN npm run build && npm prune --omit=dev

RUN mkdir -p /app/data && chown -R node:node /app/data /ms-playwright
USER node

EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["npm", "start"]
