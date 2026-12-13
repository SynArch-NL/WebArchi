# Commit summary: the own review of the fixes for the refusals before the hooks (#443)

## Scope

This summary records the own review of fix commit `399f4f1` of pull request #517. It changes no code.

## Review and outcome

No finding.

- **What the fix changes:** a request of HTTP 1.1 without `Host` now closes its connection after every answer, as Node's server did:
  - the refusal of `refuseBeforeHooks`, which already closed it;
  - the router's refusals, through `answerRouterRefusal`;
  - the CORS hook's answers to `OPTIONS`, through an `onSend` hook.
- **Nothing else changes:** no status and no body. A request with `Host` is not touched.
- **The `onSend` hook:** it runs for every answer that is sent through the reply, so also for the CORS hook's answers to `OPTIONS`, which come before the first `onRequest` hook of the app-api. Two tests over a real connection hold it: they fail without the header.
- **§7 and the JSDoc of `refuseBeforeHooks`:** they now name the two answers that come before the first hook, the CORS hook's and the router's. The case that stays outside the shape, a preflight while the app-api closes, is recorded as a limitation.

## Validation

- The fix agent's full check at `399f4f1` passed: 5,786 unit tests passed and 2 skipped, and the scripts' 32 tests passed.
- No stack ran in this round. The first commit's smoke run used HealthyData `7befee5`.

## Known limitations

None new.
