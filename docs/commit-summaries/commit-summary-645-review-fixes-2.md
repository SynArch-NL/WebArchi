# Commit summary: the full review of the version after an Undo, and its fixes (#645)

## Scope

The first review of pull request #703 was done by one reviewer for every angle, without anyone who tried to refute the findings. This repository asks for more of a change to code, so the whole change was reviewed again at its last commit: three reviewers with one angle each (correctness; security and tests; documentation and the rules of this repository), and then a separate reviewer who tried to refute each finding. Correctness, security, and the tests had no findings. Documentation had two (both P3), which held, and both are fixed here. No behaviour changes.

## Changes

- **ADR-0014** said that the Undo of an appearance default adds its feature at the end of the list. It does so for a format and an ARM setting. An appearance default goes among the other appearance defaults (#570). The comment of `withAppearanceDefaults` in `packages/core/src/appearance-defaults.ts` said a third thing, that it comes back in its place, which is not so when other features were stored after it. Both now say what the code does.
- **`docs/testing.md`** said of every case of `undo-versions.test.ts` that it compares the versions and makes the Redo. The case with the import does neither: it holds that each Undo is accepted. The text says so.

## Archi

Nothing ported.

## Validation

- Formatting, lint, the type check, and `pnpm docs:check` pass, and so do the tests of the appearance defaults and `undo-versions.test.ts`. Nothing but a comment and documents changed since the full `pnpm check`, which the pull request's CI runs again, with the smoke suite and the GUI flows. So no Trilibre commit was used.

## Known limitations

None beyond those of the earlier summaries.
