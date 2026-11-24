# Commit summary: the agent's review of the wheel fix of one update per frame during a drag (#74)

## Scope

The agent's own review of `87f2260` on pull request #190 (#74), the fix for the external reviewer's finding that the moves waiting for their frame were not handled before a wheel zoom (`commit-summary-drag-frames-external-review-fixes.md`). It changes behaviour, so it got its own review: a COMMENT review at low effort, as the change is one listener with its test.

## Outcome

No findings. The listener takes a wheel on the host in the capture phase, so before d3's zoom on the SVG element, and is passive, as it never cancels the wheel. It is removed with the same capture flag when the diagram is destroyed. Without waiting moves it does nothing but return.

## Validation

No code changes in this commit. The validation of `87f2260` is in its summary.
