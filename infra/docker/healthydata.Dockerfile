# HealthyData API, built from .cache/healthydata (origin/main, see scripts/healthydata-sync.mjs).
# The Node base image follows the Dockerfile of HealthyData main; the commit is set as the
# org.opencontainers.image.revision label on the image (in docker-compose).
ARG NODE_IMAGE=node:22-bookworm-slim
FROM ${NODE_IMAGE}

WORKDIR /app
ENV NPM_CONFIG_UPDATE_NOTIFIER=false

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build && npm prune --omit=dev

ENV NODE_ENV=production
EXPOSE 3000
CMD ["node", "dist/src/main.js"]
