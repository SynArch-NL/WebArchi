# Commit summary: a text with a count is written one way (#367)

Closes #367.

## Scope

The catalogue wrote its texts with a count in three ways: a singular named with `One` beside the plural, a plural named with `Several` beside the singular, and a plural only. The owner decided on 2026-12-29 that a text with a count has a text of its own for one, with the suffix `One`, held by a test over the catalogue, and that the plural forms of the translation library come when a second language is planned.

All 27 texts with a number that counts something were gone through, in both shells, with the places that show them. One read wrongly for a count that can occur, and is fixed. The others read right for one, or never show one, which is now stated beside them.

## Main changes

- **What a user sees:** Save As Template of a model with one view says "Drawing the thumbnail (1 of 1) and saving…", not "Drawing the thumbnails (1 of 1) and saving…". No other wording changed.
- **One way in the catalogue** (`packages/texts/src/en.ts`):
  - A text whose words depend on a number has the text for one beside it: `validator.category`, `touch.validator.count`, `editing.laterDropped`, `templates.save.saving`, and the title and the question of the ARM dialog, whose two pairs had the plural under `Several`.
  - Where one can never occur, a comment above the text states the smallest count, as `Smallest count: 100`, with why. These are the 14 texts below.
  - A number that stands apart from the words, as in "Views (3)", "Orphan grants removed: 1.", and ", and 1 more", needs neither.
  - The two names with `Several` for a text without a singular are `touch.edit.actionsOfSelection` and `touch.details.selection`.
- **One helper chooses:** `keyForCount(key, count)` of `@webarchi/texts` gives the key of the text for the count, so it works for i18next and for `translator`. It takes only the keys that have a text for one. The five callers that chose by hand, or did not choose, use it.
- **Two tests hold it:**
  - `scripts/lib/text-counts.test.mjs` (new, with `text-counts.mjs`) reads the source of the catalogue with its comments. It knows a count by the name of its value, and every name of a value is listed as a count or as something else, so a new name is judged once. For that, the place of a property in "Name of property 1" is now `{{position}}`, as `{{number}}` is a count elsewhere.
  - `scripts/lib/text-keys.test.mjs` fails for a text for one that no caller chooses, and for a text with one beside it that a source uses without `keyForCount`.
- **Decisions:** the row on the Validator's counts in `docs/adr/README.md` now states the rule. ADR-0013 names the plural forms among what a second language brings. `docs/testing.md` names the two tests.

| Text | Smallest count | Why |
| --- | --- | --- |
| `workbench.tree.confirmOpen` | 100 | `MAX_VIEWS_AT_ONCE` asks from there |
| `workbench.search.limited` | 1,000 shown | an answer leaves matches out only when it is full |
| `touch.views.limited`, `touch.add.limited` | 5,000 shown | the same, for the pickers |
| `findReplace.tooMany` | 1,000 | `MAX_REPLACE_ALL` |
| `findReplace.truncated` | 5,000 shown | what Find All reads at most |
| `properties.label.previewTooLong` | 2,000 | `PREVIEW_MAX_LENGTH` |
| `properties.previewCut` | 5,000 shown | 10,000 code units, of which a character takes two at most |
| `validator.invalidIds.shortened` | 61 | a shorter ID is shown whole |
| `session.login.tooManyMinutes`, `tooManyHours` | 2 | a minute has a text of its own, and up to two hours are told in minutes |
| `touch.add.allMatches` | 9 | the first eight are shown at once |
| `touch.edit.actionsOfSelection`, `touch.details.selection` | 2 | one selected object is named |

No Archi source was ported. The titles and questions of the ARM dialog are Archi's, unchanged.

## Tests

- `text-counts.test.mjs`: what passes, and each way to fail; that the catalogue is read whole; that every listed name is in use.
- `text-keys.test.mjs`: the use of the two texts of a pair.
- `translate.test.ts`: the helper for 0, 1, 2, and 21, and that it refuses a key without a text for one.
- `templates.test.tsx`: Save As Template with one and with two views. `arm.test.tsx`: the question for several children.
- Each of these changes fails at least one test: a stated smallest count taken away or set to 1; a text for one taken away; a new text with a bare count; a text for one without the text for several; a name with `Several`; "1 items", "1 issues", or the count itself in a text for one; a value with an unlisted name; a caller that names a text without `keyForCount`, or chooses by hand; and a helper that always gives the text for several.

## Validation

- `pnpm check` passes: 9,071 unit and component tests (2 skipped) and the 32 of the performance suite.
- No smoke or GUI run on this machine: the pull request's CI runs the smoke suite and the whole GUI suite. Trilibre `main` was at `fd524bf`; no stack ran for this change.
- No GUI spec had to change, as none quotes the one text that changed. These quote texts whose key or caller changed, with the same wording: `arm`, `quick-add`, `quick-edits`, `acceptance`, `validator`, `touch-shell-edits`, `touch-shell-questions`, `touch-shell-style`, and `touch-shell-model`.
- Not run: the comparison with Archi's images, as nothing of a figure changed, and the preview.

## Known limitations and follow-up

- The test does not read what a text means. It knows a plural noun only right after "1", and does not compare a stated smallest count with the code, so a changed bound needs its comment changed.
- Not in the scope, as they hold no count: the names of Archi's commands, such as "Delete Element" and "Delete Elements", and Archi's "Generate View for Elements: …", which lists names.
- Save As Template without thumbnails says "Drawing the thumbnails (0 of 0) and saving…" while it saves. That is no matter of singular and plural, and is left as it was.
