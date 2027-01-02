# WebArchi technology choices: independent assessment

Status: recommendation of 2026-10-05, updated 2026-10-06.

This assessment starts solely from what WebArchi requires technically. Which technology Trilibre uses internally does not count: WebArchi talks to Trilibre only over HTTP and OpenAPI. A summary of the chosen stack is in §8. The agreements that build on this are in [development-agreements.md](development-agreements.md) §5.

Fixed constraints: Trilibre as storage (HTTP/JSON with OpenAPI), development on Windows, CI and containers on Linux.

## 1. What the project requires technically

| Requirement | Source / size | Consequence for the choice |
| --- | --- | --- |
| A full diagram editor in the browser | Archi has 104 figure classes, nested elements, relationships to relationships, junctions, bendpoints, a Manhattan router, its own anchors (`OrthogonalAnchor`), a `TextRenderer` with label expressions, zoom, direct edit, and SVG/PNG export. | The diagram engine is the most important tool choice (§3). |
| An IDE-like workbench | Model tree, properties, palette, outline, dockable panels, heavy keyboard use. | The UI ecosystem and accessibility weigh heavily. |
| The same rules in two places | Relationship rules, viewpoints, and the metamodel are needed in the client for immediate feedback (which relationship is allowed here?) and in the app-api for enforcement. | One implementation that runs in both browser and server prevents the two from drifting apart. |
| File formats | `.archimate` (XML, also as a zip with images), Open Group exchange format (with XSD), CSV. | Streaming XML parsing, deterministic serialisation, XSD validation. |
| RDF and SHACL | Turtle assets, mapping to triples, SHACL Core validation in Trilibre. | A mature RDF library; preferably the same SHACL engine as Trilibre. |
| A backend that mostly waits on I/O | The app-api orchestrates HTTP calls to Trilibre and computes very little. | An async I/O runtime is more than sufficient; raw computing power is not a criterion. |
| Port of ±1,500 Java files | Eclipse RCP, SWT, GEF, and draw2d do not exist in the browser. | Port concepts, not line-by-line translations. |
| Future | Scripting (jArchi uses JavaScript), reporting, collaboration. | A JavaScript runtime is an advantage here. |

## 2. Programming language

### Frontend

**TypeScript.** There is no serious alternative. WebAssembly languages (Kotlin/Wasm, Rust with Yew/Leptos, C# with Blazor) have a weak ecosystem for DOM and SVG editors and add interop costs, with no benefit for this type of application.

### Backend

| Option | Code sharing with the client | Reuse of Archi code | RDF/XML ecosystem | Verdict |
| --- | --- | --- | --- | --- |
| **TypeScript / Node.js** | complete: metamodel, rules, commands, notation, I/O | none (port concepts) | good (N3.js, `shacl-engine`, saxes, libxml2-wasm) | **recommended** |
| Java / Kotlin with Archi's EMF code | none; rules twice (Java + TS) | high for model and I/O | excellent (Jena, JAXB) | rejected: two implementations of the rules, a heavy EMF/OSGi/Tycho build, and an EMF↔RDF mapping on top |
| C# / .NET | none | none | reasonable (dotNetRDF) | no advantage over TS |
| Go | none | none | weak for RDF/SHACL | rejected |
| Python | none | none | good (rdflib, pySHACL) | no code sharing and weaker typing |
| Rust | limited (through WASM) | none | limited | development cost too high for an I/O-bound layer |

Conclusion: **TypeScript across the whole stack, with an isomorphic core.** The packages `core` (metamodel, relationship rules, viewpoints, command definitions), `notation` (notation geometry), and `archimate-io` (`.archimate` and exchange format I/O) run both in the browser and in the app-api.

This is consistent with the agreement that the web app holds no truth of its own. The rules themselves come as data from OneDB, through the app-api. The client uses the same code only for immediate feedback, and the app-api remains the one that enforces the rules.

Rejected routes for running Archi as unchanged as possible:

- **Eclipse RAP:** runs SWT UIs server-side in the browser, but does not adequately support GEF/draw2d. The UI then stays on the server and does not fit Trilibre.
- **CheerpJ, TeaVM, or J2CL** (Java to the browser): SWT and GEF are not supported, the bundles become heavy, and CheerpJ comes with commercial licence terms.
- **Sirius Web** (EMF with Spring and React, on React Flow since 2024) and **Eclipse GLSP** (a TS client with Sprotty and a Java or Node server): these are frameworks for web modelling tools. They do impose their own architecture: their own persistence (Sirius Web) or stateful server sessions with their own command stack and protocol (GLSP). That conflicts with a stateless app-api on top of Trilibre. Their concepts are useful as inspiration.

Useful, however, is **Archi itself as a test oracle.** Archi's headless command line (`com.archimatetool.commandline`) can produce reference exports (exchange format, CSV) to test WebArchi's compatibility against. That requires Java and an Archi installation, so probably only locally or in a periodic CI job.

### Language and runtime settings

- TypeScript 6.0 with `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, and `verbatimModuleSyntax`; ESM everywhere. TypeScript 7 waits until typescript-eslint, dependency-cruiser, and `@hey-api/openapi-ts`, which read the compiler's API, support it, which is expected with TypeScript 7.1 (#140 and #163, the decision table of the [ADR index](adr/README.md)).
- Runtime validation at every system boundary: Trilibre responses, imports, and request bodies.
- **Node.js 26**: LTS since October 2026. The repository runs on Node 24 LTS until it moves to 26 ([#91](https://github.com/SynArch-NL/WebArchi/issues/91)). From Node 27 onwards, Node.js releases one major per year (in April, with LTS in October). Deno and Bun offer no advantage that outweighs Node's broader compatibility with Docker images, Playwright, and tooling.

## 3. Diagram engine

| Criterion | Own SVG engine (GEF concepts adopted) | JointJS core | maxGraph | React Flow (xyflow) | GLSP / Sprotty | yFiles / GoJS |
| --- | --- | --- | --- | --- | --- | --- |
| Nesting with relative coordinates like Archi | yes, by design | yes (embedding) | yes (groups) | limited (sub-flows) | yes | yes |
| Relationship to relationship, junctions | yes, by design | yes (link-to-link since 3.0) | yes (connectable edges) | no, only through workarounds | yes | yes |
| Bendpoints and orthogonal routing | own implementation of draw2d's routing and anchor behaviour (no code: EPL-2.0) | yes (vertices, manhattan router) | yes (edge styles) | custom work | yes | yes |
| Who owns the model | the WebArchi model | the library (its own graph model) | the library (its own graph model) | the library | the server (GLSP) | the library |
| Licence | own code (MIT attribution for Archi) | MPL-2.0 (many editor tools are in the commercial JointJS+) | Apache-2.0, still 0.x | MIT | EPL-2.0 | commercial |
| Effort | high | medium | medium | medium, with a poor fit | high (architecture) | low to medium, but paid |

The key insight: the Archi model, with relative bounds and bendpoints relative to source and target, must be leading. A library with its own graph model forces two-way synchronisation between two models, and in this kind of editor that is the largest source of bugs. An own engine can also port the geometry of Archi's 104 figures (MIT) as pure functions (bounds + style → SVG). Routing and anchors from Eclipse draw2d (EPL-2.0) are reimplemented from their behaviour, not copied ([archi-analysis.md](archi-analysis.md) §4.13). This gives the highest visual fidelity to Archi.

**Recommendation:** a time-boxed spike of one to two weeks: an own SVG engine against JointJS core. The spike renders three Archisurance views and implements two interactions: moving a nested element together with its connections, and drawing a relationship to a relationship. My expectation is that the own engine wins on fidelity and simplicity. JointJS core is the best fallback if the effort turns out higher than expected.

React Flow is ruled out for this notation (no connections between relationships). GLSP is ruled out for architectural reasons. yFiles and GoJS are only worth considering if there is a budget.

Small helper libraries for an own engine:

- `d3-zoom` (ISC) for pan and zoom, with `d3-selection` (ISC), which it works on: the engine binds the zoom to the drawing through it and uses it for nothing else. The two are all that the engine takes from outside this repository ([ADR-0012](adr/0012-diagram-engine.md));
- `rbush` (MIT) as a spatial index for hit testing and marquee selection;
- `elkjs` (`EPL-2.0 OR GPL-3.0-or-later`, as the package declares it; used unmodified as a library; no code of it is copied) for automatic layout: since iteration 14 (version 0.12, added with the user's approval on 2026-10-16), the app-api lays out a generated view with ELK's layered algorithm, since issue #294 in a process of its own, one layout at a time, within a budget of time and of memory (ADR-0014).

## 4. Frontend

| Part | Choice | Why |
| --- | --- | --- |
| UI framework | React | The largest ecosystem for IDE-like components. The diagram engine stays framework-independent (plain TS), so the canvas does not depend on React reconciliation. Svelte 5 and SolidJS are defensible (fine-grained reactivity), but their ecosystem for docking, trees, and accessibility is smaller. |
| Build | Vite | Fast, standard, works well on Windows. |
| Docking layout | `dockview` (MIT) | Panels as in Archi (tree, properties, outline, palette). |
| Model tree | `headless-tree` or `react-arborist` | Virtualised, for models with thousands of nodes. |
| Long lists | `@tanstack/react-virtual` (MIT; since iteration 7) | Draws only the rows in sight of the model tree, whose behaviour is `headless-tree`'s, and since the touch shell those of its search results, its pickers, and its folder view. No alternative was recorded. |
| Accessible primitives | React Aria Components (Apache-2.0) | Focus and keyboard management for menus, context menus, and dialogs. In use in the touch shell since its T2 ([ADR-0020](adr/0020-touch-shell.md)): presses that treat touch, mouse, pen, and keyboard alike, menus, popovers, dialogs, and search fields; the classic shell keeps its own. |
| Server state | TanStack Query | Caching and invalidation of read models. |
| Editor state and undo | An own command stack (adopting the GEF `Command` pattern) on an immutable model; Immer `produceWithPatches` provides inverse patches. | Undo/redo without a database rollback. The app-api operations remain authoritative. |
| i18n | Lingui or i18next | Archi's `messages.properties` can be converted. |
| Markdown in documentation | `markdown-it` with DOMPurify | Archi supports Markdown in documentation fields. The rendered text holds a closed list of tags and attributes and loads no image ([ADR-0022](adr/0022-rendered-documentation.md)). `markdown-it-ins` (MIT) adds the inserted text of Archi's Markdown (`++text++`), which `markdown-it` leaves out; no alternative was recorded. |
| Styling | CSS Modules with CSS custom properties | Themes and a dark theme, like the Archi themes, without a heavy CSS framework. |

A generic form layer such as JSON Forms adds little here. Properties panels follow directly from the metamodel metadata per concept type.

## 5. Backend (app-api)

| Part | Choice | Why |
| --- | --- | --- |
| HTTP framework | Fastify | Schema-first: one schema provides validation, serialisation, and OpenAPI (`@fastify/swagger`). Hono is a lighter alternative. NestJS adds DI and decorator layers that an orchestration layer does not need. |
| Schemas | TypeBox (or Zod 4, but choose one) | TypeBox is JSON Schema directly, so nothing is lost when generating OpenAPI. |
| Trilibre client | `packages/healthydata-client` (since iteration 5): a client generated with `@hey-api/openapi-ts` (since issue #157; before it `openapi-typescript` and `openapi-fetch`, which their maintainer stopped maintaining on 2026-09-19) from a committed snapshot of Trilibre's `/docs/openapi.json`, without its Dutch prose, its operation tags, its title, and its version number: the types, one function per operation that takes the caller's client (`scripts/lib/openapi-client.mjs`), and the fetch client, which is generated too, so that no package of it is needed at run time. The app-api and the semantic installation build on it. | Typed calls; the smoke suite shows when the Trilibre contract changes; a maintained generator. |
| Web client for the app-api | The same generation from the app-api OpenAPI | Contract changes become compile errors. |
| XML | `saxes` (streaming) for import; an own deterministic serialiser for export; `libxml2-wasm` (MIT, libxml2) for XSD validation, with the schema compiled once (since iteration 17; `xmllint-wasm` compiled it again for every file and took about 0.27 s per export); `fflate` for zipped `.archimate` archives: it writes them and inflates their entries, which an own reader of the archive's directory finds, within bounds on the entries and on what each inflates to (issue #358) | Large models, stable round-trip diffs, XSD validation without a native dependency. |
| RDF | N3.js for Turtle; `shacl-engine` in the same version as Trilibre on `main` (currently 1.1.3) | Validate assets and mapped models already in unit tests, without Docker, with the same engine as production. No check compares the version with Trilibre `main`: a dependency update follows Trilibre's `package-lock.json`, its transitive versions included, with an override in `pnpm-workspace.yaml` where `shacl-engine`'s range would take a newer one (rdf-validation, ADR-0007), and with Trilibre's own override of `htmlparser2`, whose version 10 takes a `domutils` with known advisories (#661). |
| CSV | an own reader and writer in `packages/exchange` (since iteration 17), where `csv-parse` and `csv-stringify` were planned | Archi's import depends on how Apache Commons CSV reads (the delimiter found through one particular error, `#` comments, white space after a quoted field), and its export quotes every field with its own Excel rules; both are a few dozen lines to port exactly. |
| Regular expressions | `re2js` (MIT, pure JavaScript; since iteration 7) for the search of the model tree, in RE2's syntax | RE2 matches in linear time, so a pattern from a request cannot hold the app-api up, as one in JavaScript's own engine can; it has no backreferences or lookaround, which the search refuses ([ADR-0011](adr/0011-read-models-over-healthydata.md), "Search"). |
| Single sign-on | `openid-client` (MIT, on `oauth4webapi`), in the app-api since iteration 20b | It implements the authorization code flow with PKCE and the checks of the tokens; the app-api fetches the provider's discovery document itself. Chosen over `oauth4webapi` alone and over an implementation of our own (decision 10.9 of [end-user-authentication-plan.md, §10.4](end-user-authentication-plan.md)). |
| Logging and tracing | pino (built into Fastify), a `Server-Timing` header, and later OpenTelemetry | Read model performance visible from day one. |

## 6. Testing and quality

| Tool | Use |
| --- | --- |
| Vitest | Unit tests, also in browser mode for figure rendering. |
| Playwright | E2E, traces, screenshots to look at, and the comparison with Archi's images (`pnpm compare:archi`). |
| **fast-check** (property-based) | Random models: import → RDF → export must produce the same model. Random command sequences followed by a full undo must produce the original state. This fits a port with round-trip requirements particularly well. |
| MSW (Mock Service Worker) | The mock/fixture step of the GUI slices, with the same handlers in tests and local development. |
| **dependency-cruiser** | Enforce layer rules automatically: `web` must not import app-api internals, the app-api must not import database drivers, and `core` must not use DOM or network I/O. |
| knip | Find unused code and dependencies. |
| ESLint with typescript-eslint (type-aware), plus Prettier | Including `no-floating-promises`, essential in an async orchestration layer. |
| Testcontainers (optional) | Isolated integration tests on temporary ports in CI. The fixed smoke stack stays for flows. |
| `happy-dom` and `jsdom` (both MIT) | The DOM of the component tests. `happy-dom` is the one of the web's tests and of the diagram engine's; why it and not `jsdom` was not recorded. `jsdom` stands beside it for the tests in which DOMPurify runs, as DOMPurify sanitises wrongly in `happy-dom`: it keeps a `<script>` (`apps/web/test/markdown.test.ts`), and for one of hostile text, as its parser follows the browsers' own algorithm (`apps/web/test/outlineHostile.test.tsx`). |
| `jose` (MIT) | Makes the keys and signs the tokens of the mock provider of OpenID Connect (`packages/oidc-mock`), which the tests and the smoke stack use. The app-api has it as a dependency of `openid-client` only. No alternative was recorded. |
| autocannon (MIT) | API performance budgets. |

Visual comparison with Archi exports: pixel diffs differ because of font rendering. We therefore compare the geometry (bounds from the SVG DOM against the model) exactly, and images with a tolerance per view, both drawn in the same fonts (issue #388). Our own renderer's drawings are not compared as images: since issue #293 they are frozen as SVG markup, reviewed, and compared in `pnpm check` (`docs/testing.md`, "The frozen drawings"), so the only golden images are Archi's.

## 7. Monorepo and way of working

- **pnpm workspaces:** the strict `node_modules` prevents phantom dependencies and so strengthens the package boundaries. pnpm is fast on Windows, and the version is pinned through the `packageManager` field. npm workspaces is simpler and an acceptable alternative, but enforces boundaries less.
- **TypeScript project references** (`tsc -b`) for incremental type checks. Only add Turborepo when tasks become noticeably slow.
- **No build step for Node code:** Node 24 runs the TypeScript sources of the app-api, the semantic installation, and the workspace packages directly (type stripping). The code therefore uses erasable syntax only (`erasableSyntaxOnly`) and `.ts` import extensions; `pnpm typecheck` does the type checking. The workspace packages export their TypeScript sources, so the app-api, the web app (through Vite), and the tests share one source without a package build. Only the web app is bundled.
- Pin versions through `.nvmrc`/`engines` and `packageManager`; `.gitattributes` with `eol=lf`; Renovate for dependency updates.
- **What is pinned, and who updates it** (the owner, 2026-12-29, issues #312 and #319). Every update is made by hand, through an issue and a pull request. The daily run of CI says when the base images of the stacks are due (`pnpm images:check`), and `pnpm images:update` writes them; nothing else reports a newer version as such: Renovate is [#92](https://github.com/SynArch-NL/WebArchi/issues/92). An advisory against an npm package does come to notice: the daily run of CI (`pnpm audit:dependencies`) fails on one against a production dependency and names the others, and GitHub's Dependabot has reported one too (#528).

  | What | Where it stands | What decides the version |
  | --- | --- | --- |
  | npm packages | `pnpm-lock.yaml` | Fixed. |
  | Node.js of local work and of CI | `.nvmrc` | Fixed to a minor version. |
  | Node.js of the images | The Dockerfiles, by version and digest | The newest release of major version 24 at each update, apart from `.nvmrc`. |
  | nginx | `apps/web/Dockerfile`, by version and digest | nginx's newest stable release at each update. |
  | PostgreSQL | `infra/docker/postgres.Dockerfile` and the compose files, by version and digest | The newest release of major version 16 at each update, the major version of Trilibre's own stack. A next one needs a migration of the data, as a step of its own (`AGENTS.md`). |
  | step-ca and step-cli | `infra/docker/ca.Dockerfile`; `infra/docker/cert-sidecar.Dockerfile`, the compose files, and `scripts/lib/pki.mjs` | Fixed, to the releases of Trilibre's own stack; their digest follows at each update. |
  | lego | `infra/docker/acme-sidecar.Dockerfile` | Fixed to a release of version 4, as version 5 has another command line; its digest follows. |
  | mailpit, of the smoke stack only | `infra/docker/docker-compose.test.yml` | Fixed; its digest follows. |
  | Archi and Ubuntu, of the drawing of Archi's images only | `scripts/archi-images/Dockerfile` | Archi fixed, with its checksum; Ubuntu follows 24.04. |

  Two builds of one commit stand on the same base images, but for the image of Trilibre, whose own Dockerfile follows tags. The stack scripts build without `--pull`, so a host keeps the image of such a tag that it has.
- **ADRs** in `docs/adr/` (light MADR format) for the decisions that touch the architecture, a contract, security, or the long-term direction; a fixed format keeps them traceable. The ADR index in `docs/adr/README.md` is the entry point for every decision.

## 8. Stack summary

| Area | Choice | Status |
| --- | --- | --- |
| Language and runtime | TypeScript 6.0 (strict, ESM; 7 waits, see above), Node.js 26 LTS (fallback 24 LTS) | recommended |
| Architecture | isomorphic core (`core`, `notation`, `archimate-io`) shared by web and app-api | recommended |
| Workspaces | pnpm, with TypeScript project references | decided ([ADR-0002](adr/0002-pnpm-workspaces.md)) |
| App-api | Fastify, TypeBox, OpenAPI, generated Trilibre client | recommended |
| Web | React, Vite, dockview, `headless-tree`/`react-arborist`, React Aria, TanStack Query, own command stack with Immer patches | recommended |
| Diagram engine | own SVG engine (preferred) or JointJS core | spike (decision C, see the ADR index) |
| Files and RDF | saxes, own serialiser, libxml2-wasm, fflate, N3.js, `shacl-engine` | recommended |
| Testing | Vitest, Playwright, fast-check, MSW, optionally Testcontainers, autocannon | recommended |
| Quality | ESLint (type-aware), Prettier, dependency-cruiser, knip, Renovate | recommended |
| Decisions | ADRs in `docs/adr/` | in place |

## Sources for the current state of external tools

- maxGraph, successor of the end-of-life mxGraph, still 0.x: <https://github.com/maxGraph/maxGraph>
- JointJS core under MPL-2.0, link-to-link connections: <https://github.com/clientIO/joint>
- React Flow without native connections between edges: <https://reactflow.dev/examples/edges/temporary-edges>
- Sirius Web on React Flow since 2024.3: <https://blog.obeosoft.com/sirius-web-2024-5-0>
- Eclipse GLSP (Sprotty client, Node server): <https://eclipse.dev/glsp/>
- libxml2-wasm (MIT, libxml2): <https://github.com/jameslan/libxml2-wasm>
- Node.js 26 LTS in October 2026, yearly releases from 27: <https://endoflife.date/nodejs>, <https://infoq.com/news/2026/06/nodejs-release-changes>
