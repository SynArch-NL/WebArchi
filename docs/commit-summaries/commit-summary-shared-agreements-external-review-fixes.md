# Commit summary: the shared block after the external review

## Scope

The block changed in its central source after the external review of the pull requests that add it.

## Changes

- `AGENTS.md`, block "Shared agreements": follows its source. `--disable-auto` no longer contradicts the rule on merging, secrets may also live in a secret store, secrets and real personal data are removed and never accepted, and the rule on the environment covers new text.
- Stays: `docs/todo.md` is not updated in this pull request, as it is the state of the project's own work.

## Validation

- Documentation only; `*.md` is outside the format check. No tests or stacks. No HealthyData commit used.
- The block equals its source byte for byte.

## Known limitations and follow-up

- None.
