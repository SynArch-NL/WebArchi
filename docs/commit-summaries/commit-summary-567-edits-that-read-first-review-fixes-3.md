# Commit summary: fixes of the third review of the edits that read first (#567)

Refs #567. The third review of pull request #676 looked at [the fixes of the second one](commit-summary-567-edits-that-read-first-review-fixes-2.md). It had 3 findings, all P3 and all about texts, and none about what the code does. None could be refuted, and all are fixed.

- **ADR-0014 said in two more places that the upload of an image has a limit.** That is so for its dry run, and not for the second upload, which the edit itself makes of an image that the model does not hold yet. Both places say it now.
- **The comment on the wait of a sign-out** (`apps/web/src/session/session.ts`) said the same. An image that still waits for its dry run after fifteen seconds is not stored, and the user is told. An edit that was sent by then is waited for, as every edit is.
- **The pull request gave a number of source lines** that the second fixes had made wrong. It has the number of now.

## Archi

Nothing ported.

## Validation

- Only a comment and documents changed. Checked again: the formatting, the lint of the file, and `pnpm docs:check`, all green. `pnpm check` as a whole was green at the commit before this one (9,813 tests), and the pull request's CI runs it again with the smoke and the GUI suite, which ran last with Trilibre `main` at `fd524bf`.

## Known limitations

Those of [the second fixes](commit-summary-567-edits-that-read-first-review-fixes-2.md).
