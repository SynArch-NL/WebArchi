# Testaanpak en lokale randvoorwaarden

Dit document beschrijft hoe WebArchi getest wordt en wat daarvoor lokaal nodig is. De uitgangspunten staan in [ontwikkelafspraken.md](ontwikkelafspraken.md) §9 en §10.

## Uitgangspunt

Alle tests, fixtures en scripts staan in de repo. Lokale randvoorwaarden (Docker-volumes, `node_modules`, `.cache/`, `.env`-bestanden, secrets) blijven buiten de repo, maar zijn met de commando's hieronder reproduceerbaar op te bouwen.

## Benodigdheden

- Node.js 24 of hoger (`.nvmrc`), met pnpm via corepack: eenmalig `corepack enable pnpm`.
- Docker Desktop of een compatibele runtime, met Docker Compose.
- Git met leestoegang tot `git@github.com:SynArch-NL/HealthyData.git`. Een andere bron stel je in met `HEALTHYDATA_REPO_URL`.
- De Archi-referentiebron: `git submodule update --init` (alleen nodig voor werk dat Archi-bronbestanden leest).

## Testlagen

| Laag | Waar | Commando | Vereist |
| --- | --- | --- | --- |
| Unit | `apps/*/test`, `scripts/**/*.test.mjs` | `pnpm test` | niets buiten Node |
| Typecheck | alle TypeScript-workspaces | `pnpm typecheck` | niets buiten Node |
| Lint en formattering | hele repo | `pnpm lint`, `pnpm format:check` | niets buiten Node |
| Architectuurregels | `.dependency-cruiser.cjs` | `pnpm depcruise` | niets buiten Node |
| Smoke / integratie | `tests/integration` | `pnpm smoke:integration` | draaiende `webarchi-smoke`-stack |

`pnpm check` draait de eerste vier lagen achter elkaar.

De architectuurregels bewaken onder meer de volgende grenzen:

- de webapp importeert niets uit de app-api;
- de app-api gebruikt geen databasedrivers;
- browsercode gebruikt geen Node-builtins;
- niemand importeert uit `archi-master/`;
- productiecode importeert geen devDependencies.

## Docker-stacks

| Stack | Web | App-api | HealthyData | PostgreSQL |
| --- | --- | --- | --- | --- |
| `webarchi-preview` | 5273 | 3200 | 3010 | 5442 |
| `webarchi-smoke` | 5274 | 3201 | 3011 | 5443 |

Alle poorten luisteren alleen op `127.0.0.1`.

Iedere stack bestaat uit vijf services:

- `healthydata-postgres`: PostgreSQL 16;
- `healthydata-schema`: past bij iedere start het OneDB-schema van HealthyData-`main` toe;
- `healthydata-api`;
- `app-api`;
- `web`: nginx met de productiebuild en een `/api`-proxy.

### Smoke-stack

```bash
pnpm stack:test:up
```

```bash
pnpm smoke:integration
```

```bash
pnpm stack:test:down
```

`stack:test:down` verwijdert ook de volumes. De smoke-stack mag vervuild en opnieuw opgebouwd worden. Gebruik hem niet voor handmatige preview of demo's.

### Preview-stack

```bash
pnpm stack:preview:update
```

Deze opdracht start de preview of werkt hem bij:

- HealthyData wordt op `origin/main` gezet en herbouwd;
- het schema wordt idempotent toegepast;
- app-api en web worden herbouwd;
- het PostgreSQL-volume blijft behouden.

Verder:

- `pnpm stack:preview:stop` en `pnpm stack:preview:down` stoppen de stack zonder data te verwijderen.
- `pnpm stack:preview:destroy -- --confirm` en `pnpm stack:preview:reset -- --confirm` verwijderen de previewdata. Gebruik ze alleen op expliciet verzoek; zonder `--confirm` weigert het script.
- De preview genereert bij de eerste start een eigen `TRIPLE_MUTATION_TOKEN` in `.cache/preview-mutation-token`.

## HealthyData volgt `main`

De stacks bouwen HealthyData uit `.cache/healthydata`, een clone die alleen door scripts wordt beheerd. Wat er gebeurt:

1. `pnpm healthydata:sync` (automatisch vóór iedere `up`/`update`) haalt `origin/main` op, zet de clone daar detached op en verwijdert lokale wijzigingen.
2. Het HealthyData-image wordt gebouwd met `infra/docker/healthydata.Dockerfile`. Dat gebruikt het Node-basisimage uit de Dockerfile van HealthyData-`main` en krijgt de commit als label `org.opencontainers.image.revision`.
3. `pnpm healthydata:check` vergelijkt het label van iedere draaiende stack met `git ls-remote origin refs/heads/main`. De smoke-suite stopt bij een verschil.

PostgreSQL volgt niet automatisch: een major-upgrade van PostgreSQL vraagt een expliciete datamigratie.

## Smoke-suite

`tests/integration/smoke-suite.mjs` controleert, uitsluitend lezend:

| Stap | Controle |
| --- | --- |
| HealthyData runs origin/main | revisielabel van de draaiende container = `origin/main` |
| HealthyData is healthy | `GET /health` |
| SHACL Core 1.0 | `GET /validation/capabilities` meldt profiel `SHACL Core 1.0` |
| app-api | `GET /api/health`: `status: ok`, HealthyData `up`, `Server-Timing`-header aanwezig |
| OpenAPI | `GET /api/docs/openapi.json` bevat `/api/health` |
| web | de applicatieshell wordt geserveerd |
| proxy | `GET /api/health` via de web-container bereikt de app-api |

Iedere leesaanvraag heeft een harde grens van 10 seconden. Het resultaat staat in `test-results/smoke/stack-smoke.json`. Andere basis-URL's stel je in met `WEBARCHI_SMOKE_WEB_URL`, `WEBARCHI_SMOKE_APP_API_URL` en `WEBARCHI_SMOKE_HEALTHYDATA_URL`.

## Lokaal ontwikkelen

`pnpm dev` start:

- de app-api via `node --watch` (Node's eigen TypeScript-ondersteuning) op poort 3202;
- de Vite-devserver op poort 5272.

De app-api gebruikt standaard de HealthyData van de smoke-stack (3011), nooit die van de preview: lokale ontwikkeling kan testdata schrijven. Een andere bron stel je in met `HEALTHYDATA_API_BASE_URL`.

De app-api leest uitsluitend variabelen met een eigen naam:

- `WEBARCHI_APP_API_HOST`, `WEBARCHI_APP_API_PORT` en `WEBARCHI_APP_API_LOG_LEVEL`;
- `HEALTHYDATA_API_BASE_URL` en `HEALTHYDATA_TIMEOUT_MS`;
- `WEBARCHI_REVISION`.

Generieke namen zoals `PORT` of `LOG_LEVEL` negeert hij bewust. Devrunners zetten die voor andere processen, en `pnpm --parallel` geeft ze door aan iedere app.

In de Claude Code-app start de preview via `.claude/launch.json`. Die roept pnpm aan via `corepack`, zodat ook zonder `corepack enable pnpm` niets ontbreekt.

## Visuele controle

Iedere wijziging die zichtbare UI raakt, wordt in de browser gecontroleerd en vastgelegd in de commit-samenvatting:

- desktop, licht en donker thema;
- een mobiele viewport zonder horizontale overflow;
- de loading-, error- en degraded-states die de wijziging raakt.

Geautomatiseerde GUI-tests met Playwright volgen vanaf de eerste schermslice.

## CI

`.github/workflows/ci.yml` draait bij pull requests, bij pushes naar `main` en `iteration*`, dagelijks om 05:00 UTC, en handmatig:

- **`checks`:** install, typecheck, lint, formattering, architectuurregels, unittests en build.
- **`integration-smoke`:**
  1. checkt HealthyData-`main` uit in `.cache/healthydata`;
  2. start de smoke-stack en draait de smoke-suite;
  3. bewaart `test-results/` (met containerlogs bij fouten) als artifact.

Deze job vereist de repository-secret `HEALTHYDATA_REPO_TOKEN` met leesrechten op `SynArch-NL/HealthyData`. Zonder dat secret faalt de job met een duidelijke melding.

Dankzij de dagelijkse run valt een brekende HealthyData-wijziging ook op zonder WebArchi-commit.

## Minimale checks per wijziging

| Wijziging | Checks |
| --- | --- |
| Alleen documentatie | `git diff --check` |
| Code zonder stackimpact | `pnpm check` |
| App-api, web, Docker of HealthyData-integratie | `pnpm check`, `pnpm stack:test:up`, `pnpm smoke:integration`, en `pnpm stack:preview:update` voor de preview |
| Zichtbare UI | daarnaast de visuele controle hierboven |
