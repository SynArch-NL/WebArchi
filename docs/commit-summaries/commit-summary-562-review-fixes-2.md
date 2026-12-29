# Commit summary: the record of a choice, after the review of #562

Refs #562, pull request #659.

## Scope

The last review of the pull request had two findings. One is about the record in ADR-0016, and is fixed here. The other is about the pull request's description and is answered there. The branch also gets `main`, which moved meanwhile.

## Main changes

- ADR-0016 says of the rule for a list that was not read yet that it was chosen in the pull request, within the issue. It no longer says that it was approved with that pull request, as the owner approves only changes to the files that hold the rules (#592).

## Archi

Nothing ported.

## Validation

- `pnpm docs:check` and prettier pass. No code changed; `main` merged without a conflict.
- With `main` merged in, the type check passes, and so do `untilRead.test.tsx`, `templates.test.tsx`, `keptContent.test.tsx`, `keptPlaces.test.tsx`, and `answeredAgain.test.tsx`.
- CI runs the whole of the checks, the smoke suite, and the GUI tests on the result.
