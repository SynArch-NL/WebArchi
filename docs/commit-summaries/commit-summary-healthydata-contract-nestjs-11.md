# Commit summary: HealthyData's contract after its move to NestJS 11

Closes #147.

## Scope

HealthyData `main` at `ec84019` (its pull request #103: NestJS 11, `@nestjs/swagger` 11, and Fastify 5) publishes `GET /health` with the tag `Health`. The smoke step that compares HealthyData's contract with the client's snapshot therefore failed on every branch. This change updates the snapshot; the client's calls do not change.

## Changes

- `packages/healthydata-client/openapi/healthydata.openapi.json`: `GET /health` gains `"tags": ["Health"]`, written by `pnpm healthydata:contract:update` against a smoke stack with HealthyData `ec84019`.
  - Nothing else of the contract changed. The document also gained an empty description for the `200` of `/health`, which the snapshot leaves out as it does every description (`scripts/lib/healthydata-openapi.mjs`, `PROSE_KEYS`). The other paths differ from the old document only where the snapshot normalises them.
- `pnpm generate:healthydata-client` wrote the generated types byte for byte as they were: a tag is no type.

## Archi

Nothing ported.

## Validation

In one session on a clean smoke stack with HealthyData `main` at `ec84019`:

- `pnpm healthydata:contract:update`, `pnpm generate:healthydata-client`, and `pnpm healthydata:contract`: the contract equals the snapshot.
- `pnpm smoke:integration`: 151 of 151 steps, the contract step among them (13 paths); `pnpm test:gui`: 126 of 126.

Afterwards, `pnpm check`: generation (the client is current with the snapshot), types, lint, format, dependency rules, unit and performance tests.

## Known limitations and follow-up

None.
