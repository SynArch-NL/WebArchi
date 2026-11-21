# Commit summary: the mail with a one-time code is a letter to the user, in Dutch and English

Closes #165.

## Scope

The mail that carries a one-time code (ADR-0017) was three short English lines without a salutation or a closing. It becomes a letter in Dutch that addresses the user by the display name, with its English translation below it in the same mail, for both of its uses: the sign-in by code and the verification of an address at a password sign-in. Only the subject and the text change; the codes, their limits, the transports, and the readers of the code in the tests stay as they were.

The mail is now:

```text
Subject: Uw aangevraagde WebArchi inlogcode.

Beste <display name>,

Hierbij verzenden we uw aangevraagde code om in te loggen op WebArchi.
Uw code is <code>.
Deze is 10 minuten geldig. Gebruik hem om in te loggen op <web address>.

Als u de code niet verzocht hebt kunt u deze mail als niet verzonden beschouwen.

Met vriendelijke groeten,

WebArchi

----------

Dear <display name>,

We are sending you the code you requested to sign in to WebArchi.
Your code is <code>.
It is valid for 10 minutes. Use it to sign in at <web address>.

If you did not request the code, you can disregard this mail.

Kind regards,

WebArchi
```

## Decision

The mail is Dutch, with its English translation below it, while the interface stays English (ADR-0013): the user's decision of 2026-11-21, asked because the text was given in Dutch and the interface's language is a decision of its own. The Dutch letter is the user's text; the translation and the line between the two are the agent's. The subject is the given Dutch one alone. It is a row in the decision table of `docs/adr/README.md`. A language per user or installation would come with a second language of the interface, which ADR-0013 plans only when it is asked for.

## Changes

- `apps/app-api/src/access/codes.ts`: `codeMail` takes the user's display name and writes the new subject and text.
  - The display name is written on the two salutations' lines only: every run of white space and control characters in it becomes one space, so that a name with line breaks adds no lines of its own to the mail. A name that is empty after that is written as "gebruiker" and "user".
  - The line between the letters is ten hyphens, not `-- `, at which a mail client begins a signature and may fold away what follows.
  - The web's address is `WEBARCHI_PUBLIC_WEB_URL`, as before, now written without the slash of a bare origin, since the sentence's full stop follows it; an address with a path is written whole. No address is written into the code.
  - The validity still follows `CODE_TTL_SECONDS`.
  - The mail stays plain text and carries no link that signs in.
- `apps/app-api/src/routes/session.ts`: `sendCode` passes the user's display name.
- `docs/adr/README.md`: the row "The language of the mail with a one-time code".

Left out, compared with the earlier text: that the code is for one sign-in, and that nobody can sign in without it. The behaviour is unchanged; the given text does not say it.

## Tests

- `apps/app-api/test/codes.test.ts`: the whole mail as written, both letters, with the web's address once in each, no link that carries the code, and no signature line; an address with a path, and the sentence left out of both letters without an address; a display name with line breaks, a line separator, a control character, and a tab stays on the salutations' lines, and an empty one becomes "gebruiker" and "user".
- `apps/app-api/test/session-routes.test.ts`: a code request mails the new subject and, in both letters, the user's display name, the code, the validity, and the web's address.
- `apps/app-api/test/mailer.test.ts`, `apps/app-api/test/graph-mailer.test.ts`, `scripts/lib/mailpit.test.mjs`: their example mails follow the new text.
- The readers of the code (`apps/app-api/test/mail-codes.ts`, `scripts/lib/mailpit.mjs`, `tests/gui/mailpit.ts`) are unchanged: they read `code is <six digits>`, which the sentence "Uw code is <code>." still holds, and the translation's "Your code is <code>." after it with the same code. The smoke suite and the GUI tests therefore read the code from the new mail through Mailpit.

## Archi

Nothing ported.

## Validation

- `pnpm check`: the generated files, typecheck, lint, format, the dependency rules, the unit tests (252 files, 2939 tests passed, 1 skipped), and the performance tests.
- On a fresh smoke stack with HealthyData at `origin/main` `b9b68fa` (`pnpm healthydata:check`), in one session of the stack lock, removed afterwards:
  - `pnpm smoke:integration`: 151 of 151 steps passed, the sign-ins by a mailed code included;
  - the GUI tests of the session (`tests/gui/specs/session.spec.ts`): 3 passed, both of them that read a mailed code included;
  - the newest mail in Mailpit, read through its API: the subject and both letters as above, with the user's display name and the smoke web's address without a closing slash.
- Not run: the other GUI tests, as no screen changes; CI runs the whole suite on the pull request.

## Known limitations and follow-up

- Every user gets both letters; there is no language choice (the decision above), and the subject is Dutch for every user.
- The mail's wording speaks of a requested code also when a password sign-in sends it to verify the address: the user did not ask for that code by name, though it follows from the user's own sign-in (#167).
- A preview shows the new mail only when it has a mail transport; the smoke stack's Mailpit always shows it.
