# Commit-samenvatting: iteratie 0, repo-opzet

## Scope

De technische basis van WebArchi: repository en documentatie, monorepo met tooling, een minimale app-api en webapp die de keten web → app-api → HealthyData aantonen, twee Docker-stacks die HealthyData op de actuele `main` draaien, smoke-suite en CI. Er is nog geen ArchiMate-functionaliteit.

## Belangrijkste wijzigingen

### Repository en documentatie

- Git-repository met een lege startcommit op `main`; dit werk staat op branch `iteration00`.
- `README.md` met doel, architectuur, indeling, aan-de-slag, omgevingen, documentatie-overzicht en roadmap.
- `AGENTS.md`, `docs/ontwikkelafspraken.md` en `docs/technologiekeuze.md`: de eerder opgestelde afspraken. Aangevuld met het gebouwde: idempotente schematoepassing, lokale ontwikkelservers op de smoke-HealthyData, poorten op `127.0.0.1`, `--confirm` voor het verwijderen van previewdata, en de besluiten J en L.
- `docs/testing.md`: testlagen, commando's, stacks, HealthyData-volgmechanisme, smoke-suite, visuele controle en CI.
- `docs/adr/`: index en sjabloon, plus twee besluiten.
  - [ADR-0001](adr/0001-archi-bron-als-submodule.md): `archi-master/` is nu een shallow git-submodule op upstream-commit `fbfa447` van `archimatetool/archi`. De aangeleverde zip-kopie bleek bestand voor bestand identiek aan die commit (2.857 bestanden, vergeleken op blob-hash).
  - [ADR-0002](adr/0002-pnpm-workspaces.md): pnpm 12 via corepack.

### Tooling

- pnpm workspaces (`apps/*`, `packages/*`).
- TypeScript 6.0 strict, met onder meer `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` en `erasableSyntaxOnly`. TypeScript 7 wordt nog niet ondersteund door typescript-eslint.
- ESLint 10 met type-aware typescript-eslint en de react-hooks-regels.
- Prettier.
- Vitest 5 (projecten `@webarchi/app-api`, `@webarchi/web` en `scripts`).
- dependency-cruiser met de laagregels uit `AGENTS.md`: web ↛ app-api, geen databasedrivers in de app-api, geen Node-builtins in browsercode, geen imports uit `archi-master/`, geen devDependencies in productiecode, geen cycli.
- `.gitattributes` met LF voor alle tekst, `.editorconfig` en `.nvmrc` (Node 24).
- Versiebereiken zijn bewust ruim gekozen. pnpm's minimale publicatieleeftijd blijft actief: er zijn geen uitzonderingen toegevoegd voor zeer recente releases.

### `apps/app-api`

- Fastify 5 met TypeBox 1 als schemabron voor zowel validatie als OpenAPI 3.1 (`/api/docs/openapi.json`).
- `GET /api/health` geeft liveness en de status van HealthyData. Het antwoord is altijd 200; bij een storing meldt het `degraded` met de oorzaak, plus een `Server-Timing`-header.
- Een interne HealthyData-client (`probeHealth`) met timeout.
- Gevalideerde configuratie via environment-variabelen. Standaard wijst die naar de smoke-HealthyData (3011).
- Productie-image: multi-stage, `pnpm deploy --prod`, draait als gebruiker `node`.

### `apps/web`

- React 19 en Vite 8: een applicatieshell met systeemstatus (app-api en HealthyData). Het view-model staat los van React (`health.ts`).
- Licht en donker thema, responsive. ArchiMate-laagkleuren als accent.
- Productie-image: nginx met SPA-fallback en een `/api/`-proxy naar de app-api.

### Docker-stacks en HealthyData-volgmechanisme

- `infra/docker/docker-compose.preview.yml` (`webarchi-preview`: 5273/3200/3010/5442) en `docker-compose.test.yml` (`webarchi-smoke`: 5274/3201/3011/5443), elk met een eigen PostgreSQL 16 en HealthyData.
- `infra/docker/healthydata.Dockerfile` bouwt HealthyData uit `.cache/healthydata`. Het Node-basisimage komt uit de Dockerfile van HealthyData-`main`, en de commit staat als `org.opencontainers.image.revision`-label op het image.
- Een eenmalige service `healthydata-schema` past bij iedere start het idempotente `sql/OneDB Postgres.sql` van `main` toe. De generieke voorbeeldfixtures van HealthyData worden niet geladen.
- `scripts/lib/healthydata.mjs`, met de scripts `healthydata-sync.mjs` en `healthydata-check.mjs`: de clone volgt `origin/main`, en de draaiende revisie wordt vergeleken met `git ls-remote`.
- `scripts/stack.mjs` beheert beide stacks. `destroy` en `reset` van de preview vereisen `--confirm`. De preview krijgt een gegenereerde mutatietoken in `.cache/`.

### Tests en CI

- 33 unittests:
  - app-api: configuratie, HealthyData-client, health-route en OpenAPI;
  - web: fetch en view-model;
  - scripts: Dockerfile-parsing, `ls-remote`-parsing en revisievergelijking.
- `tests/integration/smoke-suite.mjs`: zeven uitsluitend lezende stappen, met een leesbudget van 10 s per aanvraag. Het resultaat staat in `test-results/smoke/stack-smoke.json`.
- `.github/workflows/ci.yml` met twee jobs en drie triggers (pull requests en pushes, dagelijks om 05:00 UTC tegen de nieuwste HealthyData-`main`, en handmatig):
  - `checks`: install, typecheck, lint, formattering, depcruise, test en build;
  - `integration-smoke`: smoke-stack en smoke-suite, met artifacts.

## Geraakte Archi-bronnen

Er is nog niets geporteerd. `archi-master/` is als submodule vastgezet op `fbfa4474c414477ce88257c956999fb9efdf9e69`.

## Validatie

HealthyData-commit bij alle stacktests: `e4bbfa1` (`origin/main`).

Lokaal uitgevoerd, allemaal geslaagd:

- `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm depcruise` (geen overtredingen) en `pnpm test` (5 bestanden, 33 tests).
- `pnpm stack:test:up`: alle images gebouwd, alle services healthy, schema-service exitcode 0, check `test: HealthyData runs origin/main (e4bbfa1)`.
- `pnpm smoke:integration`: 7/7 geslaagd. HealthyData meldt `shacl-engine 1.1.2`, profiel `SHACL Core 1.0`, maximaal 250.000 triples.
- Idempotentie: een tweede `stack:test:up` over het bestaande volume past het schema opnieuw toe (exitcode 0); de smoke-suite blijft 7/7.
- `pnpm stack:preview:update` (eerste start van de preview): alle services healthy. `pnpm healthydata:check` meldt `OK` voor preview en test.
- `pnpm stack:preview:destroy` zonder `--confirm` weigert, met exitcode 1.
- Visuele controle van de webapp op de smoke-stack:
  - desktop in donker en licht thema;
  - mobiel (375 px) zonder horizontale overflow (`scrollWidth` = `clientWidth` = 375);
  - laadstate ("Checking…");
  - degraded-state, met HealthyData gestopt: app-api oranje en HealthyData rood met de oorzaak `getaddrinfo ENOTFOUND healthydata-api`.

Niet uitgevoerd of nog niet mogelijk:

- **CI-job `integration-smoke`:** vereist de repository-secret `HEALTHYDATA_REPO_TOKEN` (leesrechten op `SynArch-NL/HealthyData`). Zonder dat secret faalt de job met een duidelijke melding.
- **Geautomatiseerde GUI-tests (Playwright):** volgen vanaf de eerste schermslice.
- **CI-checks uit ontwikkelafspraken §11:** de generatorcontrole en de HealthyData-contractcheck volgen zodra er generatoren (iteratie 1) en een gegenereerde HealthyData-client zijn.

## Beperkingen en vervolgwerk

- **Secret:** `HEALTHYDATA_REPO_TOKEN` instellen (fine-grained token, alleen `contents: read` op HealthyData).
- **Branchbeveiliging:** voor `main` instellen in GitHub (PR verplicht, CI groen).
- **Node 26 LTS:** overstappen zodra die beschikbaar is. Node 25+ levert corepack niet meer mee, dus dan pnpm in Dockerfiles en documentatie anders installeren (ADR-0002).
- **HealthyData-client:** genereren uit de HealthyData-OpenAPI (`openapi-typescript`/`openapi-fetch`) zodra de app-api echte triple-calls doet, inclusief de contractcheck in CI.
- **Nog niet toegevoegde tools uit de technologiekeuze:** knip en Renovate. Zij volgen bij de eerste gedeelde packages.
- **Licentie en notices:** de licentie van WebArchi zelf is nog niet vastgesteld. `THIRD_PARTY_NOTICES.md` volgt bij het eerste geporteerde onderdeel.
- **Volgende iteratie:** iteratie 1, de semantische basis (generator Archi → Turtle, SHACL-shapes, installatieprofielen).
