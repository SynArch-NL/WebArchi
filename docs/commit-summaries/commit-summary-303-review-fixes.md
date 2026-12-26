# Commit summary: the review fixes of the security headers, the frames, and the rate at the edge of the web (#303)

Refs #303, pull request #578. It builds on `docs/commit-summaries/commit-summary-303-web-security-headers.md`.

## Scope

The findings of the agent's own review of pull request #578 (correctness, security and tests, documents): seventeen candidates, of which none was refuted and two pairs were one finding each, so fifteen findings (one P1, three P2, eleven P3). All fifteen are fixed.

## Findings and what changed

- **The `304` of a model's image came with the policy of a page** (P1). The app-api sends the image's own policy and `nosniff` with the `304` as with the `200` (`apps/app-api/src/routes/read-models.ts`), so nginx adds only its rule on frames, and a browser that puts the headers of the `304` in the place of the stored ones keeps the image's policy. An entry that a browser stored otherwise is right again at its next revalidation.
- **The read of the session was counted with the sign-ins** (P2). `GET /api/session` is out of the count, as the sign-out is (`apps/web/nginx.conf`): it asks no more of the app-api than any other call with the same cookie. ADR-0016, `infra/docker/README.md`, and `docs/testing.md` say so. That a failed read of the session takes the screens away at all is #580.
- **ADR-0016 said that an installation can set every header** (P2). It names the two things that can be set, the sites that may show the web in a frame and the rate, and why the rest is fixed.
- **The index of the decisions did not name this one** (P2). It has a row in `docs/adr/README.md`.
- **A no-break space after a comma in `WEB_FRAME_ANCESTORS` passed the check before the rebuild and stopped the web at its start** (P3). `scripts/lib/web-edge-settings.mjs` hands on the entries that it checked, without the white space around them, and its test gives the web's script what the check hands on. `WEB_TRUSTED_PROXY` had the same defect in `scripts/lib/preview-settings.mjs` and is fixed alike.
- **The redirect from plain HTTP came with `Strict-Transport-Security` and with `Cache-Control`** (P3). Both maps ask for TLS now, so the redirect has neither.
- **The policy allowed forms that the browser itself sends** (P3). It says `form-action 'none'`, as the web sends each of its forms by its script. A flow of `content-security-policy.spec.ts` puts a form into the page and finds that it is not sent.
- **A directive that stands twice passed the unit test and the smoke step** (P3). The unit test refuses it, and the smoke step compares the whole policy.
- **Section 7 of the agreements, on `429`,** (P3) names the calls beyond the web's rate.
- **The part of `docs/testing.md` on a running stack's log** (P3) says where to look when a user reports "Too many attempts", and names nginx's line of a refused call. That line is a case of `scripts/lib/web-error-log.test.mjs`, and the smoke step reads it, and the access log's, on the running web.
- **The README's account of `web-config.sh`** (P3) refers to the script's header for its variables and files.
- **The README stated as a fact that a reverse proxy leaves the headers as they are** (P3). It is a demand now, with what follows from a policy of the proxy's own.
- **The numbers of the rate held only for calls spread over a minute** (P3). ADR-0016 and the README give the calls per sign-in, two with a password, three with a code, and four through a provider, and the time over which a hundred people behind one address stay below the rate: some ten, twenty, and thirty seconds.
- **The sites that may show an installation in a frame** (P3) are among the values that stay out of Git for production and the demo too, and in `AGENTS.md`.
- **The row of the smoke step on the headers** (P3) names what it expects of `Cache-Control`.

## Other changes

- **The rate counts an IPv6 client by its /64**, and an IPv4 address in the form of an IPv6 one as that IPv4 address (`$client_network` in `apps/web/nginx.conf`). A unit test runs the patterns over the bytes of addresses, and the smoke step calls from many addresses of one network.
- **The smoke step on the headers** asks the page, a script, a read of a model, and an image again with their ETags, and compares the headers of each `304` with those of its `200`.
- **The test of nginx's refusal on the web** (`apps/web/test/contentSecurityPolicy.test.tsx`) has the ways to sign in refused, in place of the read of the session, which nginx refuses no longer.

## Comparable places checked

- **The other `304` answers:** the JSON reads name no policy of their own in the `200` or the `304`, so both get the page's; a test holds it for all of them. nginx's own files have the same headers in both. No other route answers `304`.
- **The other answer of the app-api with a policy of its own,** the image of a view, has no ETag, and so no `304`.

## Archi

Nothing ported.

## Validation

- **`pnpm check`:** passed, with 6,314 unit tests (2 skipped) and 32 performance tests, on `main` at `ba5208db`, which had not moved.
- **The smoke suite** on a fresh smoke stack: 172 of 172 steps passed. Trilibre ran `origin/main` (`0c7ab0c`). Of 300 calls of a session route by one client 199 were refused, and of 300 from as many addresses of one IPv6 network 199; 300 reads of the session and 300 sign-outs were not.
- **The GUI specs** of the policy, the sign-in, and the images on the same stack: 12 passed (`content-security-policy`, `session`, `sso`, and `images`).
- **In Chromium,** behind a local nginx (1.28) with this configuration: an SVG image opened by itself stays in its sandbox and keeps its style, also after a page showed it as an image. The redirect from plain HTTP has neither header for the public name either, which the smoke stack, without such a name, does not show.
- **The tests fail without what they test:**
  - `scripts/lib/web-config.test.mjs`: a directive put before its own in the policy (four tried), `form-action 'self'`, a map without `$https`, the patterns of `Cache-Control` in another order, the read of the session counted, and a client counted another way (three tried);
  - `apps/app-api/test/read-routes.test.ts`: the policy with the `200` alone;
  - `scripts/lib/web-edge-settings.test.mjs` and `scripts/lib/preview-settings.test.mjs`: a list handed on as it was typed;
  - the new flow of `content-security-policy.spec.ts`: `form-action 'self'`.
- Not run: the rest of the GUI suite, which runs in the pull request's CI with the smoke suite; WebKit and Firefox; the preview, production, and the demo.

## Findings not fixed

None.
