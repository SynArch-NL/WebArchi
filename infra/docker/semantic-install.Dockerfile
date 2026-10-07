# One-shot installation of the semantic assets (packages/semantic-install) into HealthyData.
# Build context: repository root. Node runs the TypeScript sources directly (type stripping).
FROM node:24-bookworm-slim
WORKDIR /repo
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable pnpm

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/core/package.json packages/core/
COPY packages/semantic-install/package.json packages/semantic-install/
RUN pnpm install --frozen-lockfile --prod --filter @webarchi/semantic-install...

COPY packages/core/src packages/core/src
COPY packages/semantic-install/src packages/semantic-install/src
COPY packages/semantic-install/assets packages/semantic-install/assets

USER node
CMD ["node", "packages/semantic-install/src/cli.ts", "install"]
