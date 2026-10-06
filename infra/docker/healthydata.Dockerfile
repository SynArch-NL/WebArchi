# HealthyData API, gebouwd uit .cache/healthydata (origin/main, zie scripts/healthydata-sync.mjs).
# De Node-basis volgt de Dockerfile van HealthyData-main; de commit staat als
# org.opencontainers.image.revision-label op het image (gezet in docker-compose).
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
