# Commit summary: the independent review before a pull request is ready

## Scope

HealthyData adopted, in its pull request #49 (`docs/agents-review-rule`, merged on 2026-10-28, agreed with the repository owner), a rule in its `AGENTS.md`: every pull request with code gets an independent review before it is marked ready or put forward for merging, by reviewer agents with one lens each and a second agent that tries to refute every finding; the outcome is named in the commit note; a documentation change with design decisions gets a lighter review, an editorial one none. On 2026-10-28 the user asked to take that rule over in this repository. Branch `docs/review-rule` from `main` at `6dbf63a`; documentation only.

## Changes

- **`AGENTS.md`, "Pull request review":** the opening sentence now requires the review before a pull request is marked ready or put forward for merging, also for a small change and also for one that a background agent built; a bullet describes the independence (one lens per reviewer agent, which together cover correctness and edge cases, security, tests, and documentation with this repository's agreements, and the refuting pass before anything changes); the review-fixes summary names the review and its outcome, and a pull request without fixes names them in its last workset's summary; a new bullet gives a documentation change with design decisions a lighter review of the same kind, posted the same way, and an editorial change none. What this repository already had stays: the comment review on GitHub with one inline comment per finding, the fixes in a separate commit with their summary, the replies and the resolution, and the merge by the user after green CI.
- **`docs/development-agreements.md` §11:** the bullet on reviews says the same in short.
- **`docs/todo.md`:** the decision in the table.

Where HealthyData names "the commit note (Verification or Remarks)", this repository names the commit summary, its own form of that note (ADR-0004). Where HealthyData speaks of reviewer agents in general, this repository names what does it today: Claude's code review skill at the high level, which runs several finders and a verifying pass, with a cross-AI review possibly on top.

## Validation

Documentation only; no code, tests, or fixtures change. The checks of `pnpm check` are not affected (Markdown is outside Prettier's scope here); `git diff --check` is clean and the files named here exist. Under the new rule this change makes a design decision about the agreements and gets one lighter review of the same kind, posted on the pull request; its outcome is in `commit-summary-review-rule-review-fixes.md` (this sentence replaced an empty heading that the first commit had left as a placeholder, which that review found as incomplete).

## Known limitations

- The rule describes what a review must do, not a tool. If a second AI reviews later, it takes the same lenses and the same refuting pass.
