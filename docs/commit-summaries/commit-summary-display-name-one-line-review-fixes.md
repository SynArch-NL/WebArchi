# Commit summary: the review fixes of the display name on one line

Refs #165, #168.

## Scope

The agent's own review of pull request #166 at `edbf71f`, over the two commits since its first review (the full review: reviewers per angle, each finding then weighed against the code before anything was changed), left eight findings, posted on the pull request as a COMMENT review. This workset fixes all eight.

#168 is done in the pull request of #165 because the user asked for it there, in the conversation of 2026-11-21.

## The review and its outcome

| Finding | Outcome |
| --- | --- |
| A name of invisible characters in other categories than format characters counted as visible: a Hangul filler, the blank braille pattern, a combining grapheme joiner, a variation selector, half of a surrogate pair (P2) | Fixed: a name needs a letter, a digit, a punctuation mark, or a symbol that Unicode does not have ignored by default, and that is not the blank braille pattern. |
| A direction override in a name was stored, and turned round what follows the name on its line (P3) | Fixed: the controls that embed, override, or isolate the direction of text (U+202A to U+202E, U+2066 to U+2069) are left out of a name. |
| `POST /api/users` checked the name only in the store, after the check for mail and the hash of the password (P3) | Fixed: both users routes refuse the name first, with `400 ValidationFailed`, before the mail is asked for, a password is hashed, or a user is read. |
| `updateUser` checked the name inside its builder, after the lock and the reads (P3) | Fixed: it checks the name before anything is read, as `createUser` does. |
| A kept sign-in attempt recorded the name claim as given, so the admin's dialog was filled with what the provisioning would not have stored (P3) | Fixed: the attempt holds the name claim on one line, and none when it has no visible character. |
| The refusal reused `ValidationFailed` against its comment, and the description promised that code for an empty name too (P3) | Fixed: the comment of the code names this use, and the description says that an empty name or one without a visible character is refused with `400`. |
| The new test wrote invisible characters raw (P2) | Fixed: `display-name.test.ts` writes every such character as an escape, and names what each case holds. |
| The new test data added a name that reads as a person's (P3) | Fixed for the new lines: a made-up surname, and the new unit test names its user Mila Jansen. The uses in the files from before this pull request are left. |

Refuted before anything was changed:

- The provisioning stores the address as the display name for more claims, and the directory shows it: the directory shows every user's address to every signed-in user since ADR-0017 (9.2), the address as the name of a user without a name claim is the behaviour of before, and a tombstone keeps a display name by design.
- Only white space is trimmed at the ends: a format character at an end may belong to what shows, as the tags that end a flag do.

## The review of the fixes

The fixes change behaviour, so they got the agent's own review again before they were committed, in its lighter form. What it left, and what was done:

- A zero-width space at an end of a name kept the space beside it from the trim: fixed, the ends lose zero-width spaces with the white space; inside a name a zero-width space stays, as some scripts break their words with it.
- The description of the display name had lost the code of the refusal: fixed, it says that an empty name is refused by the schema and one without a visible character with `400 ValidationFailed`, and the description of `PATCH /api/users/:userId` names the code.
- The new test data still held the first name of before: fixed, the new lines of `access-store.test.ts` and `codes.test.ts` name their user Mila.
- No test showed that an attempt records no name for a claim without a visible character: added to `oidc-routes.test.ts`.
- Stays: other characters that draw nothing pass the test for a visible character (the object replacement character, for one); the limitation below. The marks of direction (U+200E, U+200F, U+061C) stay in a name: they are used in names of mixed direction and override nothing. The routes and the store each refuse a name, with one function and one text: the routes for the order of the refusals, the store for every writer.
- Stays, and reported to the user: the provisioning and a kept attempt take a name claim of any length, where the routes limit a name to 256 characters, as before this pull request.

## Changes

- `apps/app-api/src/access/display-name.ts`: the direction controls are left out, the test for a visible character is the stricter one above, and `DISPLAY_NAME_PROBLEM` holds the refusal's text for the store and the routes.
- `apps/app-api/src/access/store.ts`: `updateUser` checks the name first.
- `apps/app-api/src/routes/users.ts`: `POST /api/users` and `PATCH /api/users/:userId` refuse the name before anything else; the description of the display name follows.
- `apps/app-api/src/routes/oidc.ts`: the attempt and the provisioned user take the same one-line name.
- `apps/app-api/src/access/access-error.ts`: the comment of `ValidationFailed`.
- `packages/app-api-client`: the snapshot and the types with the new description.
- `docs/adr/README.md`: the row "A user's display name" names the direction controls.

## Tests

- `apps/app-api/test/display-name.test.ts`: the invisible names of the finding, the direction controls, and what stays (a joiner, a non-joiner, the tags of a flag, a variation selector after its symbol), all as escapes.
- `apps/app-api/test/access-store.test.ts`: a change of a user that does not exist is refused for its name.
- `apps/app-api/test/users-routes.test.ts`: without a mail transport an invisible name answers `400`, not `503`; a change of an unknown user with an invisible name answers `400`, not `404`.
- `apps/app-api/test/oidc-routes.test.ts`: a kept attempt holds a name claim with a line break on one line.

## Archi

Nothing ported.

## Validation

- `pnpm check`: the generated files, typecheck, lint, format, the dependency rules, the unit tests (253 files, 2945 tests passed, 1 skipped), and the performance tests.
- On a fresh smoke stack with HealthyData at `origin/main` `b9b68fa` (`pnpm healthydata:check`), in one session of the stack lock, removed afterwards:
  - `pnpm smoke:integration`: 151 of 151 steps passed;
  - the GUI tests of the session, the user administration, and single sign-on (`session.spec.ts`, `admin-users.spec.ts`, `sso.spec.ts`): 8 passed.
- Not run: the other GUI tests, as no screen changes; CI runs the whole suite on the pull request.

## Known limitations and follow-up

- What shows is judged by Unicode's categories, not by a font: a name of characters that no font draws would pass.
