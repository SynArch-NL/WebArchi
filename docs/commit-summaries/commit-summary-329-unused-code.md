# Commit summary: code, exports, and dependencies that nothing uses are removed (#329)

## Scope

Issue #329 of the quality review of 2026-12: the code that nothing uses, the provisions without a consumer, and the dependencies declared without a use. The owner answered on 2026-12-06 that no installation holds data or volumes of before the migrations any more, so the code that serves only such installations goes too. Branch `chore/329-unused-code-removed` from `main` at `18a94b7`.

The issue's lists were made at `1d6aafd`, so they were measured again first: every export of the sources (tests, generated files, and configuration left out) was looked up with the TypeScript language service, a re-export or an import counting as no use; and the classes of the CSS modules were looked up in the files that import them. A test that alone keeps an export alive counted as no use.

## Changes

- **Provisions without a consumer:**
  - **The two access requirements that no route declares** (`requirement.ts`): `{ level: 'model-admin' }` and `{ template: 'manage' }` are gone from the type, the authorization (`authorization.ts`), and the oracle of the smoke suite's matrix (`scripts/lib/access-expectations.mjs`), which now refuses them as unknown declarations, as it refuses any other; the plan's list of declarations follows.
  - **The pinch's option that only tests set** (`pinchTransformFrom` of the diagram engine's `TouchOptions`, with its guard against a missing value): the engine takes `PINCH_TRANSFORM_FROM` alone. `packages/diagram/test/frames.test.ts` mounts a view of exactly that many objects for the pinches that show their view by a transform (the added objects lie inside the drawing of the four, so its bounds stay), and the view of four for the one that is set in every frame; the test of the guard is gone with it.
- **Code for installations of before the migrations:**
  - **The username paths of before the e-mail login** (`bootstrap.ts`): the bootstrap admin is the user of `WEBARCHI_BOOTSTRAP_ADMIN_EMAIL` only. No search for a user named `admin` at every start, no giving the address to such a user, and no break-glass refusal for an admin without an address. The store loses `userByUsername` and `setVerifiedEmail`, which only that path used. The username stays as data in the user contract.
  - **The finished one-time migrations of `scripts/stack.mjs`:** the check before every start that a PostgreSQL volume has the database roles of W6 (`requireDatabaseRoles`, with `missingForRoles`, `parseHbaFile`, and `readMissingForRoles` of `scripts/lib/healthydata-database.mjs`), and the note about the preview's secrets file of before W5d (`formerPreviewSecretsFile`). The README's one-time steps of W6 for an existing volume go with them; its commit summary keeps them.
  - **The checker of the switch to `TLS_CLIENT_CERT=required`** (`pnpm healthydata:certificates`, `scripts/healthydata-certificates.mjs`, `scripts/lib/certificate-switch.mjs` with its test), a switch that every compose file has made. `scripts/lib/healthydata-certificates.mjs` stays: the smoke suite uses it.
  - **The refusals of the variables removed in W5d:** the app-api no longer refuses `HEALTHYDATA_CLIENT_ID` and `HEALTHYDATA_CLIENT_SECRET`, nor the installer `HEALTHYDATA_INSTALL_CLIENT_ID` and `_SECRET`. The unit test that no compose file names them stays.
- **Exports that nothing uses, or only their own test:**
  - The web: the components `OpacityControl` and `PropertiesTable`, the touch shell's `Documentation` with its text `touch.details.documentation` (its header said "until T6"), the type `InlineRename`, and the set of all 38 view actions whose test `!AVAILABLE.has(id)` was always false (`viewMenu.ts`).
  - The app-api: `sessionCookieName` (the stacks set the name themselves); `recordingMailer` moves from the production mail module to `apps/app-api/test/recording-mailer.ts`.
  - `core`: `modelsEqual`, `getFeatureValue`, `readFormats` (its test reads every format with `formatsOf` and `readFormat`), `generatedViewName`, `parseFeatureBoolean`, `parseFeatureString`, `isMatchingProfile`, `profilesForConceptType`, `sortProfiles`, `sortConceptTypes`, `isValidationCheck`, and `CHECK_LEVELS`.
  - `notation`: `chopboxAnchor` and `containsBounds`. `diagram`: `startDrag` and `dragTo` of the spike. `editing`: `CommandStack.clear()`.
  - `exchange`: `matchingCsvFileName` and `csvFileKind`, of which the web keeps its own copy; `thumbnailNumbers` and `TEMPLATE_THUMBNAIL_SIZE`, which the web also has. The CSV importer's test finds the files beside one by their names itself.
  - `healthydata-client`: the aliases `SubjectGraphPattern` and `TripleComponent`. (This line also named the getter `ClientCertificate.validTo`, which was not unused: the smoke suite's check of the client certificate reads it. The review fixes restored it, `docs/commit-summaries/commit-summary-329-review-fixes.md`.) `app-api-client`: the aliases `SearchQuery`, `PropertyValuesResponse`, `LabelPreviewResponse`, `ImagesResponse`, and `ViewRef`. `texts`: the type `Texts`.
  - Their tests, the headers that named them, and `THIRD_PARTY_NOTICES.md` follow.
- **A header that claimed sharing:** `model/treeRename.ts` said that both shells rename with it; only the classic shell's model tree does, and its header now says so and where the touch shell renames. The other headers of the issue ("shared by both shells", "until T6", "for now") were gone or went with the code they described.
- **CSS classes without a use:** `.tools` and `.toolChoice` of the view editor, `.swatch` of the properties panel, and `.listItem` of the touch shell.
- **Dependencies:** `fast-check` of `apps/web` and `packages/exchange`, and `@webarchi/core` of `packages/diagram`; `pnpm-lock.yaml` follows.
- **Package indexes:** the barrels of `archimate-io`, `exchange`, and `notation` no longer publish the modules of which nothing outside the package uses anything (`compatibility.ts`, `parse.ts`, `version.ts`, `xml-mapping.ts`; `xml/write.ts`; `curves.ts`, `icons.ts`, `manhattan.ts`); the package's own tests import them from the module.
- **Lists of #332:** `eslint-suppressions.json` loses the long function of `authorization.ts` (the pinned total of `max-lines-per-function` from 82 to 81), `scripts/typecheck-pending.json` the three removed scripts (from 50 to 47), and `scripts/paragraph-lengths.json` the three long paragraphs of `infra/docker/README.md` (from 10 to 7, the pinned total of `scripts/lib/paragraph-lengths.test.mjs` from 56 to 53).
- **Documents:** `docs/testing.md`, `infra/docker/README.md`, ADR-0015 (with #329), and the two authentication plans say what is gone.

## Archi sources

Nothing is ported. The removed functions were ports of `ArchimateModelUtils` (`findProfilesForConceptType`, `isMatchingProfile`, `sortProfiles`, `sortClasses`), `FeatureOptions` (`parseBoolean`, `parseString`), `DiagramModelUtils.outerBoundsContainsInnerBounds`, and `CSVImporter.getMatchingFile` with its file-name tests; their translated tests go with them.

## Validation

- Targeted runs while working: the tests of `core`, `notation`, `diagram`, `editing`, `exchange`, `healthydata-client`, the touched app-api, web, installer, and script tests, `pnpm exec tsc -b` per changed package, `pnpm exec eslint .`, dependency-cruiser, and `pnpm docs:check`.
- **The engine's threshold:** with `scene.objects.length < PINCH_TRANSFORM_FROM + 1` instead of `< PINCH_TRANSFORM_FROM`, five tests of the pinch fail on the view of exactly that many objects.
- `main` at `78f9858` merged in (#134 and #429 among others), without a conflict; nothing that it adds uses a removed name.
- `pnpm check` on the merged tree: passed (362 test files, 5258 tests, 2 skipped; the scripts' 7 files, 24 tests; lint, types, dependency-cruiser, `pnpm generate:check`, and `pnpm docs:check`). The run before the merge failed only on the pinned total of the long paragraphs, which this change lowered.
- The smoke suite (`pnpm smoke:integration`) on a fresh smoke stack with HealthyData at `7befee5649575969492edeeb7a3d47a11d9b09bf` (`origin/main`, `pnpm healthydata:check`): 165 of 165 steps passed on the merged tree (163 of 163 before the merge).
- **Not run:** the GUI suite locally. Nothing removed was rendered or reached by a GUI flow (the components were never rendered, the pinch option was set only by tests, and the CSS classes had no use); CI runs the full suite.

## Known limitations and follow-up

- **Kept on purpose:** the TypeBox `Static` types that each schema of the app-api's contracts pairs with (about forty have no user), the accessors that tests use to see the state of another export (`layoutProcess`, `streamOf`, `resetShell`, `ViewReads.edits`, `negativeOffsetForDiagram`), the helpers that tests of other code use (`compareModels`, `getValidRelationshipTypes`, `isImageName`, `topFolder`, `translator`), the derivation methods of `RelationshipsMatrix` with Archi's `RelationshipsManager` tests, `LINE_STYLE_DOTTED` as one of Archi's values, and the constants and functions of `scripts/lib/` that a test compares with the compose files or the documents.
- About 450 names are exported and used only in their own file; dropping their `export` is left for knip (#92), which can keep it so.
- The barrel of `semantic-install` stays whole: the measurement scripts import its modules through it by a relative path, which no type check covers yet. The other barrels still publish the internals of the modules that are partly used outside (#ISSUE-barrels).
- `username` stays in the user contract as data. The store still answers no user for an address that two users hold, a fail-closed guard that stays because no shape keeps addresses unique; the address that the shapes (ADR-0017 refused `sh:minCount 1` on `acc:email` until every user has one), the user contract, and the web still leave optional is #ISSUE-email-required (added by the review fixes).
