# Commit summary: the agent's review of the whole numbers of the touch views (iteration 23, T6)

## Scope

The agent's own review of `228ea6d` on pull request #192 (#174): the fix for the external reviewer's finding that a legend's number field took a fraction or an exponent as its whole part (`commit-summary-iteration23-touch-views-external-review-fixes.md`). It changes behaviour, so it got its own review: a COMMENT review at low effort, as the change is one function with its test.

## Outcome

No findings. `wholeNumberOf` takes a whole number with a sign and spaces around it, and nothing else. `NumberInput` refuses any other text, as it refused a text that was no number before.

## Validation

No code changes in this commit. The validation of `228ea6d` is in its summary.
