# Commit summary: the touch shell's pickers reach every match of the search (#183)

## Scope

Issue #183, found in the agent's review of #182 (T2). The touch shell's view picker read a model's views through the app-api's search, which answers at most 5,000 matches (`MAX_SEARCH_LIMIT`) and had no way to ask for the ones after them. A model with 5,001 views of one name, or a view whose name is contained in the names of 5,000 views before it, left views that the picker could not reach. The add picker reads the model's elements, relationships, and views through the same search (`modelSearch.ts`) and stopped at the same limit. The issue's scope now names it as a comparable place. The branch is `feat/183-view-picker-all-views` from `main` at `e0eb2ca`.

## Changes

Data-first: the contract, its tests and smoke step, then the pickers.

- **The app-api's search answers pages:**
  - `GET /api/models/:modelId/search` takes `offset`, the matches to skip first in the order of the answer, from 0 up to 1,000,000 (`MAX_SEARCH_OFFSET`, beyond any model of the capacity budget, ADR-0010). It is optional and defaults to 0, so existing callers are unchanged.
  - The answer holds at most the limit of matches after the offset, `total` counts all of them, and `folders` holds those above the page's own matches, or every folder with `allFolders`.
  - The reader slices the ordered matches it already computed (`reader.ts`), so a page costs the same HealthyData calls as the first one.
  - The conditional read's token includes the request's address, so every page has its own.
  - The generated client and the OpenAPI document follow (`packages/app-api-client`).
- **The web reads the pages** (`apps/web/src/api/queries.ts`):
  - `searchPagesQuery` is an infinite query of a search. Its first page is the search itself, at the same address. The next page asks for the matches after those answered, until `total` is reached or a page holds none.
  - Its key lies under the search's own, so an edit or the event stream reads the pages again by the search's kind. TanStack Query reads as many pages as were read, each after the page read again before it.
- **`modelSearch.ts`:**
  - Both searches of a picker, all matches and the name typed, are read in pages.
  - A list whose pages are all read counts as complete and is filtered in the browser as one types, as before.
  - It offers `more`, which reads the next page of the search shown, and with it how many that page brings (`next`), whether it is being read, and why the last read of it failed.
  - A match that a change between two reads moved into a second page is kept once.
- **The view picker** (`ViewPicker.tsx`):
  - At the end of "All views", a button `More views (n)` reads the next views, of all views or of the name typed. While they are read it waits as `Reading more views…`.
  - The note above the list says to type a name, or read more at the end.
  - A failed read of more views keeps the list, says why below it, and the button asks again.
- **The add picker** (`AddPicker.tsx`): a row `More matches (n)` at the end of the matches, once those read are all shown, with the same note and error. The matches read later are ranked with the others by the name typed.
- **Texts:** `touch.views.more`, `readingMore`, and `moreFailed`, the same under `touch.add`, and both `limited` notes (`packages/texts/src/en.ts`).
- **Tests:**
  - `apps/app-api/test/reader.test.ts`:
    - the pages of a search together hold the one answer's matches, each with the folders above its own;
    - a page past the last match is empty;
    - `allFolders` gives every folder on any page.
  - `apps/app-api/test/read-routes.test.ts`: the route's page after an offset, and its refusal of an offset that is no count (`-1`, `1000001`, `1.5`, `two`).
  - `tests/integration/read-smoke.mjs`, on the demo model and the kitchen sink: the search of names in four pages, which together are its one answer, each with the folders above its own matches, and none past the last.
  - `apps/web/test/touchShell.test.tsx`: the view picker reads the next views until it holds them all and opens the last one; it reads the next views of a name typed; a failed read keeps the list and asks again.
  - `apps/web/test/touchEdits.test.tsx`: the add picker reads the next matches of a name typed.
  - `apps/web/test/queries.test.ts`: the pages' key has the search's kind.
  - `tests/gui/specs/touch-shell-many-views.spec.ts`, in the phone's project alone, on a generated model of 5,001 views named "Capability map" and a view "Map" after them:
    - without a name, `More views (2)` reads the last two and the last view of the one name opens;
    - on a fresh read, "map" typed is answered with 5,000 of 5,002, `More views (2)` reads the others, and "Map" opens.

    These are the issue's two acceptance criteria.
- **Documents:**
  - `docs/touch-shell-plan.md`: §2.2 and the add picker's "In this model", and decision 19, the agent's choice of the offset over a cursor, which a renamed or deleted match would leave without a place, and over the folders of the tree, which a folder of more than 5,000 views would leave with the same limit.
  - The index of decisions (`docs/adr/README.md`).
  - `docs/testing.md`: the read smoke's pages and the new GUI flow.

No Archi source is involved: Archi's model tree holds every node, and the touch shell's pickers have no counterpart in Archi.

## Validation

- `pnpm check` passed: 3286 unit tests, with 1 skipped, and the 20 performance tests.
- On a fresh smoke stack, HealthyData at `origin/main` `f6071c6`:
  - `pnpm smoke:integration`: 154 of 154 steps, the search of the demo model in 4 pages (143 matches) and of the kitchen sink in 4 (59);
  - `pnpm test:gui --trace off` for the touch shell's flows of the pickers, `touch-shell-many-views`, `touch-shell.spec`, `touch-shell-views`, `touch-shell-picker`, `touch-shell-model`, and `touch-shell-edits`, in the three touch projects: 41 passed and 7 skipped, the flow of 5,002 views in 29.5 s with its import.
- Not tested: a real phone, which the user tries on the preview.

## Known limitations

- The view picker lists its rows without a virtual list, as before. A model of tens of thousands of views shows that many rows once they are all read; the add picker's list is virtual ([#280](https://github.com/SynArch-NL/WebArchi/issues/280)).
- A page is of the model as it is when it is read. Between two reads, a view added or deleted before the offset can shift a match out of the next page until the event stream reads the pages again; a match shifted into it is kept once.
- The classic shell's tree search keeps its limit, as the issue leaves it out: its tree reaches every view.
