# Commit summary: the review fixes of the kept install variant (#370)

## Scope

The fixes of the agent's own review of pull request #398 (issue #370), the full review of its first commit (`commit-summary-370-kept-variant-lost.md`). After the refutation, three findings held, all P3; three candidates were refuted (that `AGENTS.md` and the update's step list in `docs/testing.md` should name the new stop, and that the first summary leaves the result of `pnpm check` to the pull request). All three findings are fixed here; none stays.

## Findings and changes

- **Keeping the default after a start had no test** (`scripts/stack.mjs`): with the old condition `if (source === 'flag')` back, every test passed. The stand-in for Docker in `scripts/lib/stack-command.test.mjs` gets a switch, the file `starts`, with which the start of the whole stack succeeds too, so that `up` reaches the keep of the profile and fails after it, at the export of the scripts' certificate. Two new cases: a plain first start keeps `empty` and its next update, now with OneDB's volume, takes the kept default without a flag; and a profile asked for with `--profile demo` is kept once the stack started and not after a failed start. The first summary's known limitation that this keep had no test is resolved.
- **A failed first start left no kept variant** (part of the same finding, and the first summary's second known limitation): `up` now keeps the default before the stack changes, after every refusal and with the generated secrets, as the default comes only without OneDB's volume, so with no demo model it could remove. A first start without `--profile` that fails after the volume was made no longer stops the next update for a lost variant; a first start with `--profile` still does (`commit-summary-370-review-fixes-2.md`). A profile asked for with `--profile` is still kept only after a successful start, so a failed update does not switch later ones; the keep after the start stays for every profile.
- **The stop message** (`scripts/lib/install-profile.mjs`): it said that the preview holds a demo model, which a preview that ran on the default never had, and offered `--profile demo` and `--profile empty` as equal answers. It now says that `empty` would remove the demo model if the preview has one, that `--profile demo` keeps a demo model that is there and installs it when it is missing, so it removes nothing, and that `--profile empty` removes a demo model. The unit test checks those phrases. `docs/testing.md` ("What `.cache/` holds") says the same, and that the default is kept before the start.
- **No command-level first start without a kept file** (`scripts/lib/stack-command.test.mjs`): `previewFiles()` wrote the kept variant for every case. It is now written by `volumes('preview')`, as a preview with data keeps one, so the first-start cases run without it again; the first case checks that its profile is the default after Docker was asked for OneDB's volume, and the case of a first start that a missing setting stops checks that the settings stopped it, not the variant.

## Validation

- `pnpm exec vitest run scripts/lib/install-profile.test.mjs scripts/lib/stack-command.test.mjs`: 81 tests pass.
- Mutations of `scripts/stack.mjs`, each run against `stack-command.test.mjs`: the first commit's code (no keep before the start, the keep after it for `--profile` only) and the keep before the start removed each fail the case of the plain first start; the keep after the start removed fails the case of the profile asked for; `chooseProfile` told that OneDB's volume is always there (`volumePresence: () => 'present'` in `prepareStart`) fails six cases, the first-start cases among them, which passed with it before this fix.
- `pnpm check`: see the pull request, as the summary is part of the commit the check runs on.
- No stack was started and no smoke run was done: the fixes change the scripts' unit tests, the preview's start, and a document, not the app-api, the web, or the smoke suite. No HealthyData commit was used.

## Known limitations and follow-up

- A preview that has data and never chose a variant has no kept file yet, so its first update after this change stops once and asks for the variant (`-- --profile empty` for a preview that ran on the default, `-- --profile demo` when in doubt, which removes nothing).
