# Commit summary: an event stream tells nothing that came after the caller's grant was taken away (#383)

## Scope

Issue #383, a finding of the review of pull request #379 (#323). ADR-0019 ends a stream when the caller may no longer read the model, and since #323 the changes heard while a check of access runs are held until it passes. Two paths of `apps/app-api/src/routes/model-events.ts` still told a revoked caller something while a check was under way:

- **A held change was replayed before a queued check.** A check runs; the grant is taken away, which only queues a second check; another tab changes the model, which is held. The first check, whose read of the grant began before the revocation, answers yes and replayed every held change, the one after the revocation included; only then did the queued check answer no and end the stream.
- **`deleted` was told at once during a check**, and the stream ended, whatever check was pending or queued: it told a caller who may no longer read the model what no read would, that the model was deleted.

## Changes

1. **`checkAgain`** (`apps/app-api/src/routes/model-events.ts`): the checks asked for while one runs follow it as one run, and what is held stays held until the last of them has passed.
   - A check that passes while another is queued tells nothing: neither the held changes nor its `access`, which the next check tells in its place (the queued check announces when either of them did).
   - The last check that passes tells one `access` when a change of the grant asked for one of the run, then what is held in its order.
   - A check that answers no, or fails, drops everything held and the queued check: the stream ends with `access` alone.
2. **`heard`**: a `deleted` heard during a check is held like a `change`. Told when the run passes (after what was held before it), and the stream then ends; never told when a check answers no.
3. **The opening (`early`)** was looked at and is right: the opening checks again while a change of the grant was heard since its last check began, so what is told after `hello` was heard before a check that began after the last change of the grant heard, and passed. An `access` among those changes starts a check after `hello` again, behind which the later ones of them are held. A test now shows the opening with a change of the grant during its second check (below); the code is unchanged.
4. **ADR-0019** is amended with "What a stream tells during a check", `deleted` included.

### Tests

- `apps/app-api/test/model-events-held.test.ts`, 14 tests (7 before):
  - "are never told when they come during a second check, which a change of the grant asked for meanwhile, and that one answers no" is adjusted. It left open whether the first check's change is told before the second check answers (#323 review). It now asserts that nothing is told while the second check runs, not even `access`, and that the stream ends with `access` alone: the change of the first check is never told, as the second check answered no.
  - New: the same run when the second check passes (one `access`, then both changes in their order); the first acceptance criterion (grant change, second grant change, model change, yes, no: only `access`); a periodic check with a change of the grant during it; `deleted` during a check that answers no (only `access`), that passes (`access`, the change before it, `deleted`, the end), and during a second check that answers no; and `deleted` at once without a check.
- `apps/app-api/test/model-events.test.ts`, 22 tests (21 before): the opening with a grant that changes again during its second check, which answers yes, while another tab changes and deletes the model; the third check answers no: `403`, no event, three checks.

### Mutations

| The mutation, as applied | Killed by |
| --- | --- |
| The route of `main` (before this workset) | 7 tests of `model-events-held` |
| `heard` holds only a `change`, not a `deleted` | 3 tests of `model-events-held` (the `deleted` ones during a check) |
| `checkAgain` replays what is held when a check passes, ignoring the queued one | 5 tests of `model-events-held` |
| The opening checks again once instead of while the grant keeps changing | the new test of `model-events` |

## Archi source files

None: nothing is ported.

## Validation

- Targeted: `model-events-held.test.ts` and `model-events.test.ts`, 36 of 36 tests. Each mutation above was applied alone, and the file restored after.
- `pnpm check` passed: the generator check, typecheck, lint, formatting, the documents, the architecture rules, 5116 unit tests with 2 skipped, and the 20 performance tests.
- Smoke: `pnpm smoke:integration` on a fresh smoke stack with HealthyData at `main` `f6071c6`, 163 of 163 steps passed (the model-events smoke among them). It ran on the tree before a lint fix that changes no behaviour (`held ?? []` to `held`, which the type already guaranteed). No GUI spec was run: the web is unchanged and the window changed is one check, which no GUI flow reaches.
- No preview rollout from this branch.

## Known limitations and follow-up

- **A model deleted during a check that answers no** ends the stream with `access` alone, also for a caller who could read the model until the deletion took its grant along. The web then reads the model again and shows what that read answers instead of "<model> was deleted." The window is one check, as the issue accepts.
- **Under changes of the grant that keep coming**, what is held waits for the checks they ask for; it is told once one passes with none queued behind it. Nothing bounds how much is held meanwhile; each change held is an event's data, and the changes of a grant are writes of an owner or an admin.
- The periodic check after a level change or a disabling (at most 60 s, ADR-0019 "What the stream does not cover") stays as documented.
