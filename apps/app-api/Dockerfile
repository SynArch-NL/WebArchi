# WebArchi app-api. Build context: repository root.
FROM node:24-bookworm-slim AS build
WORKDIR /repo
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable pnpm

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/app-api/package.json apps/app-api/
RUN pnpm install --frozen-lockfile --filter @webarchi/app-api...

COPY apps/app-api apps/app-api
RUN pnpm --filter @webarchi/app-api build \
  && pnpm --filter @webarchi/app-api deploy --prod /out

FROM node:24-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /out ./
USER node
EXPOSE 3200
CMD ["node", "dist/server.js"]
