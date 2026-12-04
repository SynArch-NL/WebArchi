# Commit summary: the review fixes of the small defects of the access routes (#327)

Refs #327.

## Scope

The first review of pull request #376 in its full form: three reviewers (correctness; security and tests; documentation and the rules of the repository), then a second agent that tried to refute every finding, posted as a comment review on `79addfd`. Of nine candidates eight stand after the refutation; one was the same finding as another, and none was refuted. One P0 that is outside this pull request, three P2, and four P3. Seven are fixed here; the P0 is not this pull request's to change.

## Fixed

- **The actor of a signed-in request under a base IRI beyond ASCII (P2).** The start check measured the URI form of a user's IRI, while the request sent the IRI as stored, which the HealthyData client refuses beyond printable ASCII: such a base started and then failed every HealthyData call of a signed-in request.
  - **`apps/app-api/src/models/actor.ts`:** `uriFormOf` moved here from the configuration, and the new `onBehalfOfActor` gives the request's actor in its URI form, for the user as for the system actor.
  - **`apps/app-api/src/server.ts`:** the HealthyData client takes `onBehalfOfActor` for `x-on-behalf-of`. So what `loadConfig` measures is what is sent (ADR-0015: "an actor IRI beyond ASCII goes in its URI form").
  - **`apps/app-api/src/config.ts`:** takes `uriFormOf` from there; the check is unchanged.
  - **What it means for an installation.** The URI form of an ASCII IRI is the IRI itself, so under an ASCII base IRI, the default included, nothing changes: the header, HealthyData's audit lines, and the provenance name the same user as before, and earlier changes keep their actor. Under a base IRI beyond ASCII, which could not serve a signed-in user until now, HealthyData's audit line names the percent-encoded IRI, and a model's provenance names the IRI as stored, for a user and for the system actor alike; the access records that the system actor writes (who made a user, linked an identity, or gave a grant) name its percent-encoded form, as before (corrected by the second review: this said the provenance names the stored IRI "as it already was for the system actor", which holds for a model's provenance only).
  - **Comparable places checked.** The app-api sends an actor to HealthyData in one place, the `onBehalfOf` of its one client (`server.ts`); the installer and the host-side scripts send no `x-on-behalf-of`. The actor of a write is also a triple of the provenance (`requestActor`), which keeps the IRI as stored and is no header. The owner's grant of a new model compares the request's actor with the system actor as before.
  - **Decision:** ADR-0016, a new bullet; ADR-0015 names the user's IRI with it.
- **The plan described the installer as it was (P2).** Three sentences of `docs/end-user-authentication-plan.md` (sections 2.3, 2.8, and 6) said that the installer removes no grants and that the grants on the demo model stay under `empty` and are found again under `demo`. They now say what the installer does, each with `(#327, ADR-0016)`. Keeping the grants was a description of an installer that knew nothing of access data, in no decision of the plan's section 5 and in no ADR.
- **The installer's choice was in no ADR (P2).** ADR-0016 has a bullet on it: the grants on the demo model go wherever no demo model is kept; a kept model keeps them; grants on other models are never read; the reinstalled model gets its owner at the app-api's next start; the effect on an existing installation (grants that an earlier `empty` left on an absent demo model go at the next installation); and the two alternatives not chosen. The sentence on the install variants in `AGENTS.md` names the grants too.
- **The `Origin` check on a public route had no test (P3).** `apps/app-api/test/session-routes.test.ts`, a `describe` of its own: with the cookie of a session that must change its password, the sign-in, the request of a code, and its verification answer `403 CrossOrigin` from another origin, and the sign-in works from the web's own.
- **A tenant's domain outside the reserved names in test data (P3).** `tenant.example.org` in `scripts/lib/preview-mail.test.mjs`, `apps/app-api/test/config.test.ts`, and the comment in `apps/app-api/src/config.ts`.
- **Two limitations without an issue (P3).** The first, the base IRI beyond ASCII, is fixed above. The second: `OidcRouteDependencies` no longer names `setEnabled` (`apps/app-api/src/routes/oidc.ts`), a type only.
- **A wrong section number (P3).** The first commit summary named the plan's section 2.5 for 2.4.

`commit-summary-327-small-defects-access-routes.md` is corrected where these findings showed it wrong: the section number, the sentence on the tenant's domain as an exception, and the two limitations, which are replaced by a line that points here.

The test harness (`apps/app-api/test/operations-app.ts`) takes a base IRI, its own by default, and sends the actor through `onBehalfOfActor`, as the server does.

## Not fixed

- **Personal data and an installation's values in four earlier commit summaries (P0, outside the diff).** It is #291, which waits for the owner's decision; the two files and the kind of value that #291 did not list were added to it. This pull request neither adds nor removes any of it, and changes none of those files.

## Validation

- Targeted, each seen to fail without its fix:
  - `apps/app-api/test/actor-uri-form.test.ts` (new): a signed-in edit under the base `https://example.org/dätä/` reaches the stand-in for HealthyData with the percent-encoded IRI of the user while the provenance names the stored one; the longest such base that starts gives an actor of exactly 256 characters; an ASCII actor is sent as stored. Mutation: the actor sent as before the fix (the user's IRI as stored): the request answers `503` and the bound's test fails.
  - `apps/app-api/test/session-routes.test.ts` ("the Origin check of a public route that changes something"). Mutation: the `Origin` check skipped on public routes; only this test fails, of the three files that assert `CrossOrigin`.
  - `apps/app-api/test/config.test.ts` and `scripts/lib/preview-mail.test.mjs` pass with the reserved name.
- `pnpm check`: passed on its first run (generated files, type check, lint, format, documents, dependency rules; 314 test files with 4,430 tests passed and 2 skipped; 20 performance tests), after the last change to code.
- Smoke, on a fresh smoke stack with HealthyData at `origin/main` `f6071c6`: `pnpm smoke:integration`, 163 of 163 steps; the GUI flows `session.spec.ts`, `admin-users.spec.ts`, `access.spec.ts`, and `sso.spec.ts`, 10 of 10 tests in Chromium. The stack was removed afterwards.
- Not run: the rest of the GUI suite, which CI runs; the comparison with Archi's images, which this change does not touch; anything against the preview; and no stack with a base IRI beyond ASCII, which the smoke stack does not have: that case is proven against the stand-in for HealthyData only, whose header check is the HealthyData client's own.

## Known limitations and follow-up

- None of this round. The P0 above stays with #291.
