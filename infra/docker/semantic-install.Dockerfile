# One-shot installation of the semantic assets (packages/semantic-install) into HealthyData.
# Build context: repository root. Node runs the TypeScript sources directly (type stripping).
FROM node:24.24.0-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202
WORKDIR /repo
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable pnpm

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/core/package.json packages/core/
COPY packages/archimate-io/package.json packages/archimate-io/
COPY packages/model-rdf/package.json packages/model-rdf/
COPY packages/healthydata-client/package.json packages/healthydata-client/
COPY packages/semantic-install/package.json packages/semantic-install/
RUN pnpm install --frozen-lockfile --prod --filter @webarchi/semantic-install...

COPY packages/core/src packages/core/src
COPY packages/archimate-io/src packages/archimate-io/src
COPY packages/model-rdf/src packages/model-rdf/src
COPY packages/healthydata-client/src packages/healthydata-client/src
COPY packages/semantic-install/src packages/semantic-install/src
COPY packages/semantic-install/assets packages/semantic-install/assets
COPY LICENSE THIRD_PARTY_NOTICES.md ./

USER node
CMD ["node", "packages/semantic-install/src/cli.ts", "install"]
