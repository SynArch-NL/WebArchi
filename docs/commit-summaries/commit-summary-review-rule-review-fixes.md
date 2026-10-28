# Commit summary: review fixes of the independent review rule

## Scope

The fixes of the lighter review of pull request #41 (`docs/review-rule`), the first review under the rule it adopts: eight findings on the wording of the rule and on this workset's own bookkeeping, none on code. All eight are fixed. The review's outcome: three findings of substance (the outcome of a review without fixes could not be recorded as written; the wording dropped the universal coverage of the former rule; the draft practice that the rule presupposes was unwritten) and five of consistency.

## Changes

1. **The outcome of a review without fixes** (`AGENTS.md`): recorded in a review summary of its own (`commit-summary-<iteration>-review.md`), committed by itself, as the repository did before (`commit-summary-iteration03-github-review.md`); an earlier summary is not changed for it. With fixes, the review-fixes summary names the review and its outcome, as before.
2. **No tool level as the binding rule** (`AGENTS.md`): the rule states the properties (independent lenses, a refutation pass before anything changes) and says what meets them today: Claude's code review skill, whose finders take the lenses and whose verification tries to refute each finding, at a high effort for the full review and at a lower one for the lighter form; a run without that verification is not a finished review, and the agent then refutes the findings itself before it fixes anything. The commit summary of the first commit no longer claims what a level runs.
3. **Universal coverage** (`AGENTS.md`, §11): every pull request gets the review; only a purely editorial change (text with no effect on behaviour, configuration, contracts, fixtures, or the agreements) needs none; a documentation change with design decisions gets the lighter form; everything else, code or not (CI, compose files, scripts, generated assets, fixtures, dependencies), the full review.
4. **The todo** (`docs/todo.md`): the Current block names this workset and its branch, with the open pull request #40 beside it and the note that whichever merges second resolves the block; the editing package becomes the earlier workset; the Next step names #41 and #40.
5. **The placeholder** (`commit-summary-review-rule.md`): the empty heading is gone; the Validation section names where the outcome is, what was checked (`git diff --check`, the files named), and that this sentence replaced the placeholder, which the review found as incomplete, the one case in which an earlier summary is changed.
6. **Drafts** (`AGENTS.md`, §11): a pull request is opened as a draft (`gh pr create --draft`), CI runs its checks on it and its smoke suite once it is ready, and the agent marks it ready (`gh pr ready`) after the review and the fixes.
7. **One lens list** (`AGENTS.md`, §11): correctness and edge cases; security; tests and documentation, with the agreements, in both.
8. **§11 on a review without fixes** (`docs/development-agreements.md`): the review summary of its own, as `AGENTS.md` says.

## Validation

Documentation only; `pnpm check` is not affected. `git diff --check` is clean; the summaries and files that the texts name exist. The two branches that are open (#40 and this one) both change `docs/todo.md`; the second merge resolves the Current block by hand.
