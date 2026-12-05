# Commit summary: the test of a forged session token always forges (#416)

## Scope

Issue #416, a test-only fix. `apps/app-api/test/session-token.test.ts` forged a session token by replacing the last two characters of a real signature with `AA`. The app-api compares the decoded bytes of a signature. When the real signature ends in `A` followed by one of `A` to `D` (the low bits of the last character carry no data in an HMAC-SHA-256 signature of 32 bytes), about once in 1024 runs, the "forged" token decoded to the real signature, was accepted, and the test failed. No runtime code changes.

## Changes

- **`apps/app-api/test/session-token.test.ts`:**
  - A helper `forgedSignature` flips one bit of the first or the last byte of the decoded signature and encodes it again. The result differs from the real signature for every signature.
  - The test of a forged signature, a tampered payload, another key, and a malformed token now forges with that helper at both ends of the signature, instead of the fixed `AA`.
  - A new test, "refuse a forged signature also when the real one ends in `AA` (#416)", issues a token with a fixed test key (32 bytes of `7`, not a secret) at a login time chosen so that the real signature ends in `AA`. It shows that the old replacement gives the real signature back, that the real token verifies, and that both forgeries differ from the real signature in their bytes and are refused with `BadSignature`.

## Comparable places

The other tests that forge or tamper with a token, a cookie, a code, or a signature were checked. None of them can produce the real value by a fixed replacement:

- `apps/app-api/test/oidc-state.test.ts`: a payload of other content with the real signature, and the real payload with the signature `AAAA`, which is never the length of a real one.
- `apps/app-api/test/oidc-routes.test.ts` and `apps/app-api/test/oidc-state-spent.test.ts`: the states `another` and `made-up` against a random state of the provider's flow.
- `apps/app-api/test/session-routes.test.ts`: the bearer `v1.x.y`, which is malformed. Wrong codes are the real code plus one, modulo a million, so they always differ. The fixed codes `000000` and `123456` go only to an address that was mailed no code.
- `apps/app-api/test/codes.test.ts`: the same "plus one" wrong code. A new code is issued again until it differs from the first.
- `apps/app-api/test/break-glass-disabled-admin.test.ts`: the code `123456` while no code is mailed.
- `apps/app-api/test/auth-before-body.test.ts` (twice) and `apps/app-api/test/session-routes.test.ts` (a second place): the bearers `v1.not.valid` and `v1.x.y`, which are malformed and never a real token.
- `apps/app-api/test/failure-answers.test.ts`: the code `123456` while the store fails, which is refused before any code is compared.
- `tests/integration/smoke-suite.mjs`: the bearer `v1.Zm9yZ2Vk.Zm9yZ2Vk`, whose payload and signature are the word "forged", never a real token.

(These three items were added by the review fixes, `commit-summary-416-review-fixes.md`.)

## Validation

- `pnpm exec vitest run test/session-token.test.ts` in `apps/app-api`: 9 of 9 pass.
- Mutations of `apps/app-api/src/access/session-token.ts`, each failing the new test and the test of a forged signature:
  - every signature is accepted;
  - only the first 31 bytes are compared;
  - the first byte is not compared.
- Mutation of the test: with the old replacement for the forgery at the end, the new test fails.
- `pnpm check`: passed on the tree of this commit (357 test files, 5197 tests passed and 2 skipped; the performance tests 20 of 20).
- No smoke run, and so no HealthyData commit: the change is a unit test only, and it does not touch any smoke test.

## Known limitations and follow-up

None.
