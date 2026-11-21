# Commit summary: a display name is stored as one line with a visible character

Closes #168. Refs #165.

## Scope

The review of pull request #166 found that the rule "a display name is one line of printable text" held only where the mail with a one-time code wrote the name, and that the mail needed a word ("gebruiker", "user") in the place of a name that showed nothing. The user decided on 2026-11-21 to fix it where the name is stored and to make the display name mandatory beside the address, so that the mail needs no such word.

## Changes

- `apps/app-api/src/access/display-name.ts` (new): `oneLineName` writes a name on one line (every run of white space and control characters is one space, the ends trimmed) and answers nothing for a name without a visible character, such as one of zero-width characters alone. A format character inside a name, such as a joiner, stays.
- `apps/app-api/src/access/store.ts`: `createUser` and `updateUser` store the display name through it and refuse one without a visible character with `ValidationFailed`. Every writer goes through the store: the users routes, the provisioning from single sign-on, and the bootstrap.
- `apps/app-api/src/routes/users.ts`: the display name of `POST /api/users` and `PATCH /api/users/:userId` has one schema that describes the rule. It was mandatory at a creation already (a string of 1 to 256 characters); a name of spaces or of invisible characters alone now answers `400 ValidationFailed` with "The display name needs a visible character", which the web's user dialog shows as it shows every reason of the app-api.
- `apps/app-api/src/routes/oidc.ts`: the provisioning stores the name claim on one line, and the address for a claim without a visible character, as it did for none.
- `apps/app-api/src/access/codes.ts`, `apps/app-api/src/routes/session.ts`: `codeMail` takes the user, and no longer writes "gebruiker" or "user". A name stored before this rule is still written on one line, through the same function, and the address stands in for one without a visible character.
- `packages/app-api-client`: the OpenAPI snapshot and the generated types carry the display name's description (`pnpm generate:app-api-client`).
- `docs/adr/README.md`: the row "A user's display name".

No migration: stored names are left as they are, and the mail's guard covers them. The web needs no change: its dialog requires the field and trims it, and shows the app-api's reason for a refusal.

## Tests

- `apps/app-api/test/display-name.test.ts` (new): plain names, runs of white space and control characters, names without a visible character, and a joiner inside a name.
- `apps/app-api/test/access-store.test.ts`: a create and a change store the name on one line, and refuse one without a visible character.
- `apps/app-api/test/users-routes.test.ts`: `POST /api/users` without a display name, with an empty one, with a space, and with a zero-width space answers `400`, the last with `ValidationFailed` and its reason; `PATCH` stores a name with a line break on one line and refuses a zero-width space.
- `apps/app-api/test/oidc-routes.test.ts`: the provisioning stores a name claim with a line break on one line, and the address for a claim of a zero-width space.
- `apps/app-api/test/codes.test.ts`: the mail writes a name with line breaks on the salutations' lines, and the address for a name without a visible character.

## Archi

Nothing ported.

## Validation

- `pnpm check`: the generated files, typecheck, lint, format, the dependency rules, the unit tests (253 files, 2944 tests passed, 1 skipped), and the performance tests.
- On a fresh smoke stack with HealthyData at `origin/main` `b9b68fa` (`pnpm healthydata:check`), in one session of the stack lock, removed afterwards; the run also covers the workset before this one (`commit-summary-code-mail-text-address.md`):
  - `pnpm smoke:integration`: 151 of 151 steps passed;
  - the GUI tests of the session, the user administration, and single sign-on (`session.spec.ts`, `admin-users.spec.ts`, `sso.spec.ts`): 8 passed;
  - the newest mail in Mailpit, read through its API: both letters with the user's display name, and the web's address at the end of its line without a full stop.
- Not run: the other GUI tests, as no screen changes; CI runs the whole suite on the pull request.

## Known limitations and follow-up

- Names stored before this change are not rewritten; a change of such a user's name stores the new one by the rule.
