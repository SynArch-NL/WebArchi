# Commit summary: TLS, certificates and the detailed worksets in the HealthyData authentication plan

## Scope

Documentation only, on branch `docs/healthydata-auth-impact`. HealthyData's ADR 0001 took its transport-security decisions on 2026-10-19 (TLS mandatory and terminated by HD, mutual TLS as the service identity from phase 1b with PostgreSQL first, one step-ca per environment with 24-hour certificates, hardware-bound keys deferred). `docs/healthydata-authentication-plan.md` is reworked accordingly and detailed to the point where each workset can be picked up.

## Changes

- New section 0 "Impact at a glance": per area of WebArchi (stacks, HD Dockerfile, stack scripts, client package, app-api, installer, test scripts, CI, documentation, production) what changes, in which workset, forced by which HD phase; and what does not change.
- Section 1: HD phase 0 (CA), the TLS listener, phase 1b (mutual TLS towards PostgreSQL and towards HD) and the reworked phase 2 (two roles without passwords).
- Section 4 rewritten: W0 `healthydata-pki` (the CA as a precondition: `ca` service, bootstrap, sidecars, PostgreSQL TLS, trust for callers, health checks, compose order, a readiness run against an HD branch), W1 to W4 as before with the corrections of the review, W5 `healthydata-mtls` (PostgreSQL first with `pg_hba.conf` and a one-time preview step, then WebArchi's three client certificates and the `optional` → `required` transition), W6 `healthydata-db-roles-and-secrets`, W7 end-user authentication, and 4.9 the production layout with HD, PostgreSQL and the app-api on separate hosts (names, firewall per hop, renewal timers, CA host, migrations, the installer from the pipeline).
- Section 5: the order per HD phase with the readiness confirmation HD asks for; section 6: decisions 6.6 (the CA in the stacks) and 6.7 (`NODE_ENV` of the HD image); section 8: clock and renewal, CA down, the interim `DB_SSL=true`.
- `docs/todo.md`: the worksets and section 4.9.

## Validation

- Consistent with HealthyData's `docs/architecture/authentication-implementation-plan.md` at `6914cbd` (variables, phases, `pg_hba.conf` shape, sidecar pattern, coordination rules).
- No code changed; no tests or stacks run. The step-ca image variables and the systemd units are taken from the step documentation and are verified during W0.

## Remarks

- Decisions 6.1 to 6.7 are open for the user; W0 cannot start before 6.6 and 6.7.
- The interim without server-certificate verification towards PostgreSQL (W0 until HD's phase 1b image) is recorded as a risk.

## Addendum (same day): stacks as if on separate hosts

W0 now follows HealthyData's layout principle literally: host groups that share one volume and nothing else, one Docker network per hop with fixed subnets (`net-ca`, `net-db` internal, `net-api`, `net-web`) so the app-api cannot reach PostgreSQL and `pg_hba.conf` uses the `net-db` subnet, production-like network aliases as certificate SANs, trust obtained only over the network (`step ca bootstrap` with a pinned fingerprint; the ephemeral smoke CA shares its fingerprint only), PostgreSQL and the CA no longer published, and the list of what a stack cannot mimic. The shared trust volume of the first version is gone; the impact table and W5's `pg_hba.conf` are aligned.

## Addendum (same day): decisions taken

Section 6 records the seven decisions of 2026-10-19; all follow the proposals, with 6.5 confirmed as "the preview web stays on the LAN for functional testing" while HD, the app-api, PostgreSQL and the CA are not on the network. W0 can start. `docs/todo.md` updated.
