# Commit summary: review fixes of Codex as the second reviewer

## Scope

The fixes of the Claude review of pull request #50 (`docs/codex-review`), review 5783057559: the lighter form, as the change is to the agreements, by the code review skill at high effort. That run had no verifying pass, so the agent tried to refute each of its eight findings itself before fixing anything. Five survived and are fixed; three are not.

## Changes (`AGENTS.md`)

1. **The draft/ready toggle reruns CI's smoke suite** (finding 1): CI runs on `ready_for_review`, so each request for a new Codex review also starts the smoke suite under the machine-wide lock. The bullet now says so and asks for a new Codex review once per round of fixes, not per fix commit. The procedure itself, the user's text, is kept.
2. **The merge gate** (finding 2): the last bullet of "Pull request review" names Codex's review too, as the new section does.
3. **Reading Codex's result** (finding 3): the `gh api` calls page with `--paginate` and include `pulls/<n>/reviews`, where a review's summary is posted.
4. **Editorial pull requests** (finding 4): Codex reviews every pull request, also a purely editorial one that needs no review of the agent's own.
5. **The identity** (finding 7): the comment review is posted by the agent's own GitHub App, which opened the pull request, not with the user's account (since 2026-11-04). This replaces the first known limitation of `commit-summary-codex-review.md`.

## Not fixed

- **Finding 5, the heading "Code Review Rules"** against a "Review guidelines" heading that Codex may look for: not verifiable here, and the heading is the user's text. Codex reads `AGENTS.md` as a whole; if its first reviews ignore the severities, the heading is renamed then.
- **Finding 6, installation values in the P0 rule:** a real gap, but the rules are the user's choice ("keep two or three"); put to the user as a possible third rule.
- **Finding 8, the draft flow told twice:** the Codex section is the user's text and reads on its own; the drift it warned of (finding 2) is fixed.

## Validation

Documentation only; no code, tests, fixtures, or configuration change, so no smoke run and no HealthyData commit apply. `git diff --check` is clean.
