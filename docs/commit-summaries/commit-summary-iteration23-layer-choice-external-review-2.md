# Commit summary: the second external review of the add picker's choice of layer (#227)

## Scope

This commit answers the one finding of the external review of 2fce3bd (`commit-summary-iteration23-layer-choice-external-review-fixes.md`).

## The finding

**P3: the trigger was said to show only the chosen layer's name, without its colour.**

**Refuted.** The choice's value (`SelectValue` of react-aria-components 1.22) draws the chosen entry's own content, its children, so the trigger holds the entry's colour mark and its name. The markup of a choice of Business shows it: a mark with the class of Business's colour, then the name.

Nothing in the picker changes. A unit test now holds it, so that a later version of the library that draws only the name would be noticed.

## Changes

- `apps/web/test/touchViews.test.tsx`: after Business is chosen, the choice holds Business's name and its colour's mark.

## Validation

- `apps/web/test/touchViews.test.tsx`: 6 of 6.
- No change to the application, so no stack run: the last ones are in the earlier summaries of #227.
