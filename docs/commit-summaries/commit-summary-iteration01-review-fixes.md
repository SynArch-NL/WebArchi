# Commit summary: iteration 1, fixes from the review of pull request #2

## Scope

Fixes for the seven findings of the agent code review of pull request #2 (requested by the user). One test fix; the rest are documentation corrections.

## Findings and fixes

| # | Finding | Fix |
| --- | --- | --- |
| 1 | `docs/archi-analysis.md` §4.3: the bendpoint formula omitted Archi's integer arithmetic, although it "must be adopted exactly". | Documented that bounds and offsets are integers, that centres use Java integer division (`Math.trunc(width / 2)` in TypeScript), and that the weighted sum is truncated towards zero with `(int)`. Added that Archi's on-screen position comes from draw2d's `RelativeBendpoint` (EPL) and is verified against reference exports in iteration 6. |
| 2 | `docs/archi-analysis.md` §5.2: archive images were described as `images/<uuid>.<ext>`. | Corrected to Archi's EMF ids (`_` plus 22 characters), with the extension only when the source file had one, plus the recognition pattern of `ArchiveManager.isImageName`. WebArchi generates names in the same format and keeps existing names. |
| 3 | `apps/app-api/test/health.test.ts`: `afterAll` called `app.close()` even when `beforeAll` had failed, masking the real error with a `TypeError`. | `app` is typed as possibly undefined, `afterAll` uses `app?.close()`, and the tests get the instance through `appUnderTest()`, which throws a clear error when the app was not built. `docs/testing.md` describes the pattern. |
| 4 | ADR-0003 said invalid relationships are rejected with 409, while development agreements §7 said 400 for invalid input. | Both now say: 400 with a reason code for invalid input, including ArchiMate rule violations; 409 only for concurrency conflicts and disallowed state transitions. |
| 5 | `docs/development-agreements.md` §11 listed CI checks that do not exist yet and missed existing ones. | The `checks` job lists the actual steps (install, typecheck, lint, formatting, depcruise, unit tests, build) and names the generator check (iteration 2) and HealthyData contract check (iteration 5) as planned additions. |
| 6 | `docs/technology-choices.md` §7 said two of the twelve decisions were decided; this pull request decides four. | The count is removed; the text refers to the ADR index for the decided ones, so it cannot go stale again. |
| 7 | `docs/archi-analysis.md` §2 said about 13 preference pages, while §6.4 lists 15. | Now says 15: 12 in the editor plus Canvas, Validator, and Jasper. |

## Comparable paths checked

- **Teardown:** `health.test.ts` is the only test with a `beforeAll`/`afterAll` pair; the other tests (`config.test.ts`, `healthydata-client.test.ts`, `apps/web/test/health.test.ts`, `scripts/lib/healthydata.test.mjs`) have no setup or teardown.
- **Status codes:** all other mentions of 409 (development agreements §3 and §7, development plan iteration 9) concern concurrency conflicts and stay valid.

## Affected Archi sources

Studied again for findings 1 and 2: `com.archimatetool.editor/src/com/archimatetool/editor/model/DiagramModelUtils.java` (`getAbsoluteBendpointPositions`, `createBendPointFromAbsolutePosition`), `com.archimatetool.editor/src/com/archimatetool/editor/model/impl/ArchiveManager.java` (`createArchiveImagePathname`, `isImageName`), and `com.archimatetool.model/src/com/archimatetool/model/IBounds.java` (integer bounds). Nothing ported.

## Validation

- The guarded teardown was verified with a temporary test whose `beforeAll` throws: Vitest reported only the simulated failure, without a `TypeError` from the teardown. The temporary file was removed.
- `pnpm check`: typecheck, lint, formatting, depcruise, and test, passed.
- All relative Markdown links resolve; `git diff --check` reports no whitespace errors.
- **Smoke tests:** not affected; only a unit test and documentation changed. **Preview:** no update needed.

## Limitations and follow-up

None beyond the existing backlog in `docs/todo.md`.
