# WebArchi

**ArchiMate-modelleren in de browser.** WebArchi is een webversie van [Archi](https://www.archimatetool.com), de open-source modelleertool voor ArchiMate. De modellen staan niet langer in losse bestanden op een werkplek, maar in een centrale semantische opslag: [HealthyData](https://github.com/SynArch-NL/HealthyData), een generieke triple-store met SHACL-validatie.

> **Status: iteratie 0, de technische basis.** De repository, tooling, Docker-omgevingen, CI en afspraken staan. Het ArchiMate-metamodel, de modelboom en de diagrameditor volgen in de volgende iteraties (zie [Roadmap](#roadmap)).

## Doel

Archi is een volwassen desktopapplicatie, gebouwd op Eclipse RCP. WebArchi brengt dezelfde modelleerervaring naar de browser en voegt daar centrale opslag aan toe.

- **Dezelfde modellen.** Een `.archimate`-bestand importeren en weer exporteren levert hetzelfde model op. Bestandscompatibiliteit met Archi is een harde acceptatie-eis.
- **Dezelfde taal.** ArchiMate 3.2-concepten, relatieregels en viewpoints worden direct afgeleid uit de Archi-broncode, niet handmatig overgetypt.
- **Centrale, semantische opslag.** Elementen, relaties en views worden RDF-triples in OneDB. Ze zijn bevraagbaar, gevalideerd met SHACL en voorzien van provenance (wie wijzigde wat, wanneer).
- **Gelijktijdig werken.** Iedere bewerking is één atomische transactie met optimistische concurrency, zodat conflicten zichtbaar worden in plaats van stil overschreven.

## Architectuur

```mermaid
flowchart LR
  subgraph browser["Browser"]
    web["<b>web</b><br/>React-editor:<br/>modelboom, eigenschappen, diagram"]
  end
  subgraph webarchi["WebArchi"]
    api["<b>app-api</b><br/>ArchiMate-semantiek, procesacties,<br/>relatieregels, import/export"]
  end
  subgraph hd["HealthyData (afhankelijkheid, volgt main)"]
    hdapi["<b>HealthyData API</b><br/>triples, SHACL Core,<br/>transacties"]
    db[("PostgreSQL<br/>OneDB-schema")]
  end
  archi["archi-master/<br/>Archi-broncode<br/>(read-only referentie)"]

  web -- "HTTP /api" --> api
  api -- "HTTP, OpenAPI" --> hdapi
  hdapi --> db
  archi -. "gegenereerde metamodel-,<br/>regel- en viewpoint-assets" .-> api
```

| Laag | Verantwoordelijk voor | Nooit |
| --- | --- | --- |
| **HealthyData** | generieke triple-opslag, SHACL Core-validatie, transacties | ArchiMate-specifieke tabellen of endpoints |
| **app-api** | ArchiMate-semantiek, modelbewerkingen als procesacties, import/export, readmodels | databaseverbindingen of SQL; een publieke proxy van HealthyData |
| **web** | modelboom, eigenschappen, diagrameditor, notatie | eigen waarheid over regels of validatie; rechtstreeks triples schrijven |

Deze grenzen worden automatisch bewaakt met dependency-cruiser (`pnpm depcruise`). De volledige onderbouwing staat in [docs/ontwikkelafspraken.md](docs/ontwikkelafspraken.md).

## Repository-indeling

```text
apps/
  app-api/        Fastify + TypeBox, OpenAPI op /api/docs/openapi.json
  web/            React + Vite; productie via nginx met /api-proxy
packages/         gedeelde, isomorfe packages (vanaf iteratie 1)
infra/docker/     preview- en smoke-stack, HealthyData-image
scripts/          stackbeheer, HealthyData-sync en -check
tests/            integratie- en smoke-tests
docs/             afspraken, technologiekeuze, testaanpak, ADR's, commit-samenvattingen
archi-master/     Archi-broncode als git-submodule (read-only referentie)
```

## Aan de slag

### Benodigdheden

- Node.js 24 of hoger (zie `.nvmrc`), met pnpm via corepack: eenmalig `corepack enable pnpm`
- Docker Desktop (of een compatibele runtime) met Docker Compose
- Git met SSH-toegang tot `SynArch-NL/HealthyData` (de stacks halen daar de actuele `main` op)

### Installeren en controleren

```bash
git clone --recurse-submodules git@github.com:SynArch-NL/WebArchi.git
```

```bash
pnpm install
```

```bash
pnpm check
```

`pnpm check` draait typecheck, lint, formattering, de architectuurregels en de unittests.

### Omgevingen

| Stack | Doel | Web | App-api | HealthyData | Starten |
| --- | --- | --- | --- | --- | --- |
| `webarchi-preview` | handmatige beoordeling en demo's; data blijft behouden | [5273](http://localhost:5273) | [3200](http://localhost:3200/api/health) | [3010](http://localhost:3010/docs) | `pnpm stack:preview:update` |
| `webarchi-smoke` | smoke-tests; data mag weg | [5274](http://localhost:5274) | [3201](http://localhost:3201/api/health) | [3011](http://localhost:3011/docs) | `pnpm stack:test:up` |

Iedere stack heeft een eigen HealthyData en PostgreSQL. Voor iedere start zet het stack-script HealthyData op de **actuele `main`** van de online repository, past het (idempotente) OneDB-schema toe en controleert daarna dat de draaiende versie gelijk is aan `origin/main`.

```bash
pnpm stack:test:up
```

```bash
pnpm smoke:integration
```

```bash
pnpm stack:test:down
```

Previewdata verwijderen kan alleen expliciet, met `pnpm stack:preview:destroy -- --confirm`. Alle commando's en testlagen staan in [docs/testing.md](docs/testing.md).

### Lokaal ontwikkelen

`pnpm dev` start de app-api op poort 3202 en de Vite-devserver op [5272](http://localhost:5272). Standaard gebruiken ze de HealthyData van de smoke-stack, nooit die van de preview.

## Documentatie

| Document | Inhoud |
| --- | --- |
| [AGENTS.md](AGENTS.md) | bindende werkinstructies: architectuurgrenzen, omgevingen, git en regressie |
| [docs/ontwikkelafspraken.md](docs/ontwikkelafspraken.md) | architectuur, ontwikkelvolgorde, HealthyData-gebruik, testen, omgevingen, open beslissingen |
| [docs/technologiekeuze.md](docs/technologiekeuze.md) | onafhankelijke onderbouwing van taal en tools, inclusief de keuze van de diagram-engine |
| [docs/testing.md](docs/testing.md) | testlagen, commando's, stacks en CI |
| [docs/adr/](docs/adr/) | architectuurbeslissingen |
| `docs/commit-summary-*.md` | samenvatting per werkset: scope, wijzigingen, validatie, vervolgwerk |

## Roadmap

| Iteratie | Inhoud |
| --- | --- |
| **0** (deze) | repository, tooling, Docker-stacks, HealthyData-sync en -check, CI, documentatie |
| 1 | semantische basis: generator Archi → Turtle, SHACL-shapes, installatieprofielen `empty` en `demo` |
| 2 | `.archimate`-import en -export via de app-api, readmodels, round-trip-tests, opslagmeting |
| 3 | modelbewerkingen met relatieregels, verwijderimpact, conflictafhandeling en provenance |
| 4 | read-only GUI: modelboom, eigenschappen, view-rendering in ArchiMate-notatie |
| 5 | diagrambewerking: verplaatsen, verbinden, palette, viewpoints, undo/redo |

## Archi, licenties en merknamen

De map `archi-master/` is een git-submodule op een vaste upstream-commit van [archimatetool/archi](https://github.com/archimatetool/archi) ([ADR-0001](docs/adr/0001-archi-bron-als-submodule.md)). Archi valt onder de MIT-licentie (© Phillip Beauvoir, Jean-Baptiste Sarrodie, The Open Group). Geporteerde code en assets behouden die vermelding.

Archi® is een geregistreerd merk van Phillip Beauvoir. ArchiMate® en TOGAF® zijn geregistreerde merken van The Open Group. WebArchi is een werknaam en geen product van of goedgekeurd door deze partijen.

De licentie van WebArchi zelf is nog niet vastgesteld; de repository is privé.
