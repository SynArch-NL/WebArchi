# The smoke stack's mock OpenID Connect provider (iteration 20b, decision 10.10 of the
# authentication plan; packages/oidc-mock). Build context: repository root. Node runs the
# TypeScript sources directly (type stripping), as the app-api's image does; type checking happens
# in CI (`pnpm typecheck`). A test double, never an image for an installation.
FROM node:24.24.0-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS install
WORKDIR /repo
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable pnpm

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/oidc-mock/package.json packages/oidc-mock/
RUN pnpm install --frozen-lockfile --prod --filter @webarchi/oidc-mock...

COPY packages/oidc-mock/src packages/oidc-mock/src

FROM node:24.24.0-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202
ENV NODE_ENV=production
WORKDIR /repo
COPY --from=install /repo ./
COPY LICENSE THIRD_PARTY_NOTICES.md ./
USER node
EXPOSE 3012
CMD ["node", "packages/oidc-mock/src/serve.ts"]
