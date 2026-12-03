# Commit summary: AGENTS.md and the agreements say what the code does, and name the check behind each rule (#309)

## Scope

Issue #309, a medium finding of the quality review 2026-12 (#333). Statements in the binding documents that the code contradicted: that dependency-cruiser enforces every documented boundary (about half had a rule; the four shared files of the web that import the classic library's stylesheet broke one), that the app-api has one identity helper and no service slices IRIs (at least eight places did, `models/deletion.ts` had a second IRI parser, the metadata IRI was built by hand six times, and a third package built an actor IRI), §7's statuses, knip in use, a port of draw2d, golden images as a test layer, GET routes without computation, SMTP as the only mail transport, two Docker environments, an app-api without sessions, two of the four CI jobs, mocks derived from the contract, pages of 100, regular expressions deferred, and six read routes without a row in ADR-0011 or a call-count test. Each statement is now true or gone, and the rules that the issue names cite their check.

The branch is `docs/309-rules-say-what-code-does` from `main` at `ce52d8d`.

## Changes

### The identity of a resource in two modules

- **`packages/model-rdf/src/iris.ts`:** `refOf` (the kind and Archi ID of an IRI, which `models/deletion.ts` parsed a second time) with `archiIdOf` on it, `isIriOfKind` (a folder, a view), `archiIdOwnerOf` (the nearest IRI with an Archi ID, for the owner of a bendpoint or property), `ownedIri`, `metadataIri`, `propertyIri`, `isPropertyOf`, and `modelOfImage` (the model of an image IRI). The mapping builds its owned IRIs with `ownedIri` too.
- **`packages/core/src/access.ts`:** `grantIdOf` (from `access/grant-triples.ts`), `identityIndexOf` (the number of a user's external identity, from `access/store.ts`), and `installationActorIri` (from `packages/semantic-install/src/demo-model.ts`, which re-exports it), beside the system actor.
- **`apps/app-api/src`:** every place that sliced or built an IRI by hand now calls them: `models/deletion.ts`, `models/operations.ts` (the metadata four times, the properties of an owner), `models/reader.ts` (the metadata twice, the folder and view checks, the owner of a component's parts), `models/templates.ts` (the model of a thumbnail), `access/grant-triples.ts`, and `access/store.ts`. The lint rule below, run on the app-api of `main`, found 17 hits in these 6 files, and the 3 slices of something else.
- **The lint rule** (`eslint.config.mjs`, `no-restricted-syntax` for `apps/app-api/src/**/*.ts`): refuses a template or string literal that builds an IRI segment of a model or of the access data (`/metadata`, `/property/`, `/view/`, `model/`, `access/`, and the other kinds and lists), `x.slice(prefix.length)`, and `split`, `indexOf`, or `lastIndexOf` on a text that starts with `/`. The allow-list is a disable comment with its reason where the slice is of something else: a line of the session key file (`access/session-token.ts`), an address range with its prefix length (`config.ts`), and a datatype's IRI to HealthyData's `xsd:` token (`models/model-store.ts`, a term of a vocabulary).
- **No change of behaviour** on any IRI that the mapping writes. On IRIs that it never writes, two helpers now agree with `archiIdOf`: `refOf` gives nothing for an empty or badly encoded Archi ID, where the parser of `deletion.ts` gave an empty ID or threw; and the folder check of the reader no longer takes a property of a folder for a folder, which no container is.

### The rules of dependency-cruiser

- **`healthydata-client-server-side-only`** replaces `web-not-to-healthydata`: only the app-api, the semantic installation, the scripts, and the tests import `packages/healthydata-client`.
- **`shared-web-not-to-shells`:** the shared folders of `apps/web/src` (all but `workbench/`, `library/`, `admin/`, `touch/`, and `App.tsx`) import neither shell, style files included. It refused the four shared files that imported `library/ModelLibrary.module.css` (`session/LoginScreen.tsx`, `users/usersScreen.tsx`, `users/AttemptsPanel.tsx`, `users/IdentitiesDialog.tsx`).
- **`apps/web/src/Screen.module.css`** (new) holds what those files use, which the library and the administration of users share: the brand, the panel and its title row, the tables with their narrow-screen form, the links, states, errors, actions, and the visually hidden text. `library/ModelLibrary.module.css` keeps the library's own layout; `library/ModelLibrary.tsx` and `admin/AdminUsers.tsx` take the shared classes from the new module. No visible change: the two files hold the same 108 declarations under the same selectors and media query as the one before (compared with PostCSS), and no class of one module adds to a rule of the other.

### The documents

- **`AGENTS.md`** (outside the shared block): the GET rule as the code has it (below); codes mailed through SMTP or Microsoft Graph (ADR-0017); four Docker stacks, two of them local; the comparison with Archi's images (`pnpm compare:archi`, by hand) and Archi's reference images in place of golden images.
- **`docs/development-agreements.md`:**
  - §1 and §2: the GET rule; the shared packages' boundaries with their checks (the client rule; the isomorphic packages compile without the DOM library and Node's types, so the typecheck refuses `fetch` and the DOM, tried with a probe file in `packages/core`); pages of at most 1000 subjects; the call counts of the unit tests. The sentence on "later OpenID Connect" is issue #292's and stays.
  - §5: the client rule and the shared folders' rule; knip not installed (#92); `notation` as Archi's figures ported and draw2d's behaviour rebuilt.
  - §6: the two identity modules and the lint rule, with its test.
  - §7: 409 also for a taken unique value (`ObjectExists`, `EmailTaken`, `IdentityTaken`), 422 `ExportInvalid`, 429 also for code requests, the provider's sign-ins, and event streams (`TooManyStreams`), 503 for storage, the metamodel, mail (`MailUnavailable`), and `NoUsers`, and the write statuses beyond the import. The codes are unchanged.
  - §9: the GUI layer as it runs, with `pnpm compare:archi` by hand and #293 for a comparison in CI; Archi's reference images among what is updated only deliberately.
  - §11: the four CI jobs of `.github/workflows/ci.yml` (`changes`, `checks` with the performance tests, `integration-smoke`, `CI result`), when they run, and the stack lock; the generated app-api client, and the web's mocks as they are made: handlers written by hand, answering from recorded or hand-written fixtures typed by the client.
- **`README.md`:** what dependency-cruiser checks, and that the rest of the boundary table is kept by review.
- **ADR-0011:** the GET rule as quoted; regular expressions in RE2's syntax with `re2js` since iteration 7, in place of "deferred"; rows with their bounds for the six read routes added after the table (`/views/:viewId/image`, `/views/:viewId/label-preview`, `/tree/:folderId/label-preview`, `/images`, `/profiles`, `/property-key-usage`); the view's row as the code reads since the performance plan's F5 (#248): 3 calls, one per further level, and one per level that refers to something new, and up to 9 more with label expressions, where it said 4 and 8; the export of a template beside the model's; and a section on the image of a view, a GET that draws on demand, which no document argued.
- **`docs/technology-choices.md`:** one row for `re2js` (the rest of that document is issue #105).
- **`docs/testing.md`:** the architecture rules as configured, and the test of the rules.
- **`apps/app-api/src/app.ts`:** the comment on CORS no longer says that the app-api has no sessions.

### The GET rule, for the owner to decide

Proposed in `AGENTS.md`, the agreements §2 (summarised in §1), and quoted in ADR-0011: GET routes write nothing, but for the return from the sign-in provider, which OpenID Connect makes a GET and which may make the user it signs in; opening and navigating produce GETs that only read, each within its bound of ADR-0011; the export of a model or template, the validation, and the image of a view compute on demand, each argued in ADR-0011 with its bound, and a client asks for them when the user does. No route changed.

## Archi sources

None ported.

## Tests

- `packages/model-rdf/test/iris.test.ts` (new): the kind and Archi ID of every kind's IRI and nothing for the model, another model, an owned object, an image, or a bad segment; the owner of owned objects; the metadata, property, and image IRIs equal to those the mapping writes; a model's own properties told from others; the model of an image.
- `packages/core/test/access.test.ts`: a grant ID back from its IRI; an identity's number without a sign or leading zero; the installation's actor.
- `scripts/lib/architecture-rules.test.mjs` (new): dependency-cruiser with the repository's rules on files laid out as in the repository (the client from the web, `core`, and `editing` refused; from the app-api, the installation, the scripts, and the tests allowed; a shared folder's import of a shell's script or stylesheet refused, the app's and the shells' own allowed), and the lint rule of `eslint.config.mjs` for the app-api on eleven hand-built or sliced IRIs and six texts that are no IRIs. With the two configuration files as on `main`, all four tests fail; restored, they pass.
- `apps/app-api/test/read-bounds.test.ts` (new), in the style of `reader.test.ts`: the HealthyData calls of the six routes against their rows, with and without images, specializations, properties, and expressions (the most a component's label preview adds is 9, reached on Archisurance).
- The existing tests pass unchanged.

## Validation

- Targeted: `pnpm vitest run` on `apps/app-api`, `packages/model-rdf`, `packages/core/test/access.test.ts`, and `packages/semantic-install`: 96 files, 1033 tests passed; the new test files passed; `pnpm depcruise` refused the four imports before the stylesheet moved, and passes after; `pnpm --filter @webarchi/web build` passed.
- `pnpm check` passed: the generator check, typecheck, lint, formatting, the architecture rules, 3405 unit tests with 2 skipped (290 files), and the 20 performance tests.
- On a fresh smoke stack with HealthyData at `main` `f6071c6` (`pnpm healthydata:check` confirmed it): `pnpm smoke:integration` passed, 156 of 156 steps, among them the read smoke's call bounds of ADR-0011 and its fingerprint of the navigation. The GUI flows `tree.spec.ts`, `editing.spec.ts`, `templates.spec.ts`, `session.spec.ts`, and `admin-users.spec.ts` passed (29 tests): the sign-in screen, the users' administration, and the library after the stylesheet's move.
- Not run: the other GUI flows, which CI runs on the pull request; no screenshot was compared, as the stylesheets were compared declaration by declaration instead.

## Known limitations and follow-up

- The rules that the issue names now cite their checks. The other rules of the agreements were not reviewed for a check of their own; the issue asks for none.
- The lint rule refuses the forms that the app-api used; an IRI built from a variable that holds a segment, such as `` `${owner}/${segment}` ``, passes it.
- No tool refuses an HTTP call to HealthyData written by hand outside the app-api, as with `fetch` in the web app or the diagram engine; the client rule and the isomorphic packages' typecheck cover the rest. A lint rule against `fetch(` in the web app outside one module is issue #318, among the checks of issue #332.
- The diagram engine still reads as a spike in `technology-choices.md`, `archi-analysis.md`, and the `diagram` package's description: issue #105.
- The owner decides the wording of the GET rule on this pull request (the issue's last acceptance criterion); another wording changes `AGENTS.md`, the agreements §1 and §2, and ADR-0011's quote of it.
