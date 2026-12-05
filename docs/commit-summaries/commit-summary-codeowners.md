# Commit summary: code owner for main

## Scope

`.github/CODEOWNERS` makes the repository owner (SynArch-NL) the code owner of every file. Together with the repository ruleset `main-via-pr`, which requires one code-owner approval given after the last push, nothing reaches `main` without the owner's approval (decision B10 in `devbox-ops`, `migratie/PLAN.md`). Agents merge only on the owner's explicit request, after their approval.

## Changes

- `.github/CODEOWNERS`: `* @SynArch-NL`.

## Validation

- The rule was tested on a disposable repository on 2026-11-04: a pull request opened by an automated contributor cannot be merged without the owner's approval; after the approval it can; a push after the approval blocks the merge again; the owner merges without a bypass.
- No code changes; no tests are affected.

## Remarks

- Until the agents work under their own GitHub Apps, their pull requests are opened under the owner's account, which cannot approve its own pull request; the owner then merges with the ruleset bypass.

A person's name in this summary was replaced on 2026-12-04 (#291).
