# Commit summary: the second review fixes of the kept install variant (#370)

## Scope

The fixes of the agent's second own review of pull request #398 (issue #370), the full review of the commit of the first review fixes (`commit-summary-370-review-fixes.md`). After the refutation, three findings held, all P3. Two are fixed here, both in text only; one stays, as it is the behaviour of `main` and outside #370, and is follow-up work in [#401](https://github.com/SynArch-NL/WebArchi/issues/401).

## Findings and changes

- **A failed first start with `--profile` still stops the next update** (`docs/commit-summaries/commit-summary-370-review-fixes.md`, `docs/testing.md`): the first review fixes keep the default before the start, but a profile asked for with `--profile` only after it, so a first start with `--profile demo` that fails after OneDB's volume was made (a web certificate that comes late, for example) still leaves no kept variant, and the plain update that follows stops at the lost-variant guard. The stop is safe, but the summary of the first review fixes said that a failed first start no longer stops the next update and dropped the first summary's limitation. That statement now names a first start without `--profile`, and points here; the limitation is listed again below, and `docs/testing.md` ("What `.cache/` holds") describes the case beside the failed first start without a flag. The code is unchanged: keeping a flag's profile before a first start would let a failed start switch the variant of later updates, which the keep after the start avoids.
- **`chooseProfile`'s header** (`scripts/lib/install-profile.mjs`): it said that `keepProfile` keeps a profile once the stack has installed it, which no longer holds for the default, kept before the start. It now says that the default is kept before the start and every profile once the stack has started, so that a kept file is no proof that an installation ran, as `keepProfile`'s own header says.

## Not fixed

- **A `--profile demo` update that fails after the installer ran keeps the old variant** (`scripts/stack.mjs`): when the installer has installed the demo model and the start fails later, for example at the web's certificate, the kept file still names `empty`, and the plain update that `docs/testing.md` advises once the certificate is there removes the demo model again. `main` behaves the same (it kept a flag's profile only after a successful start, too), and #370 is about a kept file that is lost, not one that is stale, so this stays outside this pull request: [#401](https://github.com/SynArch-NL/WebArchi/issues/401).

## Validation

- `pnpm check` passes on this commit's tree (texts only: a document, a commit summary, and a comment in `scripts/lib/install-profile.mjs`).
- No targeted tests or mutations: no behaviour changed. No stack was started and no smoke run was done; no HealthyData commit was used.

## Known limitations and follow-up

- A preview that has data and never chose a variant has no kept file yet, so its first update after this change stops once and asks for the variant (`-- --profile empty` for a preview that ran on the default, `-- --profile demo` when in doubt, which removes nothing).
- A first start with `--profile` that fails after OneDB's volume was made keeps no variant, so the plain update that follows stops and asks for it once.
- A `--profile` update that fails after the installer ran keeps the earlier variant, so a plain re-run installs that one again, which removes a demo model that the failed update installed ([#401](https://github.com/SynArch-NL/WebArchi/issues/401)).
