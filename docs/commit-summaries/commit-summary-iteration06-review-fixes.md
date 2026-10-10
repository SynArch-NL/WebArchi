# Commit summary: iteration 6, review fixes

## Scope

The fixes from the review of pull request [#9](https://github.com/SynArch-NL/WebArchi/pull/9) (Claude review, code-review skill, 14 findings), on the branch `iteration06`. Twelve findings are fixed; two are not, with the reason below.

## Fixed

1. **Overlong words in the middle of a label** (`packages/notation/src/text.ts`).
   - Before: `wrapText` broke a word wider than the line only when it ended its paragraph.
   - Now every such word is broken by characters, and its last piece starts the next line, as Archi's soft wrap does.
   - Regression test in `test/text.test.ts`.
2. **`pointercancel` committed a gesture** (`packages/diagram/src/dom.ts`).
   - A cancelled drag now puts the object back, and a cancelled relationship adds nothing.
   - Neither calls `onChange`.
   - Regression tests in `test/dom.test.ts`.
3. **The font family of labels** (`text.ts`).
   - `drawLabel` now writes the same family list as the measure, `cssFontFamily` (for example `"Segoe UI", sans-serif`).
   - Text is therefore drawn in the font it was wrapped for, also where Segoe UI is missing.
4. **Linear lookups in the JointJS anchors** (`apps/web/src/spike/jointjs.ts`).
   - Pane B now looks up objects and connections in maps built once per scene.
   - The measurements were run again, three times, and the report and ADR-0012 updated with the new numbers (see below).
5. **The drag measurement did not check that anything moved** (`apps/web/src/spike/main.ts`, `tests/integration/measure-engines.mjs`).
   - Each drag of the measurement now records how far its object moved.
   - `pnpm measure:engines` fails when an engine did not move the object by the distance dragged.
6. **The measurement script could hang** (`measure-engines.mjs`).
   - It waits for Chromium's exit only while Chromium still runs.
   - It gives up when Chromium does not open its DevTools endpoint within 30 s.
8. **A negative scale in a narrow host** (`packages/diagram/src/viewport.ts`).
   - `fitViewport` is floored at the smallest scale, `MIN_SCALE` (0.1), which the zoom also uses.
   - Test in `test/interactions.test.ts`.
9. **Overlapping view loads on the spike page.**
   - Views are now shown one after the other, and a choice that a later one overtook is skipped.
   - A slow read can no longer replace the view chosen after it.
10. **Pane B's `ready()`.** After the first render it now waits for JointJS's next `render:done` when an update is due, as `EnginePane.ready()` promises.
12. **A gesture in progress when the mode or the scene changes** (`dom.ts`).
    - `setMode` now cancels a drag and puts the object back.
    - `update()` ends a gesture in progress, so the scene from outside wins.
    - Regression test in `test/dom.test.ts`.
13. **Routing loop** (`packages/notation/src/scene.ts`): the waiting connections are a `Set`, so a routing pass stays linear.
14. **Unused dev dependency:** `@webarchi/archimate-io` is removed from `packages/diagram`.

## Not fixed

- **7. The web app computes relationship rules itself** (AGENTS.md: "`apps/web` holds no truth of its own about relationship rules").
  - The spike page uses the rules of `@webarchi/core`. These are the same relationship rules that the app-api enforces (ADR-0003), not rules of its own.
  - It uses them only for feedback on a local copy that is never stored.
  - The divergence the finding names, junction rules without the junction's relationships, is already recorded as follow-up work for iteration 7 in the development plan. Editing (iteration 9 onwards) validates every change in the app-api.
- **11. Icon visibility ignores specialization images.**
  - The view read model does not give the image of a specialization, so the fix needs a contract change.
  - Hiding the icon would also need the profile image drawn in its place.
  - Images, the icon position, and profile images belong to iteration 8 (complete view rendering), where this is taken up.

## Main changes

- `packages/notation/src/text.ts`, `src/scene.ts`, `test/text.test.ts`.
- `packages/diagram/src/dom.ts`, `src/viewport.ts`, `test/dom.test.ts`, `test/interactions.test.ts`, `package.json`.
- `apps/web/src/spike/jointjs.ts`, `src/spike/main.ts`.
- `tests/integration/measure-engines.mjs`.
- `docs/measurements/iteration06-engines.md` and `docs/adr/0012-diagram-engine.md`: the measurements after the fix of finding 4.
- `docs/todo.md`: the review fixes of workset 9.

## Validation

- `pnpm check` passed with 782 tests: generate check, typecheck, lint, format, dependency rules (210 modules), tests, and performance. That is four regression tests more than before the fixes.
- **Measurements:** three new runs of `pnpm measure:engines` on a newly rebuilt smoke stack with the production build. Every drag moved its object exactly as far as asked, and fidelity stayed at 0 px for both engines.

  With the lookups of finding 4 fixed, JointJS is much faster than the first measurements showed (medians):

  | Measurement | Own engine | JointJS |
  | --- | ---: | ---: |
  | First render of 500 objects | 25 ms | 117 ms (was 252 ms) |
  | Dragging a group: work per step | 5.5 ms | 8.8 ms (was 15.2 ms) |
  | Dragging a group: frame | 16.5 ms | 16.4 ms (was 19.6 ms, frames dropped) |

  Both now keep the display rate. The report and ADR-0012 say so. ADR-0012 still proposes the own engine, now mainly because it keeps one model instead of two, and for the editor features, size, licence, and tests; speed is a modest advantage.
- **Integration smoke:** 37/37 steps passed on that smoke stack, with HealthyData at `main` `a896b3c` (`pnpm healthydata:check`: preview and test OK).
- **Preview:** updated with `pnpm stack:preview:update`, install profile `empty` as before, data kept.
