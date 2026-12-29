# Commit summary: two choices of #574, decided by the owner

Refs #574, pull request #660.

## Scope

The pull request put two choices before the owner, as they differ from the issue or from what WebArchi did. The owner decided both on 2026-12-29, as they were built.

## Main changes

- ADR-0014 names the owner's decision at both:
  - the edits of a view made after a nesting or a move that is not made are dropped with it, with one message;
  - a paste right after a copy that failed or came too late is not made, with a notice.
- The issue's scope and acceptance criteria say the same.

## Archi

Nothing ported.

## Validation

- `pnpm docs:check` and prettier pass. No code changed.
- `pnpm check` passed on the branch with `main` merged in before this commit: 9,055 unit and component tests (2 skipped), and the 32 of the performance suite.
- CI runs the smoke suite and the GUI tests on the result.
