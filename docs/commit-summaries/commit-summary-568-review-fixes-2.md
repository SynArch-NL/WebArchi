# Commit summary: the full review of the moves by the arrow keys behind a refused edit, and its fix (#568)

## Scope

The first review of pull request #702 was done by one reviewer for every angle, without anyone who tried to refute the findings. This repository asks for more of a change to code, so the whole change was reviewed again at its last commit: three reviewers with one angle each (correctness; security and tests; documentation and the rules of this repository), and then a separate reviewer who tried to refute each finding. Correctness, security, and the tests had no findings. Documentation had one (P3), which held and is fixed here. No behaviour changes.

## Changes

- **ADR-0014**, the known limitation of the moves just before another edit: they are lost at the refusal of that edit however late it comes. What counts is that the edit is asked for before the keys rest. The text said that the refusal has to come before the keys rest too, and so did the summary of the first review's fixes.

## Archi

Nothing ported.

## Validation

- Tried in the classic shell, with the refusal after 100 ms and after 900 ms, and a drag and Default Size as the edit: each time the moves are dropped and counted.
- `pnpm docs:check` and the formatting pass. Nothing but documents changed since the full `pnpm check`, which the pull request's CI runs again with the smoke suite and the GUI flows. So no Trilibre commit was used.

## Known limitations

The one named above.
