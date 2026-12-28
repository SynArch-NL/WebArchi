# Commit summary: the decision on the version of a colour (#596)

The owner decided on 2026-12-28 what happens to a colour that the user chooses while someone else changes the figure: a conflict with its message, and the colour is not stored. The colours of figures and connections do so since [the second review fixes](commit-summary-596-panel-keeps-content-read-only-review-fixes-2.md), as the texts and the numbers did already. So only the record changes.

## Scope

`docs/adr/0014-operations-api.md` names the rule for a text, a number, and a colour, with the decision.

## Tests

None. `leaving.test.tsx`, `appliedValue.test.tsx`, and `colourPicker.test.tsx` hold the behaviour already.

## Validation

`pnpm docs:check` and the formatter. No code changed.

## Archi

Nothing ported.

## Known limitations and follow-up

The default colours of the model are still sent at the version of the last read (#570).
