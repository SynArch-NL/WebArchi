# Commit summary: the mail's address without a full stop, and one text for both uses

Refs #165.

## Scope

Two decisions of the user on the open points of pull request #166, both of 2026-11-21:

- The web's address in the mail with a one-time code is no longer followed by a full stop. The review had left that finding as it was, since the sentence was the given text; the user now asks to remove it.
- The mail keeps one text for its two uses for now (#167). An account exists only once an admin has registered its address, and an address that is no user's gets no mail, so the text of a requested code also serves the verification of an address at a password sign-in.

## Changes

- `apps/app-api/src/access/codes.ts`: both letters end the sentence with the address, "Gebruik hem om in te loggen op <web address>" and "Use it to sign in at <web address>", at the end of its line with nothing after it.
- `docs/adr/README.md`: the row "The mail with a one-time code" (before: "The language of the mail with a one-time code") also records the one text for both uses.

No code changes for #167: the app-api already mails a code only to a user. A code request for an address that is no user's, or a disabled user's, answers `202` as any other and mails nothing; a password sign-in for such an address is refused before any mail (`apps/app-api/src/routes/session.ts`). The address verification itself stays as ADR-0017 has it: an address that an admin registered is verified by the first code entered for it.

## Tests

- `apps/app-api/test/codes.test.ts` and `apps/app-api/test/session-routes.test.ts`: the address ends its line in both letters, with a port, with a path, and through a code request.
- `apps/app-api/test/session-routes.test.ts`: the code request for an address that is no user's now shows that no mail at all went to it, where it showed before that no mail with a code did.

## Archi

Nothing ported.

## Validation

- `pnpm check`.
- The smoke run follows at the next workset of this pull request, which ships with this one; its commit summary (`commit-summary-display-name-one-line.md`) names the run and the HealthyData commit.

## Known limitations and follow-up

- #167 is closed as not planned with this decision. A text of its own for the verification becomes work again when accounts can come from anything else than an admin's registration.
