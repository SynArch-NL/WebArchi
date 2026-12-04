# Commit summary: the review fixes of the small defects of the web app and the diagram engine (#328)

## Scope

The findings of the first review of pull request #363 of issue #328 (round 1), on top of `5a68767`. Reviewers per angle (correctness, security and tests, documentation and rules) gave seventeen candidates; a separate reviewer tried to refute each. Fourteen findings held, six P2 and eight P3; three candidates were merged into others or refuted in part. All fourteen are handled: thirteen by a change here (one of them, `security-tests-1`, with one of its three mutations argued as one that nothing can see), and `docs-rules-7` by the issue's scope and one sentence in ADR-0016.

## Changes

### The system status (`docs-rules-2`, `correctness-1`, `security-tests-5`)

The first commit took HealthyData's row from the panel, which item 8 of the issue does not ask.

- **`apps/web/src/health.ts`, `apps/web/src/StatusPanel.tsx`, `packages/texts/src/en.ts`:** the panel has both rows again, as before the pull request: the app-api's, and HealthyData's with its state and the duration of its answer ("Reachable in N ms", "Unreachable from the App API"). The read stays the generated client's with the generated type, and the texts the catalogue's. The web reads no `detail` of a dependency: why one fails is not shown.
- **The answer is read field by field** (`healthOf`), as the generated client checks no answer: an answer that is JSON but no health answer shows "Unavailable" with "The answer is not a health answer of the App API", where it read "Running with degraded dependencies"; an answer without the dependency shows HealthyData as "Unknown".
- **A read that fails says "Unavailable" with its reason, whatever was read before** (`rowsOf`): the query keeps the last answer beside the error, and the panel shows nothing of it, since it describes a service that no longer answers; HealthyData's row is "Unknown while the App API is unavailable". The read is not tried a second time before it shows, as it was not before the pull request.
- **`apps/web/test/health.test.tsx`:** both rows per state; the dependency's detail is not on the page; five answers without a usable dependency; eight answers that are no health answer; a later read that fails by a 502 and by no connection, and the one after it that succeeds.
- **`tests/gui/specs/touch-shell-library.spec.ts`:** expects HealthyData's row again, with its duration. `docs/touch-shell-plan.md` and the header of `apps/web/src/touch/TouchLibrary.tsx`, which name both rows, are right again and unchanged.

### The error screen (`correctness-2`, `correctness-3`)

- **Code that could not be loaded (`apps/web/src/ErrorBoundary.tsx`, `App.tsx`, `touch/TouchShell.tsx`):** React keeps the refusal of a `lazy` import and asks the network no more, so "Try again" and a change of the route could never recover a screen whose code failed to load, as after an update of the installation. The four lazy imports go through `loaded`, which makes the refusal a `LoadError`; for that error the screen says what happened and offers "Reload the page" in place of the two ways on. Recognising the error by our own class, not by the browser's message, which differs per browser.
- **The sentence on what is saved (`packages/texts/src/en.ts`):** "The changes that you made were sent as you made them; one that was still being sent may not be stored." An edit under way when the screen fails can be refused after it, and the place that reports a refusal is gone with the screen. No mechanism holds writes back.
- **`apps/web/test/errorBoundary.test.tsx`:** a `lazy` import that is refused once and would be answered from then on: the reload is offered and called, "Try again" and "All models" are not offered, and the import is asked once; an error that is no failed import keeps its two ways and has no reload.
- **`docs/adr/README.md`:** the row "A screen that fails while it is drawn" says both.

### A lost capture (`correctness-4`, with the merged `security-tests-2` and `docs-rules-6`)

- **`packages/diagram/src/dom.ts`:** the lost capture of a mouse or pen also ends a pen's move of the view and a drag from the connect handle, which kept following the pointer and reported a connection at a later release. The function's comment describes every pointer.
- **`packages/diagram/test/dom.test.ts`:** one table-driven test over the ten gestures (a move, a resize, a bendpoint, a moved end, a marquee, a creation, a drawn connection, a pen's move of the view, a drag from the connect handle by a mouse and by a pen): each has a result when it is released, and none after the capture is lost. Removing any one of the nine terms of the condition fails its row.
- **`security-tests-3`:** the test of `destroy` also fires `visibilitychange` on the document and `focusout` on the host; each of the three removals of a listener fails it when taken out.

### Tests of what the first commit changed

- **`security-tests-1`, `apps/web/test/accessNotRead.test.tsx` (new):** the open model sends no edit while the model is read or when its read fails, and sends it once the access is read; the touch shell, which shows its bar while the model is read, offers no New Element, managers, import, or Save As Template until then. They fail when `OpenModel.tsx` or `TouchModel.tsx` (`canEdit`, and `isOwner` by itself) allows everything without the model. The third mutation of the finding, in `views/viewEdits.ts`, has no test: both shells show a view only once the model is read and show the error in its place when the read fails, so the engine is never mounted without the access and the mutation changes nothing that can be seen.
- **`security-tests-4`, `apps/web/test/styles.test.ts`:** a property counts as defined only by a declaration (after `{` or `;`), so a modifier class with a pseudo-class (`.status--ok:hover`) is none; the calls of `cls` are read from the compiler's syntax tree, so a text in a condition is no class name, and an argument that is no text, built text, `undefined`, or choice between those is refused, which closes the name that reached `cls` through a constant. The limits are in the file's header and in `apps/web/src/touch/classes.ts`.
- **`security-tests-6`, `apps/web/test/requiredAccess.test.tsx` (new):** held by the typecheck: a use of `EditingProvider`, `EditingFor`, `WorkbenchProvider`, `viewMenu`, or `treeMenu` without its value must not compile. With the defaults put back, seven of its expectations fail the typecheck.

### Documents (`docs-rules-3`, `docs-rules-4`, `docs-rules-5`, `docs-rules-7`)

- **`docs/adr/README.md`:** the row "A text with a count" decided the owner's open question on plurals and stated a naming rule that the catalogue does not follow. It is now "The singular of the Validator's counts" and records what was done, with the open question as #367. The comment in `packages/texts/src/en.ts` is narrowed the same way.
- **`docs/commit-summaries/commit-summary-328-small-defects-web-diagram.md`, corrected in two statements that were wrong:** "Show all 1 matches" is not possible (the row is shown from nine matches on); and the form controls that default to `readOnly = false` were checked use by use in the review, with the outcome that no reader gets a field to type in. Its limitations that are still work link #367 and #368.
- **`docs/adr/0016-end-user-authentication-and-https.md`:** one sentence in the consequence on the web: until the access answer on a model is read, the web offers no edit of it.
- **`docs/testing.md`:** the two new statements on `styles.test.ts` and `requiredAccess.test.tsx`.

### Findings that changed no code

- **`docs-rules-7`** (the issue's scope did not name the lost capture): the scope of #328 was extended in a comment on the issue; the sentence in ADR-0016 above is the record of "nothing until the access is read". No index row.
- **`docs-rules-4`, the parts that are no work:** an error outside a render reaches no boundary, which is how a boundary works, and the screens report those themselves; `cls` answering an empty string is the recorded choice, held by the test.
- **`security-tests-1`, the engine's mutation:** above.

## Archi sources

None.

## Validation

- **`pnpm check`** (format, lint, typecheck, the generated files, the dependency rules, the unit and component tests), after the last change to code: passed; 307 test files, 3759 tests passed and 2 skipped, and the scripts' 6 files with 20 tests.
- **Each test fails without its fix.** The mutations tried: each of the nine terms of the lost capture's condition removed (its row of the table fails; the two rows of the connect handle for `plus`); each of the three removals of a listener in `destroy` taken out; `OpenModel.tsx`, and `canEdit` and `isOwner` of `TouchModel.tsx`, allowing everything while the model is not read (the tests of `accessNotRead.test.tsx` fail); the defaults of `canEdit` and of the menus' options put back (the typecheck fails on seven expectations of `requiredAccess.test.tsx`); for `styles.test.ts` the three probes of the finding (a selector `.status--ok:hover` and a text in a condition of a `cls` call pass, a class name through a constant fails) and a class that the stylesheet lacks (fails). The tests of the status panel and of the failed import were written against the behaviour the findings describe, which the first commit did not have.
- **Smoke stack**, fresh, with HealthyData at `f6071c6` (`origin/main`, checked by `pnpm healthydata:check`): `pnpm smoke:integration` 161 of 161 steps; the GUI flows `touch-shell-library.spec.ts`, `read-only.spec.ts`, `views.spec.ts`, and `touch-shell-tools.spec.ts`: 35 passed (34 in the parallel projects and 1 in the project that runs alone).
- **Not run:** the rest of the GUI suite, which CI runs; `pnpm compare:archi` (no drawing changed); a failed load of code and a lost capture in a real browser, which the tests give as a refused import and as events.
- **The preview** is rolled out after the merge.

## Known limitations and follow-up

- The catalogue's texts with a count: #367, waiting for the owner.
- The in-place editor of a connection without a text at an end position: #368.
- The health answer still carries `detail` for every caller; what it may carry is #308. The web reads none of it.
- A failed load of code is recognised for the four screens that load their code when first shown; a later `lazy` import must go through `loaded` as well to get the reload.
