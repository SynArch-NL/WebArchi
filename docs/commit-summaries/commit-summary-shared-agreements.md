# Commit summary: shared agreements in AGENTS.md

## Scope

`AGENTS.md` gets the block of shared agreements that all repositories of this organisation carry. The block is maintained centrally.

## Changes

- `AGENTS.md`: the block "Shared agreements" before "Code Review Rules", with the pointer to the development environment's own instructions.
- `AGENTS.md`, "Reviews on the pull request": the numbered steps go, as the block covers them. What belongs to this project stays: CI on a draft, "Claude review", the commit summaries of review fixes, and when a thread is resolved.
- The agent no longer merges by itself on the user's request: the block allows auto-merge only.
- `AGENTS.md`: the comment above the review rules names no tool.

## Validation

- Documentation only; `*.md` is outside the format check. No tests or stacks. No HealthyData commit used.
- The block equals its source byte for byte.

## Known limitations and follow-up

- `docs/todo.md` is not updated: this is not a workset of the project.
