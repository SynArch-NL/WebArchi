# Commit summary: main merged into the limits of the app-api's entry points (#294)

## Scope

Pull request #356 (issue #294) was worked in parallel with #349 (issue #299, the request log without the query), #353 (issue #300, a reader's view read-only in the diagram engine), and #351 (issue #301, what the browser keeps ends with the session), which merged first. The branch got `main` merged in before it is marked ready, so that the external reviewer reviews the head that can merge (`AGENTS.md`, "Parallel pull requests"). The merge is a resolution of text: no behaviour of the two sides meets.

## Changes

- **The conflict in `apps/app-api/test/operations-app.ts`:** both sides added an option to the test app at the same place. #349 added `log` (the level and the stream of the logger, for a test that reads its lines); this branch added `layoutLimits` (the limits of the layout of a generated view). Both are kept, each with its comment, in the type of the options and where they are taken apart; nothing else of the file conflicted, and `buildApp` gets `logStream` and the editor gets `layoutLimits` as each side wrote it.
- **The files that merged by themselves where both sides changed them,** each read against both sides:
  - `tests/integration/smoke-suite.mjs`: #349 changed the step of the trusted proxy in place (its probe names itself in the path of a route that does not exist, and both logs are checked for the query); this branch added two steps after the imports (the archive that declares too much, the generated view beyond the layout's limits). Neither side is lost or doubled: the suite has the steps of `main` and the two of this branch, each once.
  - `docs/testing.md`: the two rows that this branch added to the table of the smoke steps, its change to the row of the operations smoke, and its change to the list of the app-api's variables stand beside the changed rows of `main` (the trusted proxy, the GUI flows) and its new section on the app-api's log; no row is twice in a table.
  - `docs/adr/README.md`: the row of this branch (the limits of the app-api's entry points) and the two rows of `main` (the request logs, a reader's view) are each there once.
  - `docs/development-agreements.md`: this branch's change to the list of statuses (422 and 503) and the rule of `main` on what the web keeps in the browser are in different sections, both kept.
  - `apps/app-api/src/app.ts`: only `main` changed it since the branch began (the logger's options); it is `main`'s file.
- **The request log of #349 and what this branch adds,** read in the code: the branch adds no line to the app-api's log. Its refusals (`LayoutTimeout`, `LayoutOutOfMemory`, `LayoutBusy`, `ViewTooLarge`, and `InvalidFile` with the problem `ArchiveTooLarge`) are answers whose messages hold numbers and advice and no address; a failure that is logged is logged by the error handler as before, with the request by its path through the serialiser of #349. The layout process gets a graph of identifiers and sizes and knows nothing of the request: what it writes as errors, the engine's own report, is passed on only when the process fails for another reason than its memory, and holds no address.

No Archi source is involved.

## Validation

- Targeted, on the merged tree: the type check of the app-api, and its tests of the request log, the limits of the requests, Generate View, the layout, the unknown route, the image of a view, the calls at once, and the refusal codes, 49 passed in 8 files.
- `git diff --check` on the merge.
- Not run on the merge by itself: `pnpm check` and the smoke run. Both were run on the branch with the fixes of the second review on top of this merge; that round's summary (`commit-summary-294-review-fixes-2.md`) records them with the HealthyData commit.

## Known limitations and follow-up

- None of its own. The limitations of the merged pull requests stand as their summaries record them.
