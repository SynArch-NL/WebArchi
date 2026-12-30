# WebArchi app-api. Build context: repository root.
# Node runs the TypeScript sources of the app-api and its workspace packages directly (type
# stripping); type checking happens in CI (`pnpm typecheck`).
FROM node:24.24.0-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS install
WORKDIR /repo
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable pnpm

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/app-api/package.json apps/app-api/
COPY packages/core/package.json packages/core/
COPY packages/archimate-io/package.json packages/archimate-io/
COPY packages/model-rdf/package.json packages/model-rdf/
COPY packages/healthydata-client/package.json packages/healthydata-client/
COPY packages/notation/package.json packages/notation/
COPY packages/exchange/package.json packages/exchange/
RUN pnpm install --frozen-lockfile --prod --filter @webarchi/app-api...

COPY packages/core/src packages/core/src
COPY packages/archimate-io/src packages/archimate-io/src
COPY packages/model-rdf/src packages/model-rdf/src
COPY packages/healthydata-client/src packages/healthydata-client/src
COPY packages/notation/src packages/notation/src
COPY packages/exchange/src packages/exchange/src
COPY apps/app-api/src apps/app-api/src

FROM node:24.24.0-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202
ENV NODE_ENV=production
WORKDIR /repo
COPY --from=install /repo ./
COPY LICENSE THIRD_PARTY_NOTICES.md ./
USER node
EXPOSE 3200
CMD ["node", "apps/app-api/src/server.ts"]
