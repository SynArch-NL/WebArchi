# Commit summary: the fourth external review of the event streams

Refs #145. The external review of pull request #146 at `0731b6f`, its last, had one P2 finding, fixed here.

## Fixed

- **"Recheck buffered access before sending hello"** (`apps/app-api/src/routes/model-events.ts`).
  - The check of the caller's access at the opening ran beside the read of the last change. A grant taken away after that check, while the read still ran, was only kept for after `hello`. The caller first got `hello` with the model's last change, and only then `access` and the end of the stream.
  - The stream now counts the changes of the caller's grant heard while it opens. As long as one came after the last check, it checks again before it tells anything of the model, and answers `403 Forbidden` when the caller may no longer read it.
  - Changes of another user's grant do not count.
  - The changes heard are still told after `hello` as before. An `access` among them makes the client read its access again.
  - Test (`apps/app-api/test/model-events.test.ts`): a grant taken away during the read, after a first check that passed, answers `403` without `hello`, after a second check.

## Archi

Nothing ported.

## Validation

- `pnpm check`: generation, types, lint, format, dependency rules, unit and performance tests.
- CI runs the smoke suite and the GUI tests on this head.
- The run of the first commit on the smoke stack used HealthyData `main` at `6435479`: 151 of 151 steps, 126 of 126 flows.
- This head is not reviewed by the external reviewer, whose four reviews of the pull request are used. The own review of the commits since its last one is on the pull request.
