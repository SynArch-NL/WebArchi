# Architecture decision records (ADRs)

This index is the one entry point for decisions ("Work and decisions" in `AGENTS.md`). A decision that touches the architecture, a contract, security, or the long-term direction gets its own file `NNNN-<topic>.md` in this folder. The format follows a light variant of MADR. A decision is not rewritten: a revision is a new ADR that supersedes the old one. Any other decision is a row in the second table below. Open decisions are [issues with the label `waiting-for-user`](https://github.com/SynArch-NL/WebArchi/issues?q=is%3Aissue+is%3Aopen+label%3Awaiting-for-user).

A letter is the letter of a decision in the development plan and the development agreements.

## Architecture decision records

| ADR | Decision | Status |
| --- | --- | --- |
| [0001](0001-archi-source-as-submodule.md) | Archi source code as a git submodule at a fixed upstream commit (decision J) | Accepted |
| [0002](0002-pnpm-workspaces.md) | pnpm workspaces as package manager (decision L) | Accepted |
| [0003](0003-relationship-rules-as-data.md) | Relationship rules as data, enforced in the app-api (decision D) | Accepted |
| [0004](0004-commit-summaries-folder.md) | Commit summaries in `docs/commit-summaries/` (decision I) | Accepted |
| [0005](0005-rdf-namespaces.md) | RDF namespaces: own vocabularies under `https://synarch.nl/ns/`, aligned to `purl.org/archimate` (decision NS) | Accepted |
| [0006](0006-metamodel-in-rdf.md) | The ArchiMate metamodel in RDF: naming, rules as data, and structural shapes | Accepted |
| [0007](0007-rdf-mapping-of-models.md) | The RDF mapping of models: IRIs with model scope, generated predicates, explicit order, SVG images as text and other images as `xsd:hexBinary` (decision K) | Accepted |
| [0008](0008-diagram-storage.md) | Diagram storage as triples (decision A) | Accepted |
| [0009](0009-current-state-with-provenance.md) | Current state with provenance, no history in the dataset (decision B) | Accepted |
| [0010](0010-models-per-dataset.md) | Several models per dataset, within a capacity budget (decision E) | Accepted |
| [0011](0011-read-models-over-healthydata.md) | Read models over HealthyData: routes under the model, a bounded query plan per route without a cache, and the model tree as Archi orders and labels it | Accepted |
| [0012](0012-diagram-engine.md) | The diagram engine: an own SVG engine on the notation package (decision C) | Accepted |
| [0013](0013-ui-language.md) | The language of the user interface: English, with an i18n structure (decision G) | Accepted |
| [0014](0014-operations-api.md) | The operations API: one route, versions per object, the last change per model, and undo by inverse operations | Accepted |
| [0015](0015-access-to-healthydata.md) | Access to HealthyData: one client per caller with the least scopes, the actor as `x-on-behalf-of`, the secrets per stack, and the certificates | Accepted |
| [0016](0016-end-user-authentication-and-https.md) | End-user authentication, authorization, and HTTPS: local accounts, levels and roles as grants, stateless sessions, and TLS for the web (decision H) | Accepted |
| [0017](0017-email-login-and-one-time-codes.md) | The e-mail address as the login, its verification, and one-time codes by mail (iteration 20c) | Accepted |
| [0018](0018-production-stack.md) | The production stack behind the host's reverse proxy: the web alone published, with a certificate of the stack's own CA, the gateway trusted for the client's address, no client for test scripts, and nothing that removes its data (issue #137) | Accepted |
| [0019](0019-model-event-streams.md) | An event stream per open model: Server-Sent Events from the app-api's memory that name what changed, never content; the tab that made a change names its stream and is not told; ended when the model or the access to it goes (issue #145) | Accepted |
| [0020](0020-touch-shell.md) | A touch shell beside the classic one, in the same web app: the view on the whole screen, one picker for existing and new objects, a live switch that keeps the open model's state, React with React Aria Components, and the touch gestures in the engine (issue #83) | Accepted |

## Other decisions

Decisions without an ADR of their own, and the decision sections of plans. A number is one of the document that the row names.

| Decision | Outcome | Worked out in |
| --- | --- | --- |
| R: who makes the kitchen sink reference model | Hybrid: written by the agent as an `.archimate` file, opened, checked, and saved again by the user in Archi 5.x desktop (2026-10-06) | [Development plan, iteration 3](../development-plan.md#iteration-3-archimate-importexport-and-reference-models) |
| The pixel tolerance of the views | 10% of a view's drawing, the sketch view left out until iteration 19 (2026-10-11) | [measurements/iteration08-archi-images.md](../measurements/iteration08-archi-images.md) |
| Legends, and a connection's start inside its source | Legends deferred to a later iteration; the start of a connection whose bendpoint lies inside its source follows Archi 5.10 (2026-10-11) | [Development plan, iteration 8](../development-plan.md#iteration-8-complete-view-rendering-milestone-m1) |
| The choices of iteration 9 | The demo model is installed only when it is missing; elements are duplicated and models created and deleted too; a conflict concerns the same object; the last change (who, when, which operation) is recorded per model (2026-10-11) | [Development plan, iteration 9](../development-plan.md#iteration-9-model-edits-api), [ADR-0014](0014-operations-api.md) |
| The time to open a view | A view of 500 objects opens within 2 s: met with HealthyData's pages of up to 1000 subjects, accepted by the user (2026-10-11) | [measurements/iteration08-view-open.md](../measurements/iteration08-view-open.md) |
| The mutation budget | Below 1 s is met by operations on one object; writes that add many triples (a duplicate of a view, the restore of a large delete) stay above it for now, accepted by the user (2026-10-12) | [measurements/iteration09-mutations.md](../measurements/iteration09-mutations.md) |
| The choices of iteration 14 | A paste of a whole view may stay over the mutation budget, as the duplicate of a view does; `elkjs` 0.12.0 is added for Generate View; Paste Special keeps its question; Whole Word applies to Replace too (2026-10-16) | [measurements/iteration14-mutations.md](../measurements/iteration14-mutations.md), [development plan, iteration 14](../development-plan.md#iteration-14-copy-paste-generate-view-and-find-milestone-m2) |
| The XSDs of the Open Exchange Format | Copied from Archi's plug-in `org.opengroup.archimate.xmlexchange` and redistributed under its MIT licence, which names The Open Group as a copyright holder; no separate permission is asked (2026-10-18) | [THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md), [commit summary](../commit-summaries/commit-summary-iteration17-xsd-licence.md) |
| The import of a model into a model | May stay over the import budget, as the other large writes of a transaction do (2026-10-18) | [measurements/iteration17-exchange.md](../measurements/iteration17-exchange.md) |
| The choices of iteration 17 | Where the formats live, the export and import routes, the CSV import, and templates as models: the refinement's defaults, until the user decides otherwise | [Development plan, iteration 17](../development-plan.md#iteration-17-exchange) |
| When CI runs on a pull request | When it is opened, reopened, or marked ready for review, not on a push to its branch; a draft runs nothing but `CI result`, which is red for it, and a push to a ready pull request waits for its next marking as ready (2026-11-20, the user; #154) | [testing.md, "CI"](../testing.md#ci) |
| A second shell | Possible on the app-api, after HealthyData's security worksets and end-user authentication; the client side of editing is shared through `packages/editing`, framework-independent (2026-10-28). Decided as the touch shell of [ADR-0020](0020-touch-shell.md) (2026-11-22) | [Commit summary](../commit-summaries/commit-summary-editing-package.md), [touch-shell-plan.md](../touch-shell-plan.md) |
| `undici` of the HealthyData client | Stays on major 7 while the repository runs Node 24, whose `fetch` bundles undici 7 and refuses an Agent of undici 8 ("invalid onRequestStart method"); undici 7 is supported until 2028-04-30, the end of Node 24. It moves to 8 together with Node 26, which bundles undici 8 (#91) (2026-11-19, #143) | [Commit summary](../commit-summaries/commit-summary-undici-stays-on-7.md), [healthydata-authentication-plan.md, W5](../healthydata-authentication-plan.md#w5-healthydata-mtls-both-stacks-client-package-app-api-installer-test-scripts-hd-phase-1b), `packages/healthydata-client/src/client-certificate.ts` |
| TypeScript 7 | The repository stays on TypeScript 6.0 until the tools that read the compiler's API (typescript-eslint, dependency-cruiser, `@hey-api/openapi-ts`) support a TypeScript 7, which is expected with 7.1 (2026-11-20, #140; the move is #163) | [Commit summary](../commit-summaries/commit-summary-typescript-7-waits.md) |
| A user's display name | Mandatory beside the address, and stored as one line with a visible character: every run of white space and control characters becomes one space, the controls of the direction of text are left out, and a name without a visible character is refused, or replaced by the address when single sign-on provisions the user. A mail therefore addresses every user by a name and needs no word in its place (2026-11-21, the user; #168) | [Commit summary](../commit-summaries/commit-summary-display-name-one-line.md), `apps/app-api/src/access/display-name.ts` |
| The mail with a one-time code | Dutch, as a letter to the user by the display name, with its English translation below it in the same mail and a Dutch subject, while the interface stays English ([ADR-0013](0013-ui-language.md)): the users of the installation are Dutch, and the mail is the one text that reaches them outside the interface. A language per user or installation comes with a second language of the interface. The mail has one text for its two uses, the requested code and the verification of an address at a password sign-in, for now: an account exists only once an admin has registered its address, and an address that is no user's gets no mail (2026-11-21, the user; #165, #167) | Commit summaries [of the text](../commit-summaries/commit-summary-code-mail-text.md) and [of the address and the one text](../commit-summaries/commit-summary-code-mail-text-address.md), `apps/app-api/src/access/codes.ts` |
| The choices of each iteration's refinement | Recorded per iteration, under "Refinement" | [Development plan, §4](../development-plan.md#4-iterations) |
| Language and tools | The rationale per choice | [technology-choices.md](../technology-choices.md) |
| `performance-plan.md`, decisions 1 to 11 | Reads and edits on the screen, the budgets of an edit, the kept role, and the order of the worksets (2026-11-06 and 2026-11-07; the fifth, no answer that carries what it changed, on 2026-11-11) | [performance-plan.md, §6](../performance-plan.md#6-decisions-the-user-2026-11-06-the-tenth-and-eleventh-on-2026-11-07) |
| `touch-shell-plan.md`, decisions 1 to 17 | The touch shell's purpose and the user's answers, the origin and the framework of [ADR-0020](0020-touch-shell.md), and the agent's choices of what the switch keeps, the first shell per browser, one sign-in screen, the gestures' thresholds, no new contract, and the picker on a double tap (2026-11-22, issue #83); the touch shell's name in the interface, Modern UI, and its place as the first shell of every browser that remembers none (the user, 2026-11-25, issue #179); back that first cancels what is under way on the screen (the user, 2026-11-26, issue #220) | [touch-shell-plan.md, §5](../touch-shell-plan.md#5-decisions) |
| `end-user-authentication-plan.md`, decisions 5.1 to 5.20 | The users, sessions, levels and roles, and HTTPS of iteration 20 (2026-10-30), with [ADR-0016](0016-end-user-authentication-and-https.md) | [end-user-authentication-plan.md, §5](../end-user-authentication-plan.md#5-decisions) |
| `end-user-authentication-plan.md`, decisions 10.1 to 10.13 | Single sign-on with Microsoft Entra ID as the provider, the local login kept beside it, an unknown identity refused until an admin links it, the levels WebArchi's (2026-11-12, the user; issue #99), with the agent's choices of the identity's key, the kept attempts, the discovery address, the mock provider, and an admin's deliberate link to an admin account (10.13, which narrows ADR-0016's "never to an admin" to the automatic paths) | [end-user-authentication-plan.md, §10.4](../end-user-authentication-plan.md#104-decisions) |
| `end-user-authentication-plan.md`, decisions 9.1 to 9.12 | The e-mail address as the login, its verification, and codes by mail (2026-11-02), with [ADR-0017](0017-email-login-and-one-time-codes.md) | [end-user-authentication-plan.md, §9.4](../end-user-authentication-plan.md#94-decisions) |
| `healthydata-authentication-plan.md`, decisions 6.1 to 6.7 | The clients and scopes of HealthyData's authentication, the actor, and the preview's secrets, with [ADR-0015](0015-access-to-healthydata.md) | [healthydata-authentication-plan.md, §6](../healthydata-authentication-plan.md#6-decisions) |
| An image larger than its object | Scaled down to fit in the object, with its proportions, in the nine positions; Archi draws it at its own size and clips it. Fill keeps Archi's cover, and the model's data does not change (the user, 2026-11-25, issue #215) | [commit summary](../commit-summaries/commit-summary-215-image-fits-object.md) |
| The GUI flows' export check | Checks the export in the test with the first step of the app-api's import, the reading and Archi's model checker, without importing it into HealthyData: whether an edited model's export imports again is the API's question, which the operations smoke of the stack smoke suite answers by importing five of its exports of edited models again. The user accepts the risk that an edit made only through the interface, whose export the operations smoke's edits do not cover and HealthyData would refuse, is not caught by the GUI suite (the user, 2026-11-27, issue #235) | [testing.md, "GUI tests"](../testing.md#gui-tests), [commit summary](../commit-summaries/commit-summary-235-gui-export-check.md) |
| A read that its client closes (performance plan F3) | Not built: a read whose client closes it goes on with its HealthyData calls. Since phase C the quick edits close no read, and across the drag and view measurements and three GUI flows the change saved 84 of 28,487 calls (0.3 %), which did not pay for the rule it asks of every lookup that requests share (the user, 2026-11-28, issue #247) | [performance-plan.md, §4.7](../performance-plan.md#47-phase-f-the-app-api-and-the-transport) |
| Compression beside text that a request reflects (BREACH) | The answers that render text of the request beside a model's content go out uncompressed: the app-api marks the label previews, and the Open Exchange export with the query's metadata or language, with `Content-Encoding: identity`, which nginx leaves as it is; every other answer stays compressed as F6 made it. Of the three options, the user chose this one over leaving the export always uncompressed and over accepting the risk (the user, 2026-11-28, issue #252) | [infra/docker/README.md, "The web"](../../infra/docker/README.md#the-web), [commit summary](../commit-summaries/commit-summary-252-breach-uncompressed.md) |
| A drag and a move of the view in Modern UI on the view of 500 objects | Accepted as measured: with the CPU slowed down four times, a drag takes 12.8 to 14.1 ms per frame at the median and 20 to 26 ms at the 95th percentile, and a move of the view 15.5 to 18.5 ms at the 95th percentile, above the budget of a frame (16 ms) at the 95th percentile on the tablet. Both lose their time to the paint of the whole view in every frame; neither is changed for it, and the issue that would have taken them up is closed (the user, 2026-11-30, issue #268). The pinch, far above the budget, is taken up (#267) | [iteration23-touch-gestures.md](../measurements/iteration23-touch-gestures.md#against-the-budget) |

## Template

```md
# NNNN. <Title>

- Status: Proposed | Accepted | Superseded by NNNN
- Date: YYYY-MM-DD

## Context

## Options

## Decision

## Consequences
```
