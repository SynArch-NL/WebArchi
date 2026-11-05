# Commit summary: Codex as the second reviewer of every pull request

## Scope

On 2026-11-05 the user gave the agreement for Codex's review of pull requests and asked to put it in `AGENTS.md` at once. Until now `AGENTS.md` named a cross-AI review, "for example by Codex", as something that may be added later on top of the agent's own review (`commit-summary-review-rule.md`). Branch `docs/codex-review` from `main` at `00904ac`; documentation only.

## Changes

- **`AGENTS.md`, "Pull request review":** the sentence that a cross-AI review may be added later now points to the new section; the agent's own review stays as it was.
- **`AGENTS.md`, "Codex review"** (new, the user's text): Codex reviews every pull request after the agent's own review, as a second, independent reviewer. The draft gets the agent's review and its fixes; marking it ready starts Codex's automatic review (👀 while it runs, then P0/P1 findings as inline comments, or a comment that it found no major issues); the agent reads the result through `gh api` (author `chatgpt-codex-connector[bot]`), refutes or fixes each finding like one of its own, replies on each thread and resolves it; after fix commits a new Codex review is asked for by moving the pull request back to draft and marking it ready again, or by the user's `@codex review` comment; the pull request is reported ready only when both reviews are handled and CI is green; the merge needs the user's approval as code owner (`CODEOWNERS`, #49) and is done by the agent only on the user's explicit request.
- **`AGENTS.md`, "Code Review Rules"** (new, the user's text): the rules Codex applies here: committed secrets, tokens, or personal data (fixtures and tests included) are P0; a change that breaks the documented API or configuration contract without updating its documentation is P1.
- **`docs/development-agreements.md` §11:** the review bullet says the same in short.
- **`docs/todo.md`:** the workset, the decision, the next step, and the stale lines on #48, which was merged on 2026-11-03.

## Validation

Documentation only; no code, tests, fixtures, or configuration change, so no smoke run and no HealthyData commit apply. Markdown is outside Prettier's scope here; `git diff --check` is clean. As a change to the agreements it gets the agent's review in its lighter form on the draft pull request, and then Codex's review under the new rule.

## Known limitations

- The bullet of "Pull request review" on the comment review says the agent works with the user's account; since the move to its own GitHub App (2026-11-04) it posts as the App. Left as it is here, as it is a separate correction.
- Codex reviews pull requests through its own GitHub integration; whether it is enabled for this repository is the user's setting, which this change does not check.
