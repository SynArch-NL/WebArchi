# WebArchi web: production build served by nginx, which proxies /api/ to the app-api.
# Build context: repository root.
FROM node:24.24.0-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS build
WORKDIR /repo
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable pnpm

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/web/package.json apps/web/
COPY packages/app-api-client/package.json packages/app-api-client/
COPY packages/core/package.json packages/core/
COPY packages/notation/package.json packages/notation/
COPY packages/diagram/package.json packages/diagram/
COPY packages/editing/package.json packages/editing/
COPY packages/texts/package.json packages/texts/
RUN pnpm install --frozen-lockfile --filter @webarchi/web...

COPY packages/app-api-client/src packages/app-api-client/src
COPY packages/core/src packages/core/src
COPY packages/notation/src packages/notation/src
COPY packages/diagram/src packages/diagram/src
COPY packages/editing/src packages/editing/src
COPY packages/texts/src packages/texts/src
COPY apps/web apps/web
RUN pnpm --filter @webarchi/web build

# nginx serves over TLS with the certificate its sidecar writes into /certs (the stack's CA in the
# smoke stack, ACME in the preview). The entrypoint (infra/docker/web-entrypoint.sh) writes nginx's
# settings from the environment (web-config.sh), waits for the files, reloads nginx itself when the
# certificate changes, and passes nginx's error log through a filter that cuts the queries from it
# (web-error-log.sh); the container runs with init: true so that the watcher's processes are reaped
# (infra/docker/README.md, "The web").
FROM nginx:1.30.9-alpine@sha256:83cc137be6094da4a311e2882a048eb15d463ff06250f4c05dd611d27468bdce
COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY infra/docker/pki/wait-for-files.sh /pki/wait-for-files.sh
COPY infra/docker/web-config.sh /pki/web-config.sh
COPY infra/docker/web-entrypoint.sh /pki/web-entrypoint.sh
COPY infra/docker/web-error-log.sh /pki/web-error-log.sh
COPY --from=build /repo/apps/web/dist /usr/share/nginx/html
# Beside the licences of the packages in the bundle, which the build wrote (#666, ADR-0023).
COPY LICENSE THIRD_PARTY_NOTICES.md /usr/share/nginx/html/licences/
EXPOSE 443
ENTRYPOINT ["/bin/sh", "/pki/web-entrypoint.sh"]
CMD ["nginx", "-g", "daemon off;"]
