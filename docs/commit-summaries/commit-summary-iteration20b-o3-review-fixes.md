# Commit summary: the review fixes of workset O3 of iteration 20b

## Scope

The own review of pull request #127 (issue #121), the full form: eight findings from the review, of which a second agent refuted two and narrowed three; the six that survived are posted on the pull request. Five are fixed in this commit; the first lies in workset O2 and is fixed there (`commit-summary-iteration20b-o2-review-fixes-2.md`, pull request #126), merged into this branch.

## The findings

1. **The start and callback limits** (fixed in O2): twenty per client address in fifteen minutes counted against the one address every host caller of the smoke stack shares, so a third smoke run within fifteen minutes would have answered 429; in life an office behind one address would have hit it. Now a hundred.
2. **The bare callback carried the admin's token** (fixed): the installed session wrapper adds the admin's bearer token to a request under the web's `/api/` that carries neither a cookie nor a credential, so the "no cookie" refusal went out with the admin's token, which the public callback ignores. The callback without its cookie is now marked anonymous, and the comment says so.
3. **The service took an `https:` address** (fixed; narrowed: in the stack the health check and the app-api's issuer check catch a mismatch): `base` takes `http://host[:port]` alone, as the service speaks plain HTTP; the test covers `https:` for the issuer and the backend.
4. **Two copies of the identity requests** (fixed; narrowed: the 409 case needs the raw answer): `postIdentity` and `deleteIdentity` serve the identities step and `linkIdentity` alike; the step reads the raw answer for `IdentityTaken` and `UnknownIssuer`.
5. **The ports table named no port of the mock or of Mailpit** (fixed; narrowed: the service list named them): a sentence under the table names the smoke stack's other loopback ports.
6. **An even subnet for a smoke network** (fixed, documentation): the convention "odd for the smoke stack, even for the preview" is amended where it is stated, in both compose headers, the authentication plan, and the networks table of `infra/docker/README.md`: the odd subnets ran out with `net-mail`, so `net-sso` takes `10.231.10.0/24`, the range's last free one, and the preview's next network needs a subnet outside the range.

Refuted, no change: `cookiesOf` recording a cleared cookie as an empty value (the callback never clears the session cookie: a stale token returns before the clearing path), and the service's `stop` outliving Compose's grace period (Node 24's `close()` ends idle connections, and the handlers have no long-running path).

## Archi sources

None.

## Validation

- `pnpm format:check`, the lint of the suite and the mock, the mock's typecheck and tests (nine), and the secrets' test (six): clean.
- The integration smoke suite on a fresh smoke stack (`pnpm stack:session`, `stack:test:up`, `healthydata:check`, `smoke:integration`, `stack:test:down`): 144 of 144 steps passed, HealthyData `main` at 5cd8efb, with O2's limit fix (2b05452) merged into the branch.
- Not run again: the GUI suite (unchanged by these fixes; 121 passed on the first commit) and the full unit suite (the changed tests ran by themselves).

## Limitations and follow-up

- None beyond those of the first commit summary.
