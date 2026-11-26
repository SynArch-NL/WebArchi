# Commit summary: the add picker chooses its layer in one compact list (#227)

## Scope

Issue #227, in milestone Iteration 23. The branch is `feat/227-layer-choice` from `main` at `70afd56`, the merge of #224.

The add picker of Modern UI showed its layers as a row of 10 chips under the search field:
- All;
- the seven layers: Strategy, Business, Application, Technology & Physical, Motivation, Implementation & Migration, and Other;
- Relations and Views.

On a phone only the first four fit. The rest lay in a row that scrolled sideways without a visible scrollbar, which a mouse could not scroll at all. The user asked on 2026-11-26 for a more compact choice that reaches every type. They chose, from three options, one list beside the search field.

## Changes

- **The choice of layer** (`apps/web/src/touch/AddPicker.tsx`) is a react-aria `Select` on the search field's row.
  - It shows the layer chosen with its colour, and opens a list of every layer in its colour, with Relations and Views where the picker offers them, as the chips did:
    - Relations only where it adds, not where it connects (`⊕`);
    - Views only where it adds to a view.
  - A choice narrows the lists as a chip did.
  - Back (#220) closes the list before the picker (`BackLayer`).
  - With a mouse, the search field takes the keys again after a choice. On the choice, they would choose another layer by its first letters.
  - The entries are built once per kind of picker (`useMemo`).
- **The styles** (`touch/Touch.module.css`):
  - the row of chips gives way to the search row and the choice, at least 44 by 44 pixels, up to 60 % of the row;
  - the layer chosen is marked in the open list;
  - the layers' colours are named `layer-*`.
- **Documents:**
  - `docs/touch-shell-plan.md` §2.4: the picker's sketch and the choice, with the user's decision;
  - `docs/testing.md`: the new flow, and the connect flow's Relations, chosen in the list.

## Archi sources

None. Archi's palette has no such filter; this is the touch shell's own picker.

## Tests

- `apps/web/test/touchViews.test.tsx`:
  - the choice lists every layer, Relations, and Views;
  - Business narrows the types to create, and All widens them again, not as a layer of its own;
  - the reference to another view is chosen through the list.
- `tests/gui/specs/touch-shell-picker.spec.ts` (new), in the three touch projects:
  - no row of chips, and the choice on the search field's row, at least 44 by 44 pixels;
  - its list in Add to View, New Element, and the picker of `⊕`;
  - back closes the list and keeps the picker;
  - Implementation & Migration narrows the types to its own.
- `tests/gui/specs/touch-shell-views.spec.ts` and `touch-shell-connect.spec.ts` choose Views and Relations in the list.

## The agent's review before the pull request

The agent's own review at high effort ran on the work before it was committed. Each finding was first refuted where possible; none could be:

1. **Typing on the choice chose a layer.** After a choice with a mouse, the focus returned to the choice, whose first letters choose a layer, so a name typed next changed the layer instead of the search. **Fixed:** with a mouse, the search field takes the focus again. With a finger, the list stays in view, and no keys go to the choice.
2. **The GUI check of the narrowing could pass without narrowing.** It tapped Show all types only if that was visible already. **Fixed:** it taps it, and checks a fifth type of the layer.
3. **The open list did not show the layer chosen,** as the pressed chip had. **Fixed:** the chosen entry is marked.
4. **The commit summary was missing.** **Fixed.**
5. **The choice's open state was held by hand,** although the `Select` gives its state to `BackLayer` as the other overlays do. **Fixed:** removed.
6. **The styles still named chips:** a comment and the colours' classes. **Fixed:** `layer-*`.
7. **A long layer's name was cut on a phone** at 45 % of the row. **Fixed:** up to 60 %, with the search field at least 120 px wide.
8. **The entries were built again for every key typed.** **Fixed:** `useMemo`.
9. **No unit test covered the choice's narrowing or All.** **Fixed:** the test above.

## Validation

- **`pnpm check`** passed: 3186 unit tests, with 1 skipped, and the performance tests.
- **Every touch shell flow** on the smoke stack (`touch-shell`), with HealthyData at `origin/main` `f6071c6`, after the review's fixes: 97 passed and 5 skipped. Among them are the new flow in the three touch projects, and the views and connect flows that choose in the list.

## Known limitations and follow-up work

- The search over the model (`ModelSearch`) keeps its own filters, as #227 leaves them.
