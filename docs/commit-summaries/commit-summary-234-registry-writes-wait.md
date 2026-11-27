# Commit summary: writes of users and grants wait for each other in the app-api (#234)

## Scope

Issue #234. The branch is `fix/234-registry-writes-wait` from `main` at `cb63e14`, the merge of #236.

Every transactional write of users and grants replaces the access registry's triples (ADR-0016; `docs/end-user-authentication-plan.md`, section 2.3), so that two writes that meet are detected. A write that met another was built again, up to `CHANGE_ATTEMPTS` (3) times. When more writes came in at once than those attempts could absorb, a write lost all of them and answered `409 ConflictingChange`. Its message held internal IDs ("Another change of user <uuid> came in between"), which the web shows as it is. The parallel GUI suite (#232) met this, and ran the specs that write users and grants alone for it.

## Changes

- **The write queue** (`apps/app-api/src/access/registry.ts`):
  - `createWriteQueue` runs `work` once every write queued before it has ended, whether that succeeded or failed, in the order they came in.
  - `Registry.change` puts a change on the queue, then through the store's attempts. Every write that takes the registry's lock goes through it: the four of the grant store (`setGrant`, `removeGrant`, `cleanupOrphans`, `adoptOwnerless`) and the user writes of the access store (`createUser`, `changeUser` with every change of a user, `linkIdentity`, `unlinkIdentity`), and `ensure` at start.
  - The server makes one queue and gives it to both stores (`apps/app-api/src/server.ts`). A store without a queue makes its own, as the tests of one store do.
- **The optimistic check stays.** A write of another instance still replaces the registry in between and is met by the 409, as the existing race tests show: they simulate that instance with a second store over the same HealthyData.
- **The conflict a user reads** (`accessFailureOf` in `access-error.ts`): "Another change of <topic> came in between; try again". The topic names what was changed in the user's terms, without an IRI or ID: "the user", "the users", "the access to the model", or "the access to the models". The internal description stays for the other failures.
- **The GUI suite** (`tests/gui/playwright.config.ts`, `run-suite.mjs`):
  - the specs that write users, passwords, and grants (`session`, `admin-users`, `access`, `read-only`, `sso`, `touch-shell-account`) run in the parallel part;
  - the touch projects that ran alone are gone;
  - `live-updates.spec.ts` stays alone, for another reason: it shows another user's changes within 2 s, a time the other workers' writes would take from it;
  - the touch account flows run in three projects at the same time, so their addresses carry the project's name (`unique()`).
- **Documents:** `docs/testing.md` ("GUI tests"), and the registry's paragraph in `docs/end-user-authentication-plan.md`.

## Tests

`apps/app-api/test/access-write-queue.test.ts`:
- the queue runs one write at a time, in order, and goes on after a failure;
- ten writes of users and grants that come in at once all succeed (without the queue, seven of them answered `ConflictingChange`, checked once by hand);
- a write that loses every attempt to another instance answers the conflict for "the user" and for "the access to the model", with no IRI, URN, or UUID in its message.

## Validation

- `pnpm check` passed: 3197 unit tests, with 1 skipped, and the performance tests.
- On a fresh smoke stack, HealthyData at `origin/main` `f6071c6`:
  - `pnpm smoke:integration`: 151 of 151 steps passed;
  - `pnpm test:gui --trace off session admin-users access read-only sso touch-shell-account live-updates editing`: 37 passed with four workers, the specs that write users and grants among them and `touch-shell-account` in the three touch projects at the same time; and 3 passed alone (`live-updates`).
- The full GUI suite runs in the pull request's CI.

## Known limitations

- A slow write holds the writes of users and grants behind it until it ends. That can take the store's write limit per attempt, times the attempts, for every write ahead in the queue. (Corrected after the agent's review: this line first said "at most the store's write limit". The review fixes bound the wait for a turn, `commit-summary-234-registry-writes-wait-review-fixes.md`.) Reads do not wait: a sign-in waits only when it writes, as the first code that verifies an address does.
- Writes of two app-api instances can still meet, and one can still lose its attempts. The installations run one app-api.
- `docs/end-user-authentication-plan.md` counts `deleteModel` among the writes under the registry. The code deletes a model's grants with the model, without the registry's lock. This commit leaves that as it is, and the issue's text no longer counts it. (The review fixes correct the plan.)
