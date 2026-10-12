# Commit summary: iteration 9, additional Codex review and fixes

## Scope

The additional code review of iteration 9 requested by the user on 2026-10-12, on `iteration09`. The review covers the diff against `main` (`cc93d35`) at `7bb9f21`, including the existing Claude review fixes. The existing Claude review remains the required Claude review; this additional review is attributed to Codex.

The review summary and three inline findings are registered in pull request [#13](https://github.com/SynArch-NL/WebArchi/pull/13#pullrequestreview-5488124428). All three findings are fixed in this workset. The earlier review summary is preserved.

## Findings and fixes

1. **P2: undo of moves that reverse folder nesting failed.** Starting with Parent containing Child, moving Child out and then Parent into Child succeeds, but its inverse tried to put Child into Parent before moving Parent out. The inverse now reverses the order of the moves. Tests check undo, redo, the earlier versions, and a valid export.
2. **P1: restore could create dangling references after another delete.** Deleting an actor and its assignment, deleting the assignment's other endpoint, then restoring the actor committed a relationship to the missing endpoint. Export subsequently answered `500 StoredModelInvalid`. Restore now checks all stored references against the restored set and current model, including their classes. Missing objects answer `409 ConflictingChange` before anything is written. Reference predicates and expected classes come from the generated metamodel and mapping.
3. **P2: interrupted reads that threw skipped the consistency retry.** A relation read could see an old relationship and newly deleted endpoint, then fail before checking the model's fingerprint. The common read wrapper now captures the read outcome, checks the fingerprint even on an error, and repeats once if a write intervened. An unchanged invalid model still reports its error, and the two-attempt limit is kept.

## Comparable paths and regression coverage

- Move ordering applies to concepts, views, and folders through the same builder, also inside compounds. Existing move and compound tests and the random operation/inverse test remain in place.
- The restore check covers every mapped reference, rather than only relationship endpoints: diagram concepts, diagram connection ends and relationships, referenced views, and specialization profiles, also within restored folders and views. References between restored objects resolve within the restored set. Compound restores use the same check against their overlay.
- Targeted restore tests cover a disappearing relationship endpoint, a disappearing diagram concept, missing connection targets, view references, and specializations, and unchanged data after a refusal. A compound with the same failed restore also changes nothing.
- The common consistency wrapper serves all reads that use several calls. Export's model store already checks its own reads before reconstructing the model; image reads use one subject graph. The new test interrupts a relation read with a delete and also checks that a stable integrity error is preserved.
- Two new smoke steps cover undo/redo of the folder nesting reversal and the refused restore, including its compound form, export after refusal, and successful restoration once the missing endpoint returns. They use objects created in the suite's imported model and remove them afterwards.

## Main changes

- `apps/app-api/src/models/operations.ts`: reverse move inverses and validate restored references.
- `apps/app-api/src/models/reader.ts`: check read consistency after reconstruction errors.
- `apps/app-api/src/models/operations-contract.ts` and the regenerated OpenAPI snapshot: document conflicts on missing restored references.
- `apps/app-api/test/moves.test.ts`, `deletion.test.ts`, and `read-check.test.ts`: regression scenarios.
- `tests/integration/operations-smoke.mjs`: two real-stack regression steps.
- `docs/testing.md` and `docs/todo.md`: coverage and current work state.

## Archi reference and deviations

Reviewed the behaviour of `com.archimatetool.editor/src/com/archimatetool/editor/views/tree/commands/MoveFolderCommand.java`, `MoveObjectCommand.java`, and `DeleteCommandHandler.java`. The move sources are also named in the editor's header. No new Archi code is ported, and no GEF or draw2d implementation is copied.

The restore checks for changes made by another editor are WebArchi's own orchestration under ADR-0014: a missing referenced object is a conflict, rather than restoring a graph that Archi cannot save. Archi's local command stack does not face independent edits to stored objects between its commands.

## Validation

- Baseline review: 485 app-api, model-rdf, and semantic-install tests passed at the reviewed head.
- Before the fixes, the four initial regression cases failed: nested move undo, restore of a missing relationship endpoint, restore of a view with a missing concept, and an interrupted relation read.
- After the fixes, the targeted move, delete, read-check, compound, and random operation/inverse suites passed (45 tests); the expanded deletion suite passed (20 tests).
- Generation checks, typecheck, lint, formatting, and architecture checks passed through `pnpm check`. The first run found three lint issues in the new tests; those were corrected before repeating the checks.
- The default full unit run passed 1165 tests but failed to start the worker for the existing Markdown tests. The complete suite then passed with `pnpm test --maxWorkers=2`: 97 files and 1168 tests, with no changes to assertions or timeouts.
- `pnpm test:performance` did not fully pass locally. The first run exceeded the import budget (5680.3 ms against 5000 ms) and RDF reconstruction budget (3150.4 ms against 3000 ms). A separate repeat passed five of six tests; RDF reconstruction still took 3004.5 ms against 3000 ms. These packages, their performance tests, and the performance configuration are unchanged from the reviewed head. The cause of the local timing excess is not established; thresholds and frozen fixtures are kept.
- `pnpm build` passed.
- Full integration smoke: 67/67 steps passed on a newly started smoke stack, including both new regression steps and the final dataset audit after cleanup.
- Preview updated through `pnpm stack:preview:update`, retaining the selected `demo` profile and PostgreSQL volume. Both stacks pass `pnpm healthydata:check`.
- HealthyData used for stack tests: current `main`, `a323979e872e783f6d8d288cf40dab97c9a80109`.

## Limitations and follow-up

- No findings from this additional review are deferred. The two low-priority efficiency findings of the earlier Claude review retain their recorded reasons in its existing summary.
- GUI flows and golden images are unaffected: there are no rendering or web changes. No new visual fixtures are generated. The comprehensive large-model mutation measurements are not repeated; the user-approved budget exception remains in the backlog.
- The local RDF reconstruction budget remains a validation limitation. Check the new commit's CI before merge, and investigate the local timing if it persists. Logs are in `test-results/review/performance.log` and `performance-retry.log` (ignored local evidence).
- Pull request review is a `COMMENT` review under the user's account, not a formal approval. Merge remains the user's decision, with green CI required.
