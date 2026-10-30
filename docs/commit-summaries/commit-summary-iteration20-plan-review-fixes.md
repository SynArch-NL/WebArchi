# Commit summary: the review of the iteration 20 plan and the user's decisions

## Scope

Documentation only, on branch `iteration20`. At the user's request the plan `docs/end-user-authentication-plan.md` (`commit-summary-iteration20-plan.md`) was reviewed on 2026-10-29 before any of it is built, in the form of the review rule of `AGENTS.md` applied to a plan: three independent reviewer agents, each with one lens (security; architecture, agreements, and feasibility; product, usability, and operations), read the plan and the code it describes; the author then checked their strongest factual claims against the code (`init: true` and the sidecars' PID namespace, `trustStackRoot`, the frozen web fixtures, ADR-0007's rule on text shapes), reported the findings to the user, and on 2026-10-30 went through the open choices with the user one by one. This commit works the confirmed findings and the user's decisions into the plan and `docs/todo.md`.

## The review's outcome

Three findings were errors in the plan, confirmed in the code and corrected:

- **HSTS** was justified with an effect it does not have: browsers ignore it for IP-address hosts (RFC 6797 §8.1.1) and apply it per host, not per port, so the stacks' HSTS would have upgraded every other `localhost` port for a day. The plan now sends it for the preview's DNS name only.
- **The registry mechanism** attributed the protection between a read and its write to HealthyData's state hash, which is taken at the dry run; the protection is deleting the read triple IDs, which HealthyData refuses with 409. The plan now says so, creates the registry at the app-api's start so no write meets it empty, and distinguishes the batch writes of create, import, and templates, which cannot touch it; orphan grants are tolerated and ignored.
- **The nginx reload** needed no extension of `issue-and-renew.sh`: with `init: true` the existing hook reaches nginx's master. The gaps were `init: true` itself, waiting for the certificate files before nginx starts, and keeping the key root-owned.

Smaller corrections: text shapes as `sh:nodeKind sh:Literal` (ADR-0007); the route declaration in `schema['x-access']` and a test over Fastify's route table, with a fail-closed `preHandler`, because `@fastify/swagger` never sees `config` and hides routes; the host side trusts the root through `trustStackRoot`, not `NODE_EXTRA_CA_CERTS`; the frozen web fixtures and the other host-side callers of the app-api named in the worksets.

Tightenings adopted: an absolute session lifetime and "sign out everywhere"; reissue on `GET /api/session` and mutations only, with a response header for bearer clients; `X-Forwarded-For` overwritten in nginx and `trustProxy` of one hop; an `Origin` check on every cookie-carrying mutation, bodiless routes included, and a cookie name per stack; a dummy scrypt for unknown usernames and the limit per username as the primary one; a production guard against the smoke stack's key and `COOKIE_SECURE=false`; a host-only reset of the admin's password; defined behaviour for losing access while a model is open; `SameSite=Lax` for the OIDC state cookie, a validated return route, the external identity's shape installed now, and `acc:username` optional for external users; `actor/system` for calls outside a request; a simpler key-rotation story; the test accounts' password lifecycle.

Not adopted: name constraints on the preview's root (moot, the preview gets a public certificate); health details behind a login (the Docker health check and the readiness script need the route); `--ignore-certificate-errors-spki-list` for Chromium (the user kept `ignoreHTTPSErrors` with the Node smoke step).

## The user's decisions (2026-10-30)

Taken one by one; the plan's section 5 records all twenty with their alternatives. The ones that change the plan's defaults:

- **The levels administer grants** (5.11): admins and model admins see every model and every grant, give and take every role, and create models, but reach a model's content only through a grant, which they may give themselves and which is visible. The plan's implicit `owner` for both levels is gone.
- **A publicly trusted certificate for the preview** (5.4) through DNS-01 for a DNS name whose A record points at the machine's address on the local network; no root on any device; the smoke stack keeps the stack's CA. The IP allow list of the CA policy is no longer needed.
- **Sessions of 7 days without use and 30 days at most** (5.2), with "sign out everywhere".
- **A tombstone for a deleted user** (5.12), and the deleting admin takes an `owner` grant on every model the user owned alone (5.12b).
- **Owners may give `owner`** (5.17); **only owners save a model as a template** (5.16); a template's model under the model routes follows the template rule.
- **`admin` gets an `owner` grant on every model without an owner at the rollout** (5.10), the demo model included.
- **Admins may set a password** at creation and reset (5.18), which the suites use for idempotent test accounts.
- **Three pull requests** at the rollout points (5.19): A after worksets 1 and 2 (HTTPS alone), B after 9, C for 10.
- **Single sign-on refuses an unknown user until an admin links it** (5.20); no linking by e-mail.

Confirmed as they were: 5.1, 5.3, 5.5, 5.6, 5.7, 5.8, 5.9, 5.13, 5.14.

## Changes

- `docs/end-user-authentication-plan.md`: the status; section 0 with the user's reading of requirement 3; section 1 with the facts the review added (the state hash and the deletes by ID, the batch writes, `init: true`, `trustStackRoot`, the frozen fixtures, `@fastify/swagger`); section 2 reworked throughout (the matrix with a grant-administrator column, the registry, the tombstone and the takeover, the templates, the session, the cookie and the `Origin` check, the bearer header, the limits, the reset switch, the contracts and the error codes, the web's handling of lost access, HTTPS with two sidecar variants and HSTS for one name, the stacks and the two rollouts, the OIDC details); section 3 with worksets 4, 6, and 8 split and the three pull requests; sections 4 to 8 accordingly.
- `docs/todo.md`: the workset's status, the worksets table of iteration 20 with the splits and the pull requests, the user's two actions (the preview's DNS name and credential; the wording of `AGENTS.md`), decision H in the decisions table, the next step.

## Archi sources

None.

## Validation

- `npx prettier --check` on the changed files and `git diff --check`: clean.
- The reviewers' claims about the code were verified by the author before adoption: `infra/docker/docker-compose.test.yml:180` (`init: true`) and `:231` (`pid: service:healthydata-postgres`), `infra/docker/README.md` (the sidecar pattern), `scripts/lib/healthydata-access.mjs:141-154` (`tls.setDefaultCACertificates`), `apps/web/test/fixtures/archisurance.ts:1-2` and `scripts/record-web-fixtures.mjs:33` (the frozen fixtures and their recorder), `docs/adr/0007-rdf-mapping-of-models.md:132` (text as `sh:Literal`). The HSTS rules are RFC 6797 §8.1.1 and §8.3; the cookie rules RFC 6265bis §5.2.
- No code changed, so no `pnpm check` and no stack run; HealthyData `main` `edf0f0c` stays the reference for its ADR 0001 and its triple service.
- Not performed: a pull request and its review; this is a plan on the iteration branch, reviewed as described above before a line of it is built.

## Known limitations and follow-up

- Workset 1 records the decisions in ADR-0016 and moves the worksets into the development plan; the `AGENTS.md` wording is proposed there for the user to apply.
- The preview's DNS name, its A record, and the DNS provider's API credential are the user's to provide before the first rollout (`docs/todo.md`, "Waiting for the user"); the way back without a provider API is the stack's root with the router's name.
- Two details to verify when workset 2 builds them: lego's renew hook signalling nginx through the shared PID namespace, and OCSP stapling with Let's Encrypt's current certificates.
