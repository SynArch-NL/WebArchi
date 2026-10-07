# Commit summary: iteration 3, pull request reviews on GitHub

## Scope

Workset 1 of iteration 3, at the user's request: the review of every pull request is posted on GitHub, not only reported in the chat. It also starts iteration 3 on the new branch `iteration03` in `docs/todo.md`.

## Main changes

- **`AGENTS.md`, section "Pull request review":** the agent posts the review as a GitHub pull request review (`gh api`, event `COMMENT`), with a summary marked "Claude review" in the body and one inline comment per finding, including the failure scenario. Because the agent works with the user's GitHub account and GitHub does not allow approving or requesting changes on an own pull request, it is always a comment review and never a formal approval. After the fixes, every inline comment gets a reply with the fix commit (or the reason it was not fixed), and fixed threads are resolved.
- **`docs/development-agreements.md` §11:** the same agreement in short.
- **`docs/todo.md`:** iteration 3 on branch `iteration03`; workset 2 refines the iteration.

## Applied to pull request #3

Pull request #3 (iteration 2) was merged before this rule existed. At the user's request its review was posted afterwards: [review 5444944731](https://github.com/SynArch-NL/WebArchi/pull/3#pullrequestreview-5444944731) on commit `99d4fdd`, with fifteen inline comments that each name the fix in `faca21b`; all fifteen threads are resolved.

## Affected Archi sources

None.

## Validation

- Documentation only: `git diff --check` and the relative Markdown links checked.
- **Smoke tests:** not affected. **Preview:** no update needed.

## Limitations and follow-up

- A reviewer with its own GitHub identity (for example the Claude Code GitHub Action, or Codex for the cross-AI review) needs an API key as a repository secret and is a separate decision.
