# Commit summary: iteration 20, workset 6b, the matrix and the fixtures

## Scope

Workset 6b of iteration 20 (end-user authentication, authorization, and HTTPS; ADR-0016; the plan's section 2.8), on branch `iteration20`, the sixth workset of pull request B, on the grants of workset 6a: the smoke suite proves the authorization as every role. Five role users of the suite (a user without a grant, a reader, an editor, an owner, and a model admin) call every operation of the OpenAPI document; the read smoke runs as the reader and the operations smoke as the editor; the list per role, the editor's provenance, the owner's grant of an import, two concurrent creates of one username, the limit on failed logins behind a forged `X-Forwarded-For`, and the admin's takeover of a deleted user's model each get a step. The app-api authorizes before it validates. The web's frozen fixtures are re-recorded with the signed-in recorder.

## Refinement of this workset

- **The authorization moved from `preHandler` to `preValidation`:** a caller without the right to a route is refused before anything of its request is looked at, which is the safer order, and the matrix can call every mutation as the roles that must be refused without a body. Nothing else observes the order: the response hooks and the actor are as before.
- **The oracle of the matrix is a pure, unit-tested table** (`scripts/lib/access-expectations.mjs`, tested against the plan's section 2.2 per declaration and role), so the suite rests on what the plan says, not on what the app-api happens to answer. A read as a sufficient role must not be refused (anything but 401 and 403, so a 404 for a made-up ID passes); a mutation is called only as the roles that must be refused, so the matrix changes nothing.
- **The role users are kept, the throw-away users are not:** the five role users have one fixed, documented password (`SMOKE_ROLE_PASSWORD`, a non-secret of the smoke stack as its others are) and are created once; a later run finds them (`409 UsernameTaken`) and signs them in. The users of the concurrent-create, login-limit, and takeover steps are made per run and deleted as tombstones.
- **The read smoke and the operations smoke keep their code:** the suite's session helper lends them another token (`useToken` of `scripts/lib/app-api-session.mjs`) while they run, after the admin has given the reader `reader` on the demo model and the kitchen sink and the editor `editor` on the imported Archisurance. The models the editor imports during the operations smoke are the editor's: the cleanup, run as the admin, meets a `403` and then gives the admin `owner` visibly, as a grant administrator does (decision 5.11), before it deletes them.
- **The measurements stay the admin's** (the plan's row said "as their roles"): they measure, and the admin owns what they create; the plan's row is corrected.
- **The first stack runs of worksets 3 to 6b found four things in the suites, none in the app-api:** the read smoke's call budgets counted no access calls (every read of a model now pays one search for the caller's role and, once per 30 s, two reads of the user and its credential: `ACCESS_CALLS = 3` in `read-smoke.mjs`, added to every budget, and the tree path's exact count became a bound); a smoke step checked the actor of a change right after the creation, where a model carries its creator as provenance and no last change yet (the steps rename first); three GUI tests imported a model through `request` without the web's origin (`403 CrossOrigin`); and the admin's token the roles step kept died with the suite's "sign out everywhere" (the matrix takes the suite's renewed token). `Retry-After` counts the seconds left of the minute, which the login-limit step accepts.
- **The login limit is proven per username,** five failures and a sixth `429 TooManyAttempts` with `Retry-After` for the rest of the minute, also behind a forged `X-Forwarded-For`, which the app-api ignores from any address but the web's (the plan's "a forged X-Forwarded-For that does not reset the limit"); the limit per address, fifty failures, is not provoked.

## Changes

- `apps/app-api/src/app.ts`: the authentication and the authorization run in `preValidation`.
- `scripts/lib/app-api-session.mjs` (+ test): `useToken`. `scripts/lib/app-api-secrets.mjs`: `SMOKE_ROLE_USERS`, `SMOKE_ROLE_PASSWORD`.
- New `scripts/lib/access-expectations.mjs` (+ test): `expectedAnswer`, `pathWithIds`. New `tests/integration/access-matrix.mjs`: the matrix as one step over `GET /api/docs/openapi.json`.
- `tests/integration/smoke-suite.mjs`: the roles step; the reader's grants and the read smoke as the reader; the editor's grant and the operations smoke as the editor; the matrix model with its template, the matrix, the list per role, the editor's provenance, the owner's import, the concurrent create, the login limit, the takeover, and the end of the matrix model; the cleanup's self-grant; the JSON helpers moved up; the actor checked after a rename. `tests/integration/read-smoke.mjs`: `ACCESS_CALLS` in every budget.
- `tests/gui/specs/formatting.spec.ts`, `specs/validator.spec.ts`, `measure/view-open.spec.ts`: the web's origin on their imports through `request`.
- `apps/web/test/fixtures/archisurance.ts`, `operations.ts`, `validation.ts`: re-recorded with the signed-in recorder on the smoke stack (`scripts/record-web-fixtures.mjs`): the actor of the operations is the admin's user IRI instead of `actor/local`, with the versions and times of the recording; `access` as the app-api answers it.
- Documentation: `docs/testing.md` (the rows, the roles in "The app-api's end users"), `docs/end-user-authentication-plan.md` (the row of workset 6b).

## Archi sources

None.

## Validation

- `pnpm typecheck`, `eslint` on `apps/app-api`, `scripts`, `tests/integration`, and `tests/gui`, `pnpm format:check`, `pnpm depcruise`: clean. `vitest run apps/app-api scripts/lib` on 2026-10-31: all tests pass, the oracle's 2 and the helper's 6 included; `vitest run apps/web packages/editing` with the re-recorded fixtures: pass.
- **The stack runs of 2026-10-31,** the first of worksets 3 to 6b, on a clean smoke stack (`pnpm stack:test:up`, under the machine-wide lock, the stack down afterwards) with HealthyData `main` `7a96e79`, after pull request A merged:
  - run 1: 114 of 134 smoke steps (the four findings above, and the steps that depend on the roles skipped), 101 of 104 GUI tests (the three imports without the origin); the fixtures recorded;
  - run 2: 131 of 135 smoke steps (two budgets still one credential read short, and the admin's stale token in the matrix and the list per role), 104 of 104 GUI tests; the fixtures recorded again, which is the recording that is committed;
  - run 3: 134 of 135 (the `Retry-After` of 59);
  - run 4: 135 of 135 smoke steps, the matrix with 320 answers over 55 operations as 7 roles included.
  - The GUI tests of run 2 ran on the same code as run 4 but for the two smoke-suite fixes after it, which touch no GUI test.

## Known limitations and follow-up

- The limit per client address (fifty failures) and the forced password change of a role user are not provoked by the suite.
- The web shows nothing of the roles yet (worksets 8a and 8b); the GUI tests run as the admin, who owns what they import.
