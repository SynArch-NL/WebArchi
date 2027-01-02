# WebArchi development agreements

Status: in force since 2026-10-06 and kept up to date. §1 to §11 apply to all work, with `AGENTS.md` as the binding summary for agents. Open decisions are issues (§12); every decision taken can be found through the [ADR index](adr/README.md).

## Purpose

WebArchi is a web version of Archi, the ArchiMate modelling tool. The Archi source code is available as a reference in `archi-master/`. For storage, WebArchi uses the Trilibre API: generic triple storage on PostgreSQL with SHACL Core validation.

This document records the agreements on architecture, development order, testing, environments, and way of working. The rationale for language and tools is in [technology-choices.md](technology-choices.md).

### Sources

| Source | Role | Authoritative documents |
| --- | --- | --- |
| Trilibre — `https://github.com/SynArch-NL/Trilibre`, branch `main` | storage and validation core that WebArchi depends on | [`README.md`](https://github.com/SynArch-NL/Trilibre/blob/main/README.md), [`docs/architecture/core-api-boundaries.md`](https://github.com/SynArch-NL/Trilibre/blob/main/docs/architecture/core-api-boundaries.md), [`docs/api/api-layer.md`](https://github.com/SynArch-NL/Trilibre/blob/main/docs/api/api-layer.md), OpenAPI at `/docs/openapi.json` |
| Archi — `archi-master/` (5.12.1, MIT) | reference for model, behaviour, and notation | `archimate.ecore`, `relationships.xml` (ArchiMate 3.2 rules), `viewpoints.xml`, test models (including `Archisurance.archimate`) |

What this document says about Trilibre describes the state of `main` at the time of writing. If the current Trilibre documentation on `main` differs, it takes precedence and this document is updated.

## 1. Core of the agreements

- There are three layers: Trilibre (generic), the WebArchi app-api (ArchiMate semantics and process actions), and the WebArchi web app (the editor) (§2).
- The Trilibre installation always follows the current `main` of the online repository (§10).
- We work data-first: first model and contracts, then the GUI per screen slice (§4, §11).
- File compatibility with Archi is a hard acceptance requirement: importing an `.archimate` file and exporting it again produces the same model (§8, §9).
- The Archi source code is a read-only reference, and every ported part can be traced back to its source (§8).
- Every user action is a single atomic, auditable operation with optimistic concurrency (§7).
- Navigating only reads, within bounded Trilibre calls; what computes on a GET does so on demand (§2).
- Unit, contract, smoke, and GUI tests live in the repository. The smoke and preview environments are separate (§9, §10).
- All repository content is in English; every workset gets a commit summary, and GitHub issues always show the current state of work (§5, §11).

## 2. Architecture layers

| Layer | Responsible for | Not |
| --- | --- | --- |
| Trilibre core API | generic triples, typed values, SHACL Core validation, transactions, subject-graph retrieval | no ArchiMate- or WebArchi-specific endpoints, tables, exceptions, or default content |
| WebArchi `app-api` | ArchiMate semantics, model edits as process actions, enforcing relationship rules, deletion impact, import/export, read models (model tree, view content, properties), audit/provenance; the authentication of end users (local accounts, and single sign-on through OpenID Connect), their stateless sessions, and the authorisation of every route by the user's level and per-model role ([ADR-0016](adr/0016-end-user-authentication-and-https.md)) | no database connection, SQL, or knowledge of OneDB tables (dependency-cruiser refuses a database driver, `app-api-no-database-drivers`); no public proxy of `/triples` or `/validation` |
| WebArchi `web` | two shells on the same data layer ([ADR-0020](adr/0020-touch-shell.md)): the classic shell (model tree, properties panel, diagram editor, palette) and the touch shell (the view on the whole screen, a picker, menus, and sheets), with a live switch that keeps the open model; rendering of the ArchiMate notation, on the client-side command stack and editing logic of `packages/editing` | no truth of its own about relationship rules, validation, or deletion impact; never writes triples directly; no decision of its own on what a user may do: it shows and hides from the app-api's `access` answers |
| Shared packages | metamodel, rules, commands, notation, `.archimate` and exchange format I/O; isomorphic, so usable in the browser and the app-api. The client side of editing (`packages/editing`: the operations protocol of ADR-0014, the command stack, the own versions, the plans of the editor's gestures, and the wording of the Validator) and the texts (`packages/texts`: the English catalogue, Archi's included, with a plain interpolation) are framework-independent, so that any shell builds on them | no HTTP calls to Trilibre outside the app-api or the install tooling: the Trilibre client is for server-side code only (dependency-cruiser, `healthydata-client-server-side-only`), and the isomorphic packages compile without the DOM library and Node's types, so that the typecheck refuses `fetch` and the DOM in them; no UI framework, query library, or i18n in the editing package (dependency-cruiser, `editing-framework-free`) |

A rule of the table that names no check is kept by review.

Additional rules:

- **Trilibre stays generic.** This core has other consumers too. A gap is only solved in Trilibre when the solution is generic and broadly reusable, and has been explicitly approved (see `AGENTS.md`). Everything ArchiMate-specific belongs in WebArchi.
- **Trilibre's clients authenticate by client certificates, whose keys stay in their host groups** ([ADR-0015](adr/0015-access-to-healthydata.md)). Each caller has a client of its own with the least scopes: the app-api (`HEALTHYDATA_CLIENT_CERT_FILE`, `HEALTHYDATA_CLIENT_KEY_FILE`), the installer, and the test scripts. Since W5d of the [Trilibre authentication plan](healthydata-authentication-plan.md) Trilibre requires the certificate (`TLS_CLIENT_CERT=required`), and no caller has a bearer secret: each certificate is issued and renewed by the caller's own sidecar, its key never reaches the web bundle, a log, or Git, and the test scripts use a copy of theirs in `.cache/pki/`. The CA's provisioner password is the secret left: generated into `.cache/` for the preview, fixed and not secret for the disposable smoke stack.
- **No mutation token.** Trilibre removed its deprecated `TRIPLE_MUTATION_TOKEN` and the header `x-triple-mutation-token` with its pull request #35; it refuses to start when the variable is set. WebArchi's stacks had stopped configuring it with W4 of the [Trilibre authentication plan](healthydata-authentication-plan.md), and the app-api and the installer no longer read `HEALTHYDATA_MUTATION_TOKEN`. Every caller writes with its client certificate, within its scopes.
- **End users are the app-api's** ([ADR-0016](adr/0016-end-user-authentication-and-https.md)). It authenticates them, keeps their sessions as stateless signed tokens, and authorises every route by the user's level (`admin`, `model-admin`, `user`) and per-model role (`owner`, `editor`, `reader`); users, credentials, and grants are triples in OneDB under the vocabulary `acc:`. The levels administer users and grants and reach a model's content only through a visible grant; nobody holds invisible rights on content. Every route declares its requirement and the enforcement fails closed. A model that a request names outside its path, as the model that a paste copies from, is authorised with the role its use needs, like the model in the path ([ADR-0021](adr/0021-a-model-named-outside-the-path.md)). Trilibre knows the user only as the opaque `x-on-behalf-of`, which carries the user's IRI.
- **What the web keeps in the browser is listed in one module** ([ADR-0016](adr/0016-end-user-authentication-and-https.md)). `apps/web/src/browserStorage.ts` alone reads and writes `localStorage`: a lint rule refuses it elsewhere in the web and in the packages that the web bundles, with `sessionStorage`, the `storage` event, and the browser's other stores (IndexedDB, Cache Storage, cookies, the storage manager), so a new kind of store goes through that module too. The rule reads names: a line that it refuses and that touches no store is rewritten, or gets a disable comment with its reason and an entry for its file in the list of `scripts/lib/architecture-rules.test.mjs`, which fails on any other comment that switches the rule off. Its list marks every key as a preference of the browser, which stays, or as content of a model, which is the signed-in user's and goes when the session ends or is another user's; the one key outside the list is the module's own, which names the user of the content. A new key is added to that list first; a module that holds something of a model in the page's memory, outside its components, registers there what it forgets when a session ends, an open dialog that names a model included.
- **GET routes write nothing, and navigating only reads.** Opening a model or view and navigating the tree produce GET requests only, each within its bound of Trilibre calls ([ADR-0011](adr/0011-read-models-over-healthydata.md), whose route table names the unit tests that count them); the read smoke's fingerprint of the dataset before and after its navigation shows that they write nothing (§9). Three kinds of GET compute on demand, each argued in ADR-0011 with its bound: the export of a model or a template, the validation of a model, and the image of a view. A client asks for them when the user does, never for opening or navigating, as a route that computes or writes would make navigation slow and unpredictable and pollute the audit trail. The Validator of the classic workbench validates when it opens, as Archi's does, also when the workbench reopens it with the layout that the user left. The one GET that writes is the return from the sign-in provider, which OpenID Connect makes a GET: when the installation provisions users from the provider, it may make the user it signs in ([ADR-0016](adr/0016-end-user-authentication-and-https.md); [end-user authentication plan](end-user-authentication-plan.md) §2.9).
- **Read models make a bounded and measured number of Trilibre calls.** Each read model reports its duration and number of calls through `Server-Timing`, and the unit tests count its calls against its row of ADR-0011's route table. Every call to the generic API costs a network round trip, and a page holds at most 1000 subjects (§3).

## 3. Trilibre as storage

### Routes and usage

| Need | Trilibre route | Agreement |
| --- | --- | --- |
| Installation and import (bulk) | `POST /triples/batch` | `all-or-nothing`, `includeItems: false` for large imports. The installation writes in chunks within `HTTP_BODY_LIMIT_BYTES` (8 MiB by default). A model import is one request; the WebArchi stacks raise the limit to 64 MiB for that ([ADR-0007](adr/0007-rdf-mapping-of-models.md)). |
| Changing and deleting | `POST /triples/transaction` | first `dryRun: true`, then commit with the returned `expectedStateHash`. A 409 (stale hash or missing triple ID) means another write touched the same subjects in between: the app-api builds the change again from a new read and retries it, up to three times. The client gets 409 only when an object it changes has another version than the one it read ([ADR-0014](adr/0014-operations-api.md)) |
| Read models | `POST /triples/subjects/search`, `GET /triples` | pattern searches with cursor pagination (at most 1000 per page since Trilibre `main` `1faecc6`; the app-api asks for 1000) |
| Installation check | `GET /validation/capabilities` | profile `SHACL Core 1.0` is required; otherwise the installation is refused |
| Audit | `POST /validation/dataset` | full, non-mutating dataset validation, used in smoke tests and CI |

### Storage limits and what they mean for the Archi model

| Trilibre limit | Consequence for WebArchi |
| --- | --- |
| No native blank nodes | Bounds, bendpoints, properties, and features become resources of their own with stable (skolemized) IRIs. |
| Language tags: none until Trilibre's ADR 0002 (pull requests #42 and #41, 2026-10-26); since then `rdf:langString` in its own table | Names and documentation are stored as `xsd:string`; whether WebArchi writes language-tagged literals is a separate decision. Since the same change, Trilibre holds each RDF term kind in a table of its own: an IRI reads back as `dataType: "dtIri"` (`14`), no longer `dtString` (`11`). WebArchi decides IRI or literal through `rdfTermType` and the RDF mapping, never through `dataType`, so only its contract snapshot and its test doubles follow (`commit-summary-healthydata-term-kind-tables.md`). |
| A limited set of literal datatypes | The Archi attributes (strings, integers, booleans, colour codes) fit; [ADR-0007](adr/0007-rdf-mapping-of-models.md) sets the datatype per attribute. |
| RDF has no order | Order is recorded explicitly: properties (ordered, possibly with duplicate keys), folder contents, z-order in diagrams, bendpoints. |
| No named graphs (`Triples` only has subject/predicate/object) | Models are separated through the IRI namespace plus an explicit model relation per resource. |
| SHACL validates the final graph on every write; by default 30 s per mutation and `SHACL_MAX_DATA_TRIPLES=250000` | Measured in iteration 4 ([measurements/iteration04-storage.md](measurements/iteration04-storage.md)). With full validation, the cost of every write grows with the whole dataset. The WebArchi stacks therefore run Trilibre with incremental validation (`SHACL_INCREMENTAL_VALIDATION`, since `main` `a896b3c`): a write validates what it can affect, and a small change takes below 0.1 s per step at any size. Full validations remain for the audit, the first write after a start, and changes of the shapes; with a worker heap of 2048 MB (`SHACL_WORKER_MAX_OLD_GENERATION_MB`) they fit up to 250,000 triples. See the budgets in §9 and ADR-0008 to ADR-0010. |
| Request bodies are limited to 8 MiB by default, and `xsd:hexBinary` doubles the size | Images (`DiagramModelImage`, profile images) are stored in OneDB, SVG images as text and other images as `xsd:hexBinary`, at most 8 MiB each (decision K, [ADR-0007](adr/0007-rdf-mapping-of-models.md); 2 MiB until the user's revision of 2026-11-14). The WebArchi stacks raise the limit to 64 MiB, so that one model is one write. |
| An SQL statement takes at most 65,535 parameters | Since Trilibre `main` `45f1402` (pull request #21), bulk writes and ID lookups pass their lists as array parameters, so the size of a batch is limited only by the request body and validation. Before that, a batch above 21,845 triples failed. |
| Values are unique per value table | Since Trilibre `main` `993c2da` (pull request #20), variable-length values use a hash exclusion constraint, so long texts and images are stored. Before that, a btree index refused values above about 2.7 KB. |
| SQL writes outside the API bypass validation and the transaction lock | Forbidden, also in tests: test data goes through the app-api or the Trilibre API. |

As an indication: the Archisurance example model contains 296 concepts (elements and relationships), 17 views, 249 diagram objects, and 199 diagram connections. Under the mapping of [ADR-0007](adr/0007-rdf-mapping-of-models.md) that is 7,082 triples. Production models can be tens of times larger.

## 4. Development order (data-first)

WebArchi is built from the data layer upwards. That way the model determines the screens, not the other way round. Screens consume contracts and contain no domain logic of their own.

1. **Semantic foundation:** an ArchiMate metamodel (concept types, relationship types, attributes), terms for model, folder, view, and diagram object, SHACL shapes, value lists (SKOS), relationship rules, and viewpoints.
2. **App-api as translation and orchestration layer:** translating triples into business objects such as `Model`, `Folder`, `Element`, `Relationship`, `View`, `DiagramObject`, and `Connection`.
3. **Read models:** model tree, view content, properties, "used in views", and analysis of model relations.
4. **Process actions:** create, rename, move, delete with impact, relate according to the rules, place or move view objects, import and export.
5. **Validation, audit, and tests**, including round-trip and smoke tests.
6. **GUI** based on these contracts, per screen slice (§11).

Working agreement per feature, in this order:

1. Determine the required concepts, relations, and shapes.
2. Adjust the assets or the generator.
3. Design the app-api contracts (OpenAPI).
4. Implement the mapping from triples to business objects.
5. Implement the process action with validation, transaction, and audit.
6. Add unit, contract, and smoke tests.
7. Work out the screen slice.
8. Build the GUI.
9. Check the result visually against the Archi reference.

A frontend prototype is allowed, but is afterwards brought back to contracts and semantics.

### Semantic assets and installation

- The metamodel, shapes, value lists, relationship rules, and viewpoints are Turtle files in the repository. Where they are derived from Archi source files, they are generated (§8). The access vocabulary `acc:` and its shapes ([ADR-0016](adr/0016-end-user-authentication-and-https.md): users, credentials, identities, grants, the registry) are written by hand in `packages/semantic-install/assets/`, as nothing of them derives from Archi, and installed with the others.
- The installation reads Turtle, skolemizes blank nodes into stable IRIs under `SEMANTIC_BASE_IRI`, and writes in chunks through `POST /triples/batch`.
- Order: the metamodel, the fixed concepts, and the complete SHACL shape set in one atomic batch, then any profile data in a batch of its own, which Trilibre validates against those shapes. Stale triples of older assets and of the profile data are replaced together in one transaction, so that new shapes and the data that conforms to them arrive together. The installation is only complete after a successful dataset validation.
- Installation profiles:
  - `empty`: metamodel, shapes, relationship rules, viewpoints, and the access vocabulary with its shapes;
  - `demo`: additionally the Archisurance example model, stored through the same mapping as an import under the fixed model ID `demo-archisurance` (ADR-0007).
- Both profiles are install variants per stack. The preview installs `empty` until another variant is asked for with `pnpm stack:session pnpm stack:preview:update -- --profile demo|empty`, and keeps the one it installed; an update that finds the kept one lost while the preview has its data stops and asks for it (#370). The smoke stack always installs `demo`. Installing `empty` removes the demo model that `demo` installed, with the grants on it (#327); imported models and their grants stay.
- The contract catalogue (concept types, attributes, rules) is derived from the assets. There is no second, hand-maintained list in TypeScript.

## 5. Monorepo and stack

The rationale is in [technology-choices.md](technology-choices.md). In summary:

- TypeScript (strict, ESM) across the whole stack. Runtime: Node.js 26 LTS is the choice; the repository runs on Node 24 LTS until the move ([#91](https://github.com/SynArch-NL/WebArchi/issues/91)).
- Workspaces with pnpm ([ADR-0002](adr/0002-pnpm-workspaces.md)). TypeScript project references for incremental type checks. Node runs the TypeScript sources of the app-api and the packages directly; only the web app is bundled (technology-choices §7).
- `apps/app-api`: Fastify, schema-first with TypeBox, from which OpenAPI is generated.
- `packages/healthydata-client`: the typed Trilibre client, for server-side code only (since iteration 5): only the app-api, the semantic installation, the scripts, and the tests import it (dependency-cruiser, `healthydata-client-server-side-only`);
  - its types are generated from a committed snapshot of Trilibre's OpenAPI (`pnpm generate:healthydata-client`);
  - the snapshot follows Trilibre `main` (`pnpm healthydata:contract:update`), and the smoke suite fails when it differs;
  - the snapshot leaves out Trilibre's descriptions, which are in Dutch, and its tags, title, and version number ([testing.md](testing.md));
  - the app-api (`apps/app-api/src/healthydata/client.ts`) and the semantic installation (`packages/semantic-install/src/healthydata.ts`) build their generic clients on it.
- `apps/web`: React and Vite. The diagram engine is an own SVG engine in `packages/diagram`, framework-independent, chosen after the spike of iteration 6 (decision C, [ADR-0012](adr/0012-diagram-engine.md)). Two shells share the app ([ADR-0020](adr/0020-touch-shell.md)): the classic shell, in `workbench/`, `library/`, and `admin/`, and the touch shell, in `touch/`, with React Aria Components for its controls; dependency-cruiser keeps each from the other's own screens, and what both use is shared (`api/`, `session/`, `access/`, `editing/`, `model/`, `shells/`, `views/`, `dialog/`, and the others) and imports neither shell, its styles included (`shared-web-not-to-shells`). The open model (`model/OpenModel.tsx`) holds its editing above both, so that the switch (`shells/shell.ts`) keeps the command stack and the event stream.
- Testing: Vitest, Playwright, fast-check, and MSW. Quality: ESLint (type-aware), Prettier, and dependency-cruiser, all in `pnpm check`; knip is not installed yet ([#92](https://github.com/SynArch-NL/WebArchi/issues/92)).

Layout:

```text
apps/
  app-api/              WebArchi orchestration on top of Trilibre
  web/                  React, two shells: the classic editor (model tree, diagram, properties) and the touch shell
packages/
  core/                 isomorphic: metamodel, relationship rules, viewpoints (partly generated from Archi)
  archimate-io/         isomorphic: .archimate parse/serialize
  model-rdf/            isomorphic: models to the triples that OneDB stores and back (ADR-0007)
  notation/             isomorphic: ArchiMate figures as SVG geometry (Archi's figures ported, draw2d's behaviour rebuilt, §8)
  exchange/             isomorphic: the Open Group Exchange Format, CSV, and templates
  diagram/              browser: rendering and interaction, framework-independent
  editing/              any client: the operations protocol of the app-api, the command stack, the own versions, the plans of the editor's gestures, and the wording of the Validator; framework-independent
  texts/                isomorphic: the English texts, Archi's included, as a catalogue with a plain interpolation; the web app loads it into i18next
  app-api-client/       any client: the typed client of the app-api, generated from its OpenAPI contract
  healthydata-client/   Node: the typed Trilibre client, for server-side code only
  semantic-install/     Node: TTL assets, skolemization, installation profiles, batch writes
  oidc-mock/            Node: a mock OpenID Connect provider for the smoke stack and the tests, never for an installation
infra/docker/           the preview, smoke, production, and demo stacks
scripts/                generators (Archi metamodel → TS tables and TTL), Trilibre sync and check, fixture management
tests/
  integration/          the smoke suite, and the measurements of storage and the app-api's routes, against a running stack
  gui/                  GUI tests, and the measurements in the browser (measure/), with Playwright, against the web of the smoke stack
docs/                   agreements, plan, analysis, ADRs, commit summaries
archi-master/           read-only Archi reference source (see §8)
```

Language: all repository content is in English, including documentation, code, comments, identifiers, API fields and descriptions, commit messages, commit summaries, ADRs, and issues. Conversation with the user may be in Dutch. A text that the product shows or sends to its users is in the language decided for it: the interface is English ([ADR-0013](adr/0013-ui-language.md)), and the mail with a one-time code is Dutch with its English translation ([the decision table](adr/README.md#other-decisions)); that mail's text, with the tests and documents that quote it, is the exception to the rule above. Commit messages follow conventional commits (`feat:`, `fix:`, `docs:`, `test:`).

## 6. Identity

Every semantic resource has three fields in the API, each with a fixed role:

- `iri` is the persistent identity in OneDB and the identity in the audit trail;
- `id` is the route identity of the app-api, stable within the API contract and intended for URLs, filters, and UI state;
- `label` is presentation only.

Decisions are never based on labels or free text.

Specific to Archi:

- Archi IDs are only unique within one model (Archisurance uses `650`, for example). An IRI therefore always contains the model scope, for example `<SEMANTIC_BASE_IRI>model/<modelId>/concept/<archiId>`.
- `SEMANTIC_BASE_IRI` is configurable per installation, with the default `https://synarch.nl/id/`; the vocabularies themselves live under `https://synarch.nl/ns/` ([ADR-0005](adr/0005-rdf-namespaces.md)).
- The original Archi ID is kept as a literal, so that an export again produces a valid and recognisable `.archimate` file.
- An ID is carried as it is, percent-encoded in the IRI and in an address, unless no file, IRI, or address can hold it: white space, half of a surrogate pair, `.` or `..`, or more than 200 characters. Such an ID is refused where it comes in; an object stored with `.`, `..`, or a longer ID before this rule keeps it, also through an export, an import into its model, and an undo ([ADR-0007](adr/0007-rdf-mapping-of-models.md), "Which IDs an object may have").
- New objects get an Archi-style ID (`id-<uuid>`).
- The IRIs are built and read in two modules, each beside the vocabulary whose IRIs it makes: `packages/model-rdf/src/iris.ts` for a model's content (the model, a resource by its kind and Archi ID and back, the objects it owns without an Archi ID such as properties and the model's metadata, and images), beside the mapping that writes them ([ADR-0007](adr/0007-rdf-mapping-of-models.md)), and `packages/core/src/access.ts` for the access data (users, credentials, identities, grants, the registry, and the actors), beside the access vocabulary `acc:` ([ADR-0016](adr/0016-end-user-authentication-and-https.md)). The app-api slices no IRI and builds none by hand. Its lint refuses the usual forms in `apps/app-api/src`: a segment of an IRI written into a template or a string, a `slice`, `substring`, or `replace` of what follows a prefix, and a `split` or search on `/` (`no-restricted-syntax` in `eslint.config.mjs`; `scripts/lib/architecture-rules.test.mjs` tests the rule). A slice of something else, such as an address range, carries a disable comment with its reason; an IRI built from a variable that holds its segment passes the rule and is kept by review.

## 7. Mutations, audit, and undo

- Every user action is one app-api operation and one atomic Trilibre transaction. Example: "delete element from model" also deletes its relationships and view references.
- Destructive actions first show their impact through a dry run. This matches the existing Archi behaviour ("element is used in views").
- Every mutation records who changed the model and when, as the model's last change, replaced in the same transaction. The actor is the signed-in user's IRI (`<base>user/<id>`, [ADR-0016](adr/0016-end-user-authentication-and-https.md)), which the app-api also sends to Trilibre as `x-on-behalf-of`; calls outside a request run as `<base>actor/system`. The validated dataset keeps no change log and no versions, because every stored triple makes every later write slower ([ADR-0009](adr/0009-current-state-with-provenance.md), decision B).
- Undo/redo runs through a client-side command stack. An undo is a new, inverse app-api operation, not a database rollback. A conflict (409) is shown to the user.
- The screen never shows a state older than the user's own last stored edit: a read of a view waits while an edit of that view is under way, and a read that began before the last answer is not shown ([ADR-0008](adr/0008-diagram-storage.md), the performance plan's phase B). An edit that the app-api refuses takes the edits that wait behind it along, with one message; an edit whose outcome is not known leaves the view without changes until a fresh read is shown.
- After an edit, only what it can have changed is read again (`readsChangedBy` of `packages/editing`, a table from each operation type to the read models it can change, with everything for a type it does not decide), and only when no edit is under way (one may still wait behind a gesture that reads or asks) and no gesture or preparation of an edit holds the reads (those of a view that asks a question behind another tab hold none, and a gesture reads what it goes by itself in its turn, [ADR-0014](adr/0014-operations-api.md)); a read that only confirms what a gesture put on the screen also waits for a quiet moment, 200 ms, after the last answer and the last gesture (decision 2 of the performance plan, its phase C, issue #71). A refusal that asks for a re-read, and an edit whose outcome is not known, read everything at once. The Analysis tab reads a concept's relations and the views that use it while it shows them, not for every selection.
- Relationships are resources of their own, not bare triples. ArchiMate relationships have an ID, name, documentation, and properties, can appear in views, and can themselves be the source or target of a relationship (for example an association to a relationship, or through a junction).
- Errors are predictable, with a reason code (`code`):
  - 400 for invalid input, including violations of ArchiMate rules such as the relationship rules;
  - 404 for unknown resources;
  - 409 for concurrency conflicts (stale state, `ConflictingChange`), disallowed state transitions, and a value that must be unique and is taken (`ObjectExists`, `EmailTaken`, `IdentityTaken`);
  - 422 for stored content that cannot be given in the form asked: an export in the exchange format that fails the format's XSDs (`ExportInvalid`), and the image of a view beyond the image's bound (`ViewTooLarge`; both [ADR-0011](adr/0011-read-models-over-healthydata.md));
  - 401 for a missing, invalid, or expired session (`Unauthenticated`) and for a refused login or a current password that is missing or wrong (`InvalidCredentials`); 403 for a signed-in user without the level or the role (`Forbidden`, with the requirement), for a required password change, for a change that the current password confirms on an account without one (`PasswordNotSet`), and for a cookie request from another origin; 429 for too many failed attempts at signing in or at giving the current password, requests for a code, or sign-ins through the provider (`TooManyAttempts` with `Retry-After`, [ADR-0017](adr/0017-email-login-and-one-time-codes.md)) and, through the web, for any call of the session routes beyond the rate of its nginx, but the read of the session and the sign-outs (the same code and header, [ADR-0016](adr/0016-end-user-authentication-and-https.md), #303), and for too many event streams of one user (`TooManyStreams`, [ADR-0019](adr/0019-model-event-streams.md));
  - 503 when Trilibre cannot be read or cannot do a write (`StorageUnavailable`, `WritesDisabled`, `ValidationTimeout`, and `ConflictingChange` when an import, which touches no stored triples, meets a conflict all the same), when the relationship rules installed in OneDB are not loaded (`MetamodelUnavailable`, and from `GET /api/metamodel` `MetamodelLoading` while they load, or the reason of the failed load, `MetamodelNotInstalled` or `MetamodelMismatch`), when no mail transport is configured or the mail cannot be sent (`MailUnavailable`), while no user is stored (`NoUsers`), when the sign-in provider cannot be reached (`ProviderUnavailable`), and when the layout of a generated view does not finish within its time, its memory, or its stack, or is not begun in time behind other layouts or beyond those that may wait (`LayoutTimeout`, `LayoutOutOfMemory`, `LayoutTooDeep`, `LayoutBusy`, [ADR-0014](adr/0014-operations-api.md));
  - 503 also when an uploaded file is not read within the time, the memory, or the wait of its reading in a process of its own, or finds the most readings waiting already (`FileReadTimeout`, `FileReadOutOfMemory`, `FileReadBusy`, [ADR-0010](adr/0010-models-per-dataset.md));
  - for an import and the other writes, also 413 for a file, model, or image that is too large, 415 for a body that is not a file, 507 when the dataset has no room for the change (`DatasetFull`), and 500 when Trilibre refuses the request that the app-api sent (a defect, not the file).

  The error shape matches that of Trilibre (`statusCode`, `message`, `method`, `path`, `timestamp`, optionally `errors`). Every route answers in it, also for errors of Fastify itself and for an unknown route, and so do the router and Node's HTTP parser, which answer before any hook (`apps/app-api/src/framework-answers.ts`, issue #373): the router a parameter of a path above its limit, 400 code units, with `414` `PathParameterTooLong` and a malformed percent-encoding with `400` `InvalidRequest`, to every caller as for an unknown route; the parser a request that it cannot read with `400` `InvalidRequest`, headers that do not arrive in time with `408` `RequestTimeout`, and headers beyond Node's limit with `431` `RequestHeadersTooLarge`, with an empty `method` and `path`, also when it has read the request's line and headers and cannot read its body, and then closes the connection. Their messages name no part of the request.

  Three refusals that Node's server and Fastify gave themselves are the app-api's first hook, which runs after the CORS hook alone (so a refusal carries the CORS headers of an allowed origin), also for a request of no route, in the shape with the request's `method` and `path` (`refuseBeforeHooks`, issue #443): an HTTP/1.1 request without `Host` (Node's `requireHostHeader`, off) with `400` `InvalidRequest`, after which the connection closes, as Node closed it; an `Expect` other than `100-continue` on an HTTP/1.1 request, which Node's server hands to the app through its event `checkExpectation`, with `417` `ExpectationFailed`; and a request that arrives on an open connection once the app-api has begun to close (Fastify's `return503OnClosing`, off) with `503` `ShuttingDown`, logged as every answer from 500 up, on the connection that Fastify closes after it. A refusal of a request that announced a body closes the connection without reading it (#298).

  Two answers come before that hook, also for these requests, and reach no route either. The router's refusals of a path above come before every hook, in the shape with their own status: a request without `Host`, one with an unknown `Expect`, or one while the app-api closes, whose path the router refuses, gets the router's `414` or `400`. When origins of another shell are configured, the CORS hook answers every `OPTIONS` itself, outside the shape, as ADR-0016 says: a preflight with `204` and its headers, any other `OPTIONS` with `400` and the plugin's `text/plain` `Invalid Preflight Request`, also without `Host`, with an unknown `Expect`, or while the app-api closes. Every answer to an HTTP/1.1 request without `Host`, these included, closes the connection.

  Outside the shape stay only what answers nothing: Node's server closes the connection of a `CONNECT` without an answer, as the app-api has no listener for it, and Fastify and Node close idle connections while the app-api closes. No answer of Fastify or Node but those above comes before a hook: an `Upgrade` and an HTTP/2.0 request line reach the hooks as any request, and the limits that Node would answer itself, a number of requests per connection, are not set.

  A route sends an error with a reason code through one function (`sendDomainError`, `apps/app-api/src/errors.ts`): the status of the code from the table of its kind, the body, and from 500 up a line in the log with the code, the status, and the error (issue #308). The message is the app-api's own, written for the user. What Trilibre said, a network error with its cause, and a path of a file reach no answer: a failure of the storage (`StorageUnavailable`, `WritesDisabled`, `StorageRejected`, and `MetamodelUnavailable` for the metamodel that could not be loaded from it) answers a fixed message, and its detail is in the log ([ADR-0015](adr/0015-access-to-healthydata.md)). The error of a route that needs the metamodel has the failed load as its `cause`, for the log, and not in its message. Code that answers from 500 up without such an error uses `sendFailure`, which logs the same line, and the app's error handler sends through the same functions; no source file of the app-api but `errors.ts` sets a status from 500 up or one that it looks up, but the HTTP parser's answer, which writes its status line itself, the only `HTTP/` of the sources, from a table of its own whose statuses are below 500 (`apps/app-api/test/failure-answers.test.ts`, which reads every file under `apps/app-api/src` for a status that it sets or writes and for every `HTTP/`, and that table).

## 8. Archi as reference source

- `archi-master/` is read-only. The source code is never changed and is not part of the build.
- The source version is pinned as a git submodule at upstream commit `2e3c423`, the release 5.12.1 of 2026-12-08. See [ADR-0001](adr/0001-archi-source-as-submodule.md).
- The newest release of Archi is the reference (#389). A newer one is taken up by an issue of its own, which moves the source and the reference images together, goes through what changed between the two, and lists it in the commit summary.
- Traceability: every ported part names the Archi source files or classes in a header comment and in the commit summary.
- Generated assets: `scripts/generate-metamodel.mjs` (`pnpm generate:metamodel`) converts `archimate.ecore`, `relationships.xml`, `relationships-keys.xml`, and `viewpoints.xml`, plus the class order of `ArchimateModelUtils.java` and the viewpoint collections of `ViewpointManager.java`, plus the access and junction types and Archi's default concept names, into generated TS tables in `packages/core`, including the RDF mapping of models, and Turtle assets in `packages/semantic-install/assets/generated/`: the `am:` and `mdl:` vocabularies, the rules, the viewpoints, and the shapes ([ADR-0006](adr/0006-metamodel-in-rdf.md), [ADR-0007](adr/0007-rdf-mapping-of-models.md)). Regeneration is reproducible, inconsistent sources fail the generator, and the generated output is never edited by hand. `pnpm generate:check` fails when the output is not current.
- Behavioural reference: every GUI slice describes the Archi reference behaviour and the deliberate deviations from it.
- Licence: Archi is licensed under the MIT licence (© Phillip Beauvoir, Jean-Baptiste Sarrodie, The Open Group). Ported code and assets, such as icons and figure geometry, keep the copyright and licence notice through `THIRD_PARTY_NOTICES.md`.
- Trademarks: according to `archi-master/com.archimatetool.help/help/Text/intro.html`, "Archi®" is a registered trademark of Phillip Beauvoir, and "ArchiMate®" and "TOGAF®" are registered trademarks of The Open Group. The product name is an open decision (F, §12).
- Scope: the first phase (model, model tree, properties, ArchiMate views, `.archimate` import and export) is done, and so are the Open Group exchange format, CSV, the validator (`hammer`), specializations/profiles, and images. Still to come: the visualiser (`zest`) and the navigator (iteration 18), and sketch and canvas (decision S, §12). Not ported: `jasperreports`, `commandline`, `p2`/updates, `help`, and the Eclipse-specific UI infrastructure.

## 9. Testing

All tests, fixtures, and scripts live in the repository. Local prerequisites (Docker volumes, `node_modules`, `.env`, secrets) stay outside the repository, but are documented and reproducible to set up.

| Layer | Contents | Environment |
| --- | --- | --- |
| Unit | metamodel, relationship rules, XML↔RDF mapping, view models, command stack; property-based tests (random models, random command sequences with undo); the drawings of the notation against their frozen markup (below) | no Docker |
| Contract / round-trip | import `.archimate` → RDF → export and compare canonically; fixtures: Archisurance, `compatibility_test1..3`, `testmodel1`, and `model_zipped` from `archi-master/tests` | no Docker for the pure mapping; smoke for the storage round trip |
| Trilibre contract | the snapshot of Trilibre's OpenAPI equals that of the current Trilibre `main` (a smoke step); the client types are current with the snapshot (`pnpm generate:check`); validate assets with the same SHACL engine version as Trilibre | CI |
| Integration / smoke | installation, Archisurance import, read models, mutations with 400/404/409 paths, concurrency conflict, deletion impact, `POST /validation/dataset` | `webarchi-smoke` |
| E2E / GUI | Playwright in Chromium, on a desktop and, for the touch shell, a phone, a tablet, and a PC with touch; its screenshots (`tests/gui/specs/visual.spec.ts`) are evidence to look at and are compared with nothing | `webarchi-smoke` |
| Comparison with Archi | every view of the reference models, as the app-api reads it and the web exports it, compared with the image that Archi drew of it (`pnpm compare:archi`), with a tolerance per view; in CI | no Docker; Linux and Playwright's Chromium, with the fonts of the repository |
| Performance | triples per model, duration of a single mutation at increasing dataset size, view opening time, number of Trilibre calls per read model (through `Server-Timing`) | `webarchi-smoke` |

Further:

- **Frozen fixtures:** an Archisurance baseline and a generated large model. A fixture update is deliberate and must be reviewed; the same applies to Archi's reference images (`tests/gui/fixtures/archi-images/`) and to the frozen drawings below.
- **What is compared with what a view draws** (issue #293), in three places, and nowhere else:
  - **The frozen markup, in `pnpm check`:** the SVG markup of both figures and the icon of every element, of the other objects, of the connections with their ends, and of every view of the demo model as `drawScene` draws it, against reviewed files (`packages/notation/test/fixtures/drawn/`, with an index of what a review against Archi's images found). It needs no browser and no font, fails on a change of one point of what it holds, and says nothing about whether a drawing equals Archi's: the index does, per drawing, as of its review, against the images that the pinned release of Archi drew. It holds every element at one size with its text centred; what it does not hold (other sizes and alignments, a label beside its connection, the formats, Manhattan routing) is listed in the index (#393), and a change to it passes. A drawing that changed on purpose is frozen again by a documented command, never by a test run (`docs/testing.md`, "The frozen drawings").
  - **The screenshots of the GUI suite compare nothing:** they are attached to the report for a person to look at.
  - **The comparison with Archi's images** is the only one of pixels, and the only one that has golden images. CI runs it on every pull request that is ready and in the daily run (`pnpm compare:archi`, in the job `checks`), and whoever changes figures, connections, text, or formatting runs it before. The browser draws in Selawik and Liberation, the fonts in which Archi's images were drawn, so Windows' own letters are not held. Each view has a tolerance: the pixels that differed when it was measured, in one reviewed file that a command writes and never a test run, give or take 5 (issue #388; `docs/testing.md`, "Pixel comparison with Archi").
- **Reading writes nothing:** a database fingerprint before and after the navigation group proves that opening and navigating do not write.
- **Minimum checks per change:**
  - documentation: `git diff --check` and `pnpm docs:check`;
  - code: typecheck, lint, and unit tests;
  - app-api, install, or storage: additionally the relevant smoke test;
  - visible UI: additionally a visual check on desktop.
- **Performance budgets**, calibrated in iteration 4 on the measurements of [measurements/iteration04-storage.md](measurements/iteration04-storage.md) (Trilibre `main` `45f1402`, development machine):
  - an API read request has a hard limit of 10 s. Measured: the export of a model of Archisurance size takes about 0.2 s at every dataset size, and of a model of 138,545 triples 4.1 s;
  - reading a model of Archisurance size (the export, with its mapping back) takes at most 0.5 s at every dataset size up to the capacity budget;
  - the import of a model of Archisurance size takes at most 5 s at every dataset size. Measured: 1.6–2.0 s with incremental validation;
  - the capacity budget of a dataset is 200,000 triples, semantic assets included ([ADR-0010](adr/0010-models-per-dataset.md)). It was 120,000, below the memory limit of about 160,000 triples that the worker heap of 512 MB gave, until the user raised it on 2026-10-09; with the heap of 2048 MB, full validations fit up to 250,000. Measured at the new budget: a model of 197,051 triples imports in 47 s next to the assets and exports in 4.4 s. How the budget applies:
    - the app-api enforces it for a model on its own: it refuses a model above the budget with `ModelAboveCapacity` (`WEBARCHI_DATASET_TRIPLE_BUDGET`);
    - it cannot enforce it for the dataset as a whole, because Trilibre does not report how many triples it stores. The dataset is bounded by Trilibre's limit of 250,000 triples, which full validations fit with the heap of 2048 MB;
    - changing the budget again, or enforcing it for the whole dataset (a count in Trilibre, or `SHACL_MAX_DATA_TRIPLES` set to the budget), is the user's decision;
  - a view opens within 2 s (`GET /api/models/:modelId/views/:viewId`). Measured in iteration 5 ([measurements/iteration05-reads.md](measurements/iteration05-reads.md)): at most 0.1 s for a view of Archisurance, and 0.3 s for a view of 85 components in a model of 197,051 triples;
  - **a view of 500 objects opens in the workbench within 2 s**, from its link until it is drawn (iteration 8, `pnpm measure:view`). **Met** since Trilibre serves pages of up to 1000 subjects (`main` `1faecc6`) and the app-api asks for them; accepted by the user on 2026-10-11 ([measurements/iteration08-view-open.md](measurements/iteration08-view-open.md)).
    - Measured: a median of 1.23 to 1.97 s over three measurements, of which the view's read takes 0.76 to 1.10 s in 16 Trilibre calls.
    - At the close of iteration 8, with pages of 100 subjects, the opening took 1.9 to 5.2 s: the read of the view dominated, with about twelve Trilibre calls one after another;
  - **the read models of ADR-0011**, calibrated in iteration 5 on the same report:
    - a concept, its relations, and the views that use it take at most 0.2 s each, at every model size within the capacity budget. Measured: at most 52 ms;
    - a folder of the model tree takes at most 0.5 s for a model of Archisurance size, and 2 s in a model at the capacity budget. Measured: at most 0.12 s and 1.2 s;
    - the search of the model tree takes at most 1 s for a model of Archisurance size, and 6 s in a model at the capacity budget, within the hard limit of 10 s. Measured: at most 0.34 s and 4.4 s;
    - the read smoke checks the Trilibre calls of every read against the bounds of ADR-0011;
  - a single editor mutation takes less than 1 s. **Met** since Trilibre validates incrementally (`main` `a896b3c`, `SHACL_INCREMENTAL_VALIDATION` in the stacks): a small change takes at most 0.1 s for the dry run and as much for the commit, at every dataset size up to 250,000 triples. Before, it took 1.5 s next to the semantic assets and one model, and 16.3 s at 147,000 triples;
  - `archimate-io` imports the generated large model (10.4 MB, about 63,000 objects) within 5 s, writes it within 3 s, and checks it within 2 s (set in iteration 3, `docs/testing.md`);
  - `model-rdf` maps the large model to its 593,472 triples within 2 s and reads it back within 3 s (set in iteration 4, `docs/testing.md`).
  - the validator runs its eight checks on the large model within 2 s (set in iteration 16, `docs/testing.md`), and the validation read of a model answers within 1 s for a model of Archisurance size and within the hard limit of 10 s at the capacity budget.
  - `packages/exchange` writes the large model in the Open Group Exchange Format within 3 s, validates the file against the XSDs within 10 s, and reads it within 5 s (set in iteration 17, `docs/testing.md`).
- **The budgets of an edit** (the performance plan's decision 3, set in its workset A4 on the numbers of [measurements/performance-drag.md](measurements/performance-drag.md), the smoke stack, and [measurements/performance-preview-baseline.md](measurements/performance-preview-baseline.md), the preview), `pnpm measure:drag` measures them and reports, it does not fail; the flows of `tests/gui/specs/quick-edits.spec.ts` guard the first rule, and the other three have no guard until the phase that meets each of them adds one. Two rules hold at once:
  - **no change on the screen after a release other than the user's own:** a read never moves what the user dropped, resized, or typed, and an edit that failed or whose outcome is not known is shown as the plan's phase B says. Met since issue #69 (performance plan, section 4.3; [ADR-0008](adr/0008-diagram-storage.md));
  - **at most one read after a plain move** (a move, a resize, or a bendpoint drag, with nothing that ARM adds): the view's. Held to from the plan's phase C (issue #71). Measured before it: 7 reads after a plain move, 13 at most, with 55 Trilibre calls beside the write's 6.

  Two are times, which hold on the host of those measurements, on which the preview runs as well; a slower host or a network between the browser and the web adds to them, and a measurement on another host says so:
  - **the screen is settled within 0.5 s of the release** for a view of Archisurance on the smoke stack: the view shown again, and everything the edit causes read. Measured on 2026-11-10: the view shown 0.28 s after the release and everything read after 0.27 s; five drags in a row settled 0.25 s after the last release; on the preview, from the write's start to the end of the view's read, 0.25 s in the median and 0.41 s at the 90th percentile. The time is set for a view of Archisurance. The view of 500 objects has none of its own: the plan's phase D made its redraw cheaper without setting one, and measured it shown again 0.59 s after the release (2026-11-27, the plan's section 4.5); whether it gets one is [#347](https://github.com/SynArch-NL/WebArchi/issues/347). The budget holds for the first write of a session as for every other. That write took 1.04 s on the preview, 0.79 s of it the write, where the writes after it took 0.1 s; issues #76 and #112 removed the cause, the first answer of the app-api's serializer, after which the first edit took 202 ms in the app-api on the smoke stack against a median of 115 ms for the next ones ([measurements/performance-first-edit.md](measurements/performance-first-edit.md));
  - **a pointer move during a drag, with the work it causes wherever that runs, within 4 ms at the 95th percentile** in the view of 500 objects. Met since issue #74 (the plan's phase E): 1.5 ms measured on 2026-11-24, 2.5 ms at most, where it was 11.4 ms on 2026-11-10 (0.4 ms in a view of Archisurance; [measurements/performance-phase-e.md](measurements/performance-phase-e.md)). The engine's tests guard what gives it, not the time.


## 10. Environments

| Stack | Web | App-api | Trilibre | PostgreSQL | Compose |
| --- | --- | --- | --- | --- | --- |
| `webarchi-preview` | 5273 | 3200 | 3010 | not published | `infra/docker/docker-compose.preview.yml` |
| `webarchi-smoke` | 5274 | 3201 | 3011 | not published | `infra/docker/docker-compose.test.yml` |
| `webarchi-production` | 5275, `127.0.0.1` only | not published | not published | not published | `infra/docker/docker-compose.production.yml` |
| `webarchi-demo` | 5276, `127.0.0.1` only | not published | not published | not published | `infra/docker/docker-compose.demo.yml` |

- The ports differ from the Trilibre default (3000), so the stacks can run alongside other local Docker environments. They only listen on `127.0.0.1`, with one exception.
- **PostgreSQL and the CA publish no port** (Trilibre authentication plan, W0; decision 6.5). Each stack runs its own step-ca and a certificate sidecar per process, laid out as if on separate hosts; PostgreSQL runs with TLS. The database is inspected over its local socket (`docker exec -it webarchi-<stack>-healthydata-postgres-1 psql -U onedb -d onedb`); `infra/docker/README.md` describes the PKI.
- **The installation's own values stay out of Git** (the user's request of 2026-11-02; `AGENTS.md`): an installation's DNS names, addresses, accounts, tenant, mailboxes, secrets, and host paths are in no tracked file, commit message, or pull request text. The preview keeps them in the git-ignored files under `.cache/` (`preview-settings` for its DNS name, the proxies in front of its web, and the sites that may show it in a frame, `preview-dns-credentials`, `preview-mail-credentials`, and `preview-notes.md`), the production stack and the demo likewise (`production-settings` and `demo-settings` for their public names and the sites that may show them in a frame, `production-mail-credentials` and `demo-mail-credentials`); documents use placeholders, test data the names of RFC 2606.
- **The preview web on the local network:** the web of `webarchi-preview` listens on all interfaces, so the preview is reachable from other devices on the local network at `https://<preview-name>:5273`, its DNS name (its A record points at this machine; the certificate is publicly trusted, [ADR-0016](adr/0016-end-user-authentication-and-https.md)). The user decided this on 2026-10-15, knowing the risk: the local network is a sufficiently safe environment for the preview. Since the login of iteration 20 was rolled out (2026-11-01), an account is needed ([ADR-0016](adr/0016-end-user-authentication-and-https.md)). Its app-api and Trilibre stay on `127.0.0.1`, and PostgreSQL publishes no port; the browser reaches the app-api only through the web's `/api` proxy. The smoke stack stays on `127.0.0.1` entirely. Whether other devices get through also depends on the host's firewall, which the user manages. **Publication** (the user's decision of 2026-11-02 to make this machine the web host): a reverse proxy on the host becomes the front door for the public name on 443 and passes requests on to `:5273`; the A record then points at the public address, devices on the LAN reach the preview on 443 through the router's hairpin NAT, and the preview is reachable from the internet, with an account required for everything but the sign-in. nginx takes the client's address only from its trusted proxy, `net-web`'s gateway, so that the login limits count every client of its own (`infra/docker/README.md`, "The web", with the remaining risks).
- **Local development servers** (`pnpm dev`: app-api 3202, web 5272) use the Trilibre of the smoke stack, never the one of the preview: development may write test data.
- **The web is served over HTTPS in every stack** ([ADR-0016](adr/0016-end-user-authentication-and-https.md), built in workset 2 of iteration 20): nginx terminates TLS with one configuration everywhere; the smoke stack's certificate comes from its own CA through a sidecar, the preview's is publicly trusted (Let's Encrypt for the preview's DNS name, the DNS-01 challenge delegated to deSEC), and production's publicly trusted certificate is the one of the reverse proxy on its host, which reaches nginx over TLS with a certificate of the stack's own CA (issue #137; `infra/docker/README.md`, "The production stack"). A plain-HTTP request on the TLS port is redirected; `Strict-Transport-Security` is sent for a DNS name only, never for `localhost` or an address. The app-api stays plain HTTP behind nginx inside the same host group, and its publication on `127.0.0.1` is for operators and scripts, which hold no cookie.
- **Own Trilibre and PostgreSQL per stack.** Never share a Trilibre database with another application: SHACL validates the entire graph, so shapes of other applications would apply to WebArchi writes (and vice versa), and the triple limit would be shared.
- **Preview:** manual review and demos, with persistent data. `stack:preview:update` keeps the data; `destroy` and `reset` are only used on explicit request.
- **Smoke:** only for smoke tests and reproducible test scenarios. This stack may be rebuilt and polluted.
- **Production** (issue #137): the public installation, on a host of its own behind a reverse proxy there, with its own data, from `main` only. `pnpm stack:prod:update` builds a clean checkout of `origin/main` and keeps every volume, `pnpm stack:prod:backup` writes a dump of its database first, and `pnpm stack:prod:status` is the health check by exit code; no script resets or deletes its data, it installs no demo data, and it needs no stack lock on its host (`docs/testing.md`, "Production stack"). A development machine runs it only for a test run of the stack itself.
- **Demo** (issue #286): a public demo beside production, on the same host and behind the same reverse proxy, built as the production stack, from `main` only, with the profile `demo` and synthetic data. `pnpm stack:demo:update` keeps its data, `pnpm stack:demo:reset` returns it to a fresh installation without a confirmation, and `pnpm stack:demo:status` is the health check; it has no backup (`docs/testing.md`, "Demo stack").

### Trilibre always follows the current `main`

Principle: every WebArchi environment runs Trilibre at the current `main` of `https://github.com/SynArch-NL/Trilibre`. This applies to preview, smoke, and CI, and to production, which takes Trilibre's `main` at every update.

- **Source.** The stacks do not build Trilibre from a development checkout, which may be on a feature branch, but from a script-managed clone in `.cache/healthydata/` (listed in `.gitignore`). Files in that clone are never edited by hand.
- **Synchronisation.** `scripts/healthydata-sync.mjs` (`pnpm healthydata:sync`) fetches `origin/main` and checks the clone out there, detached, before every `stack:*:up` and `stack:preview:update`; by itself it needs a session of the stack lock where the machine has one (testing.md, "CI"). The preview update therefore also rebuilds the Trilibre API, keeping the PostgreSQL volume.
- **Traceability.** The Trilibre image gets the commit hash as the label `org.opencontainers.image.revision`. The commit summary of every workset names the Trilibre commit used for testing.
- **Check.** `scripts/healthydata-check.mjs` (`pnpm healthydata:check`) compares the revision of the running Trilibre container with `git ls-remote origin refs/heads/main`:
  - the smoke suite stops on a difference;
  - `stack:preview:update` reports a difference;
  - CI checks Trilibre out at `main` and logs the commit.
- **Daily CI run.** A scheduled CI run runs the checks and the smoke suite daily against the latest `main`, the smoke suite whatever the checks concluded. This way a breaking Trilibre change is noticed even without a WebArchi commit, and `main` is checked as merged. A red run opens an issue, which the next green one closes (testing.md, "CI").
- **Copied scripts.** The seven shell scripts that the stacks copy from Trilibre are compared with the synced Trilibre at every start and update of a stack, which stops on a difference (`scripts/lib/healthydata-copies.mjs`).
- **Schema changes.** On every start, a one-off service (`healthydata-schema`) applies the idempotent `sql/OneDB Postgres.sql` of Trilibre `main`. Schema changes therefore also reach a populated preview, without a reset. The service runs `ANALYZE` after the schema, so that the planner statistics are current after every start: until Trilibre pull request #30, the schema's `ALTER COLUMN ... TYPE` cleared those of the value columns on every run, after which every lookup of a stored value scanned all values until the next autoanalyze. Data migrations outside that schema, and a PostgreSQL major upgrade (pinned to 16), are explicit, documented steps. Resetting the preview data is not an option for them.
- **Readiness runs.** Before Trilibre merges a phase of its authentication plan, it asks its consumers to confirm that their suites pass against the phase branch. For that run only, `WEBARCHI_HEALTHYDATA_REF=<branch>` lets the smoke stack, the sync, the check, and the smoke suite's revision step follow that branch (`docs/testing.md`, "Trilibre follows `main`"). Its results are no smoke run of WebArchi's `main`; afterwards `pnpm stack:test:up` returns the smoke stack to `main`. The preview refuses the variable.
- **Exception.** If a new Trilibre `main` breaks WebArchi, a stack may only be pinned temporarily to an earlier commit by explicit decision. The reason and the recovery task are recorded in the commit summary. Recovery happens through a change in WebArchi or a pull request to Trilibre (with approval, see `AGENTS.md`), after which the stack follows `main` again.

## 11. Git, documentation, GUI slices, and CI

### Git and commits

- Always work on the branch of an issue, one per issue from `main`; never directly on `main`. An instruction to pick up an issue counts as the request for its branch (`AGENTS.md`, "Way of working").
- Every workset includes, in the same commit, a `docs/commit-summaries/commit-summary-<iteration-or-topic>.md` ([ADR-0004](adr/0004-commit-summaries-folder.md)) describing:
  - scope;
  - main changes;
  - affected Archi sources;
  - validation, including checks that were not performed and the Trilibre commit used;
  - limitations and follow-up work.
- Changes to Trilibre only after explicit approval, through a separate branch and a pull request to `main` (details in `AGENTS.md`).
- Every pull request gets an independent review before it is marked ready or put forward for merging, also when it is small and also when a background agent built it (adopted from Trilibre's pull request #49, 2026-10-28); only a correction needs none (`AGENTS.md`, "Pull request review"), and any other documentation change gets the lighter form. Reviewer agents each take one lens (correctness and edge cases; security; tests and documentation, with the agreements), and a second agent tries to refute every finding before anything is changed for it. The agent's review is by Claude, on the draft, posted as a comment review with one inline comment per finding (file, line, failure scenario), a finding outside the diff in the review body and answered in a comment on the pull request; every finding, the agent's own or the external reviewer's, gets a reply in its thread with the commit and what changed, or why it stays, and its thread is then resolved, fixed or not. After `gh pr ready` the agent waits for the external review of the head commit and handles its open findings the same way; a round of fixes starts by moving the pull request back to draft, and it is marked ready again after the last commit. Only then does it enable auto-merge on its own pull requests with base `main` and report the pull request ready; GitHub merges once the required checks `CI result` and `Reviewer` are green and, for a change to a file that `.github/CODEOWNERS` names, the user has approved as code owner (#592). The agent never approves and never merges by itself; what the external reviewer writes is input to weigh (decided by the user, 2026-11-05). Fixes go in a separate commit with a review-fixes commit summary that names the review and its outcome, or are listed there with the reason they were not fixed; a review without findings gets a review summary of its own. Details in `AGENTS.md`.

### Progress and resuming

- GitHub issues show what has to be done and where it stands, with a milestone per iteration or plan (`AGENTS.md`, "Way of working" and "Work and decisions").
- Work can be resumed after any interruption (for example when credits run out) from the pushed branch and the exact next step, posted as a comment on the issue.
- Resuming starts with `gh issue list --label in-progress`, that comment, and `git status`; half-finished work is completed or reverted first.

### Decisions

The [ADR index](adr/README.md) is the one entry point for decisions. A decision that touches the architecture, a contract, security, or the long-term direction is recorded as an ADR in `docs/adr/` (light MADR format), with context, options, decision, and consequences. Any other decision is a row in the second table of the index, with a link to where it is worked out.

### GUI slices

Visible GUI is worked out per screen or screen part as a vertical slice, in this order:

1. **Screen intent:** audience, purpose, primary actions, what the screen deliberately does not do, and the Archi reference behaviour (source classes) with the deliberate deviations.
2. **Information architecture:** what is visible initially and what loads lazily, filters and grouping, and the loading, empty, error, and blocked states.
3. **Contract matrix:** per need, the existing or new app-api contract, validation and error paths, audit/provenance, and the performance expectation.
4. **App-api slice:** missing contracts, with tests and the relevant smoke test.
5. **Mock/fixture slice:** realistic states in the same response shape as the app-api (MSW).
6. **GUI slice:** view model, components, the states from step 2, and the visual check against the Archi reference.
7. **Validation and commit summary.**

Mutation buttons only appear once an app-api contract exists for them. React components contain no domain computations.

Examples of suitable slices: `model-tree`, `properties-panel`, `view-render-readonly`, `view-move-resize`, `palette`, `relationship-create`, `viewpoint-filter`, `import-archimate`, `export-archimate`. Too large for a slice: "build the diagram editor".

### CI and contracts

- **CI jobs** (`.github/workflows/ci.yml`):
  - `changes`: classifies the changed files; a pull request against `main` that changes documentation only (`docs/**` and Markdown in the root) skips the two jobs below, and this job runs the documents' check (`pnpm docs:check`) for it instead;
  - `checks`: checkout with the Archi submodule, install, generator check (`pnpm generate:check`, which also covers the generated Trilibre client), typecheck, lint, formatting, the documents' check (`pnpm docs:check`), architecture rules (depcruise), unit tests, performance tests, build, and the comparison with Archi's images (`pnpm compare:archi`), of which it keeps the images of the views that failed as an artifact;
  - `integration-smoke`: check Trilibre out at `main` (with a token per run from the secrets `HD_READ_APP_ID` and `HD_READ_APP_KEY`), start the smoke stack, run the smoke suite and the GUI tests, and keep `test-results/` as an artifact. The smoke suite includes the Trilibre contract check;
  - `CI result`: the collecting job, and the one check of this workflow that `main` requires; the other required check, `Reviewer`, is no job of it (`AGENTS.md`, "Reviews on the pull request"). It fails on a draft, and when a job it needs failed, was cancelled, or was skipped, but for the skips of a documentation-only pull request and the audit's on a pull request (`scripts/lib/ci-workflow.test.mjs` runs its judgement, runs the script that decides "documentation only", and lists the project's steps of the workflow with every `if:`, `with:`, `env:`, and forgiven command);
  - `dependency-audit`: `pnpm audit:dependencies` in the daily run and a run by hand; an advisory against a production dependency fails it from `moderate`, those against development dependencies are reported. `pnpm images:check` in the same job fails when a base image of the stacks is behind and the last update was four weeks ago or longer;
  - `contributor-agreement`: whether the author of a pull request signed the contributor licence agreement ([ADR-0024](adr/0024-contributor-licence-agreement.md)), also for documentation only; the owner and bots do not sign;
  - `announce-daily-run`: after the daily run alone, opens an issue when it is red and closes it when it is green again; the only job that may write, and that issues only (testing.md, "CI");
  - the jobs run on a pull request when it is opened, reopened, or marked ready, and by hand, not on pushes: the local runs before a pull request cover a push (testing.md, "CI"), and a run on GitHub adds a build from scratch on Linux, Trilibre `main` at the moment of the merge, and the evidence on the pull request (iteration 11, issue #154);
  - a scheduled daily run of every job (§10), which also checks `main` as merged;
  - the jobs run on the repository's configured runner, `announce-daily-run` on a GitHub-hosted one; `checks` and `integration-smoke` take the repository's stack lock, and `integration-smoke` shares the smoke stack with local runs (testing.md, "CI").
- **OpenAPI:** the app-api publishes an OpenAPI contract, so contract changes are visible in the diff. The typed client of the app-api (`packages/app-api-client`) is generated from it (`pnpm generate:app-api-client`, checked by `pnpm generate:check`). The web's mocks are made, not derived: the MSW handlers are written by hand and answer from fixtures recorded from the smoke stack (`scripts/record-web-fixtures.mjs`) or written by hand, both typed by the generated client, so that a contract change they no longer fit fails the typecheck (testing.md).

## 12. Open decisions

Open decisions are GitHub issues with the label `waiting-for-user`, with the options and the advice. The outcome of every decision is recorded through the [ADR index](adr/README.md), which keeps the letters used in these agreements and in the development plan (A to E, G to L, NS, and R). F, the product name ([#81](https://github.com/SynArch-NL/WebArchi/issues/81)), and S, Sketch and Canvas ([#86](https://github.com/SynArch-NL/WebArchi/issues/86)), are still open.

## 13. Iterations

- **Iteration 0, repository setup:** done, see `docs/commit-summaries/commit-summary-iteration00-repo-setup.md`.
- **Iteration 1, development plan:** done: the analysis of the Archi codebase ([archi-analysis.md](archi-analysis.md)), the development plan ([development-plan.md](development-plan.md)), and the switch to English for all repository documentation.

The iterations from 2 onwards are in [development-plan.md](development-plan.md), with the milestones and the acceptance criteria; open decisions are issues (§12). The plan is updated at the end of every iteration. Where each iteration stands is in its [milestone](https://github.com/SynArch-NL/WebArchi/milestones) on GitHub, which the roadmap of the [README](../README.md#roadmap) links.

## 14. Prompts

A new iteration needs only a short prompt, because the plan, `AGENTS.md`, and these agreements carry the context:

```text
Start iteration <N>: the issues of its milestone, according to docs/development-plan.md. Decisions: <decisions taken, if any>.
```

Resuming after an interruption:

```text
Resume WebArchi: gh issue list --label in-progress, the last comment on that issue, and git status; then continue.
```

A focused feature outside the plan:

```text
Work in the developer's own checkout of WebArchi. Follow `AGENTS.md`, `docs/development-agreements.md`, and `docs/technology-choices.md`.

Develop data-first: semantic assets/contracts -> app-api/business objects/process actions -> tests -> GUI slice.
Trilibre stays generic and runs at the current `main`; the app-api talks to storage only through the Trilibre API
and exposes no generic OneDB proxy. The web app holds no truth of its own about relationship rules, validation, or deletion impact.
`archi-master/` is a read-only reference; name the Archi source classes of every ported part.

Feature: [DESCRIBE FEATURE]
Archi reference: [SOURCE CLASSES / BEHAVIOUR]
Scope: [SEMANTICS / API / WEB / TESTS / DOCS]
Acceptance criteria: [CRITERIA, including round trip where relevant]
Out of scope: [DO NOT DO]

Analyse the relevant code, implement according to existing patterns, add suitable tests, run at least typecheck,
lint, and unit tests (plus the relevant smoke test), and report changed files and checks.
```
