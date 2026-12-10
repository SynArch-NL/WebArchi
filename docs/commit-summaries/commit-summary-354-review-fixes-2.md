# Commit summary: the second review fixes of the documentation preview bound (#354)

## Scope

The second own review of pull request #468, of its fix commit `742e329`, gave one finding (P3) after a refutation pass; two candidates were refuted by mutation runs. Comments only.

## Changes

- `apps/web/src/model/markdownPreview.ts` and `apps/web/src/model/PreviewCut.tsx`: the comments of `characterCount` said it counts characters as the reader does. They now say it counts code points, which is closer to what a reader counts than code units but not equal to it: a sequence joined by a zero width joiner, a flag, or a letter with a combining mark counts as several, and the cut may fall inside such a sequence. ADR-0022 already says "code points".

## Validation

- Prettier and ESLint on the two files: clean. `pnpm docs:check`: clean.
- No test run: comments only. HealthyData: no stack test in this round; the first round's smoke ran on `7befee5`.

## Known limitations

None new.
