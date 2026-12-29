# WebArchi

**ArchiMate modelling in the browser.** WebArchi is a web version of [Archi](https://www.archimatetool.com), the open-source modelling tool for ArchiMate. Models no longer live in separate files on a workstation, but in central semantic storage: [Trilibre](https://github.com/SynArch-NL/Trilibre), a generic triple store with SHACL validation. Trilibre was called HealthyData until December 2026; the code, the settings, and the paths keep that name.

> **Status: in development, with the viewer (M1) and the editor (M2) finished.** In the browser, Archi models can be imported, viewed, edited, validated, and exported again, in the classic interface or in the touch shell, by users who sign in. What is under way and what is still to come is in the [milestones](https://github.com/SynArch-NL/WebArchi/milestones), one per iteration or plan (see [Roadmap](#roadmap)), and what has to be done and where it stands is in the [GitHub issues](https://github.com/SynArch-NL/WebArchi/issues).

## Purpose

Archi is a mature desktop application built on Eclipse RCP. WebArchi brings the same modelling experience to the browser and adds central storage.

- **The same models.** Importing an `.archimate` file and exporting it again produces the same model. File compatibility with Archi is a hard acceptance requirement.
- **The same language.** ArchiMate 3.2 concepts, relationship rules, and viewpoints are derived directly from the Archi source code, not retyped by hand.
- **Central, semantic storage.** Elements, relationships, and views become RDF triples in OneDB. They are queryable, validated with SHACL, and carry provenance (who changed what, and when).
- **Concurrent work.** Every edit is a single atomic transaction with optimistic concurrency, so conflicts become visible instead of being silently overwritten.

## Architecture

```mermaid
flowchart LR
  subgraph browser["Browser"]
    web["<b>web</b><br/>React editor:<br/>model tree, properties, diagram"]
  end
  subgraph webarchi["WebArchi"]
    api["<b>app-api</b><br/>ArchiMate semantics, process actions,<br/>relationship rules, import/export"]
  end
  subgraph hd["Trilibre (dependency, follows main)"]
    hdapi["<b>Trilibre API</b><br/>triples, SHACL Core,<br/>transactions"]
    db[("PostgreSQL<br/>OneDB schema")]
  end
  archi["archi-master/<br/>Archi source code<br/>(read-only reference)"]

  web -- "HTTP /api" --> api
  api -- "HTTP, OpenAPI" --> hdapi
  hdapi --> db
  archi -. "generated metamodel,<br/>rule, and viewpoint assets" .-> api
```

| Layer | Responsible for | Never |
| --- | --- | --- |
| **Trilibre** | generic triple storage, SHACL Core validation, transactions | ArchiMate-specific tables or endpoints |
| **app-api** | ArchiMate semantics, model edits as process actions, import/export, read models | database connections or SQL; a public proxy of Trilibre |
| **web** | model tree, properties, diagram editor, notation | its own truth about rules or validation; writing triples directly |

dependency-cruiser checks the boundaries between the code's parts (`pnpm depcruise`, `.dependency-cruiser.cjs`): the web imports nothing of the app-api, only server-side code imports the Trilibre client, and the app-api imports no database driver. The rest of the table, such as Trilibre staying generic and the web keeping no truth of its own, is kept by review. The full rationale, with the check behind each rule that has one, is in [docs/development-agreements.md](docs/development-agreements.md).

## Repository layout

```text
apps/
  app-api/        Fastify + TypeBox, OpenAPI at /api/docs/openapi.json
  web/            React + Vite, the classic shell and the touch shell (ADR-0020); production via nginx with an /api proxy
packages/
  core/           isomorphic ArchiMate metamodel and rules, partly generated from Archi
  archimate-io/   isomorphic .archimate parse and serialize
  exchange/       isomorphic Open Group Exchange Format, CSV, and templates
  model-rdf/      isomorphic models to the triples that OneDB stores and back
  notation/       isomorphic ArchiMate figures as SVG geometry
  diagram/        browser SVG diagram engine, framework-independent
  editing/        client side of editing through the app-api, framework-independent, for any shell
  texts/          the English texts, Archi's included, as a catalogue for any shell
  app-api-client/ typed client of the app-api, generated from its OpenAPI contract
  healthydata-client/  typed Trilibre client, for server-side code only
  semantic-install/  RDF vocabularies, rules, viewpoints, and shapes for OneDB
  oidc-mock/      mock OpenID Connect provider for the smoke stack and the tests, never for an installation
infra/docker/     the preview, smoke, production, and demo stacks, and the images they build
scripts/          generators, stack management, Trilibre sync and check, the check of the documents against the tree
tests/
  integration/    the smoke suite, and the measurements of storage and the app-api's routes, against a running stack
  gui/            GUI tests, and the measurements in the browser (measure/), with Playwright, against the web of the smoke stack
docs/             agreements, plan, analysis, testing, ADRs, commit summaries
archi-master/     Archi source code as a git submodule (read-only reference)
```

## Getting started

### Requirements

- Node.js 24.15 or later (see `engines` in `package.json` and `.nvmrc`), with pnpm through corepack: run `corepack enable pnpm` once
- Docker Desktop (or a compatible runtime) with Docker Compose
- Git with SSH access to `SynArch-NL/Trilibre` (the stacks fetch its current `main`)

### Install and check

```bash
git clone --recurse-submodules git@github.com:SynArch-NL/WebArchi.git
```

```bash
pnpm install
```

```bash
pnpm check
```

`pnpm check` runs the generator checks, typecheck, lint, formatting, the check of the documents against the tree (the paths they name in backticks and the layout lists), the architecture rules, the unit tests, and the performance budgets.

### Environments

| Stack | Purpose | Web | App-api | Trilibre | Start |
| --- | --- | --- | --- | --- | --- |
| `webarchi-preview` | manual review and demos; data is kept | [5273](https://localhost:5273) | [3200](http://localhost:3200/api/health) | [3010](https://localhost:3010/docs) | `pnpm stack:session pnpm stack:preview:update` |
| `webarchi-smoke` | smoke tests; data may be discarded | [5274](https://localhost:5274) | [3201](http://localhost:3201/api/health) | [3011](https://localhost:3011/docs) | in one session with its run, below |
| `webarchi-production` | the public installation, on a host of its own; data is kept | 5275, `127.0.0.1` only | not published | not published | `pnpm stack:prod:update` |
| `webarchi-demo` | a public demo beside production; data may be lost | 5276, `127.0.0.1` only | not published | not published | `pnpm stack:demo:update` |

`webarchi-production` and `webarchi-demo` are no development stacks: they run from `main` on a host of their own, behind the reverse proxy there, and a development machine runs them only for a test run of the stack itself (`docs/testing.md`, "Production stack" and "Demo stack").

The web is served over HTTPS in every stack ([ADR-0016](docs/adr/0016-end-user-authentication-and-https.md)). The preview web is reachable on the local network as `https://<preview-name>:5273`, its DNS name being the installation's own (`WEB_NAME` of `.cache/preview-settings`, outside Git), with a publicly trusted certificate that its ACME sidecar obtains from Let's Encrypt (the DNS-01 challenge delegated to deSEC; the credentials in `.cache/preview-dns-credentials`, see `docs/testing.md`); on `localhost` a browser warns, as the certificate is for the DNS name. The smoke web's certificate comes from the stack's own CA (`.cache/pki/smoke/root_ca.crt`). Every other port listens on `127.0.0.1` only.

Trilibre listens on HTTPS with a certificate of the stack's own CA: a browser trusts it once `.cache/pki/<preview|smoke>/root_ca.crt` is imported, and every call but `/health` and the OpenAPI documents needs a client certificate of that CA ([ADR-0015](docs/adr/0015-access-to-healthydata.md)); the test scripts' copy is `.cache/pki/<preview|smoke>/webarchi-smoke.crt`, which `pnpm stack:<test|preview>:certificate` takes current.

Each stack has its own Trilibre and PostgreSQL. Before every start, the stack script moves Trilibre to the **current `main`** of the online repository, applies the (idempotent) OneDB schema, and then verifies that the running version equals `origin/main`.

A run takes this repository's stack lock from start to teardown, also when it is interrupted. Set `STACK_LOCK_DIR` to the folder with the lock, or to `none` where nothing else uses the ports (`docs/testing.md`, "CI").

```bash
pnpm stack:session bash -c 'trap "pnpm stack:test:down" EXIT; pnpm stack:test:up && pnpm smoke:integration'
```

Preview data can only be deleted explicitly, with `pnpm stack:session pnpm stack:preview:destroy -- --confirm`. All commands and test layers are described in [docs/testing.md](docs/testing.md).

### Local development

`pnpm dev` starts the app-api on port 3202 and the Vite dev server on [5272](http://localhost:5272). By default they use the Trilibre of the smoke stack, never the one of the preview.

## Documentation

| Document | Contents |
| --- | --- |
| [AGENTS.md](AGENTS.md) | binding working instructions: language, way of working, architecture boundaries, environments, git, and regression |
| [CONTRIBUTING.md](CONTRIBUTING.md) | what a contribution from outside the project needs, with the contributor licence agreement |
| [GitHub issues](https://github.com/SynArch-NL/WebArchi/issues) | what has to be done and where it stands, with a milestone per iteration or plan; open decisions carry the label `waiting-for-user` |
| [docs/development-agreements.md](docs/development-agreements.md) | architecture, development order, Trilibre usage, testing, environments |
| [docs/technology-choices.md](docs/technology-choices.md) | independent rationale for language and tools, including the choice of diagram engine |
| [docs/development-plan.md](docs/development-plan.md) | milestones, iterations with acceptance criteria, test strategy, and risks |
| [docs/archi-analysis.md](docs/archi-analysis.md) | analysis of the Archi codebase: architecture, domain model, core algorithms, formats, and the adoption strategy per part |
| [docs/research/](docs/research/) | research behind decisions, such as the comparison of existing ArchiMate ontologies |
| [docs/testing.md](docs/testing.md) | test layers, commands, stacks, and CI |
| [docs/adr/README.md](docs/adr/README.md) | index of every decision taken, with the ADRs beside it |
| [docs/commit-summaries/](docs/commit-summaries/) | summary per workset: scope, changes, validation, follow-up |

## Roadmap

The full plan, with iterations, acceptance criteria, and decision points, is in [docs/development-plan.md](docs/development-plan.md). Where each iteration and plan stands is in its [milestone](https://github.com/SynArch-NL/WebArchi/milestones) on GitHub; the iterations that were done before the milestones existed (0 to 17, 20, and 20c) have none.

| Milestone | Iterations | Result | Done before the milestones | Milestones |
| --- | --- | --- | --- | --- |
| Foundation | 0–1 | repository, tooling, Docker stacks, CI, agreements, analysis of Archi, and the development plan | 0 and 1 | – |
| **M1: Viewer** | 2–8 | import Archi models, browse them, and view them faithfully in the browser; export to `.archimate`, SVG, and PNG | 2 to 8 | – |
| **M2: Editor MVP** | 9–14 | edit models and views: relationships according to the rules, formatting, label expressions, copy/paste, undo/redo, conflict detection | 9 to 14 | – |
| **M3: Archi parity** | 15–19 | specializations, validator, Open Group Exchange Format, CSV, model import, templates, visualiser | 15 to 17 | [18](https://github.com/SynArch-NL/WebArchi/milestone/2), [19](https://github.com/SynArch-NL/WebArchi/milestone/3) |
| **M4: Collaboration** | 20–22 | users and permissions, single sign-on, concurrent work with history, production-ready | 20 and 20c | [20b](https://github.com/SynArch-NL/WebArchi/milestone/4), [21](https://github.com/SynArch-NL/WebArchi/milestone/5), [22](https://github.com/SynArch-NL/WebArchi/milestone/6) |
| Touch shell | 23 | a second shell for touch, beside the classic one | – | [23](https://github.com/SynArch-NL/WebArchi/milestone/8) |

What each milestone holds is below. Section 3 of the plan gives the dependencies between the iterations; beyond those, what is picked up next is decided when the work starts.

- **Iteration 18:** the visualiser, the navigator, and read-only share links.
- **Iteration 19:** Sketch and Canvas, if they are built ([#86](https://github.com/SynArch-NL/WebArchi/issues/86)).
- **Iteration 20b:** single sign-on through OpenID Connect, beside the sign-in by e-mail address ([end-user-authentication-plan.md](docs/end-user-authentication-plan.md), section 10).
- **Iteration 21:** concurrent work and history, beginning with an event stream per open model ([ADR-0019](docs/adr/0019-model-event-streams.md)).
- **Iteration 22:** production-ready: performance with large models, accessibility, multiple languages, and hosting.
- **Iteration 23:** the [touch shell](docs/touch-shell-plan.md), beside the classic interface with a live switch: the view on the whole screen, one picker for existing and new objects, and every function of the classic interface, on a phone, a tablet, and a PC ([ADR-0020](docs/adr/0020-touch-shell.md)). It is named Modern UI in the interface, and a browser starts in it unless it remembers the classic interface.
- **[Performance plan](https://github.com/SynArch-NL/WebArchi/milestone/1)** ([the plan](docs/performance-plan.md)): edits that stay smooth on large views and read only what they can have changed.
- **[Authentication and authorisation extensions](https://github.com/SynArch-NL/WebArchi/milestone/9):** permissions per view and per action, service accounts, and the rollout of single sign-on to the preview.
- **[Dependency updates](https://github.com/SynArch-NL/WebArchi/milestone/7)** and **[Quality review 2026-12](https://github.com/SynArch-NL/WebArchi/milestone/10)**: the updates of the tools and libraries, and the findings of the review of the whole repository.

## Archi, licences, and trademarks

The `archi-master/` folder is a git submodule pinned to an upstream commit of [archimatetool/archi](https://github.com/archimatetool/archi) ([ADR-0001](docs/adr/0001-archi-source-as-submodule.md)). Archi is licensed under the MIT licence (© Phillip Beauvoir, Jean-Baptiste Sarrodie, The Open Group). Ported code and generated assets keep that notice through [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md), which also lists the derived parts.

Archi® is a registered trademark of Phillip Beauvoir. ArchiMate® and TOGAF® are registered trademarks of The Open Group. WebArchi is a working name and not a product of, or endorsed by, these parties.

WebArchi itself is licensed under the GNU Affero General Public License, version 3 only (`AGPL-3.0-only`; [LICENSE](LICENSE), [ADR-0023](docs/adr/0023-licence.md)): anyone may use, host, and change it, and whoever offers a modified version over a network offers its users the source of that version. The works in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) keep their own licences. A contribution from someone else needs a signed contributor licence agreement ([CONTRIBUTING.md](CONTRIBUTING.md), [ADR-0024](docs/adr/0024-contributor-licence-agreement.md)). The repository is public.
