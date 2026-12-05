# Commit summary: the tests read the code from its own line

Refs #165.

## Scope

The external review of pull request #166 at `9460252` left one finding (P2): the three readers that take the code from a mail in the tests matched the first `code is <six digits>` anywhere in the text. Since the mail begins with a salutation that holds the display name, a user named with such a sentence would have had the number of the name read as the code, in the smoke suite, the GUI tests, and the app-api's route tests.

The finding could not be refuted: no test user has such a name today, but nothing kept one from getting it, and the fix is small. No product code changes.

## Changes

- `scripts/lib/mailpit.mjs` (`codeIn`), `tests/gui/mailpit.ts` (`codeFor`), and `apps/app-api/test/mail-codes.ts` (`latestCode`) read the code of the line "Uw code is <code>." alone, from its start to its end, with either line ending.

## Tests

- `scripts/lib/mailpit.test.mjs`: a salutation that holds "Uw code is 999999." or "code is 999999" is not taken for the code, a mail with CRLF line endings is read, and a mail without the Dutch line gives no code; a second test keeps the three readers on the same pattern.

## Archi

Nothing ported.

## Validation

- `pnpm check`: the unit tests among them (253 files, 2946 tests passed, 1 skipped).
- On a fresh smoke stack with HealthyData at `origin/main` `b9b68fa` (`pnpm healthydata:check`), in one session of the stack lock, removed afterwards, so that the readers met the mail as Mailpit gives it:
  - `pnpm smoke:integration`: 151 of 151 steps passed, the sign-ins by a mailed code included;
  - the GUI tests of the session, the user administration, and single sign-on (`session.spec.ts`, `admin-users.spec.ts`, `sso.spec.ts`): 8 passed.
- Not run: the other GUI tests; CI runs the whole suite on the pull request.
- The agent's own review is not repeated for this workset: it changes the tests' readers only, and no behaviour of the product.

## Known limitations and follow-up

None.
