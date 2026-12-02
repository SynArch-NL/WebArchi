# Commit summary: the demo stack beside production

Closes #286.

## Scope

A second public stack, `webarchi-demo`, beside the production stack on the same host and behind the same reverse proxy, on a public name of its own. It is built as the production stack ([ADR-0018](../adr/0018-production-stack.md)), runs `main` with synthetic data only (the profile `demo`), and has a reset instead of a backup. Until now the production stack could run once per host: its Compose project, its published port `127.0.0.1:5275`, its subnets, its CA folder, and its `.cache/production-*` files were fixed, and its profile was fixed to `empty`. The host, the reverse proxy, the demo's name in DNS, its mail account, and the rollout are the environment's.

## Main changes

- **The stack** (`infra/docker/docker-compose.demo.yml`): production's compose file with these differences and no other:
  - the project `webarchi-demo` and the stack's domain `webarchi-demo.test`;
  - the CA's name;
  - the published port `127.0.0.1:5276`;
  - the subnets `10.231.24.0/24` to `10.231.27.0/24` (production's `10.231.20.0/24` to `10.231.23.0/24`, one for one), so nginx trusts the gateway `10.231.27.1` and the app-api nginx's `10.231.27.10`;
  - the profile `demo`, fixed;
  - the session cookie `webarchi_session_demo`;
  - its public name from `WEBARCHI_DEMO_WEB_NAME`.

  `scripts/lib/demo-stack.test.mjs` turns production's parsed file into the demo's by exactly these replacements and compares the result with the demo's, so a change to production's file fails the test until the demo's has it too. Event streams (`X-Accel-Buffering: no`) and the client's address (`real_ip` from the gateway) are production's.
- **The commands** (`package.json`, `scripts/stack.mjs`): `stack:demo:up`, `stack:demo:update`, `stack:demo:status`, `stack:demo:stop`, and `stack:demo:reset`; no `backup`, `down`, `destroy`, or `certificate`. `up`, `update`, and `status` are production's, for the demo's project, port, root, and files. Production's actions are unchanged.
  - `update` also does the first start.
  - Every action exits non-zero when anything fails.
  - The checkout rules are production's: a clean checkout of a commit of `origin/main`, `--allow-unmerged` for a test run, and the checkout checked again after the build.
  - They need no stack lock without `STACK_LOCK_DIR` and take it where it is set.
  - `WEBARCHI_HEALTHYDATA_REF` and `--profile empty` are refused.
- **The reset** (`resetDemo` in `scripts/stack.mjs`):
  - First it refuses what a start would refuse: the profile, the checkout, and the settings and mail files. Nothing is removed then.
  - Then it removes the containers and OneDB's volume, `webarchi-demo_healthydata_postgres_data`, and starts the stack as `update` does, ending with the health check.
  - It keeps the CA's volume with its pinned root, so the root that the reverse proxy trusts stays the same, and every `.cache/demo-*` file.
  - The first admin is created again from `.cache/demo-admin-password`, the same first password as at the first start, to be changed at the first login.
  - It takes no `--confirm`: its caller asks first. `forgetCa` refuses the demo, as it refuses production.
- **The hosted stacks** (`scripts/lib/hosted-stacks.mjs`, new): production and the demo, with how the messages name each, its section in `docs/testing.md`, its package scripts, and the compose variable of its public name. The helpers that were production's take the stack:
  - `scripts/lib/production.mjs`: `hostedWeb`, `readHostedRoot`, `hostedStatus`, and the `url` of `checkWebAnswers`, which were `PRODUCTION_WEB`, `readProductionRoot`, and `productionStatus`;
  - `scripts/lib/production-settings.mjs`: `.cache/<stack>-settings`;
  - `scripts/lib/preview-mail.mjs`: `.cache/<stack>-mail-credentials`, with `https://<name>` as the default `PUBLIC_WEB_URL` for both;
  - `stackFile` (`.cache/demo-*`), the PKI folder `.cache/pki/demo`, `STACKS.demo`, and the fixed profile `demo` in `scripts/lib/install-profile.mjs`.
- **Tests**:
  - the demo's compose file against production's, as above;
  - its project, its one published port, its profile and cookie, its subnets against every other stack's, its trusted proxy, and its HSTS;
  - the five package scripts, with no `reset`, `down`, or `destroy` for production;
  - the refused actions of `stack.mjs demo`, run as a process: `down`, `destroy`, `backup`, and `certificate`; `--profile empty` on `up`, `update`, and `reset` before the lock; the lock where `STACK_LOCK_DIR` is set; another HealthyData branch;
  - the demo in the tests of the CA's policy, `AUTH_CLIENTS`, the HealthyData Dockerfile's ignore file, the trusted proxy, the generated secrets, the settings, the mail credentials, the profile, the PKI folder, `forgetCa`, and the HealthyData endpoint.
- **Documentation**:
  - `docs/testing.md`: a "Demo stack" section with a table of the preview, production, and the demo, the commands, the reset, the first admin after a reset, the reverse proxy's part, the files with example values, and a test run; and the demo in the table of stacks and of install variants.
  - `infra/docker/README.md`: the demo in the production stack's table, its trusted proxy, and a section "The demo stack" with the differences from production.
  - The development agreements (§10), `AGENTS.md` ("Docker environments"), and a row in the ADR index for what the reset keeps.

## Archi

Nothing ported.

## Validation

- `pnpm generate:check`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm depcruise`, and `pnpm test` (3,349 tests). The first of three runs of `pnpm test` had one failing test, which was not recorded; the two runs after it passed in full. `pnpm test:performance` was not run: nothing it measures changed.
- A test run of the demo stack on a development machine, in a session of the stack lock, with HealthyData `main` at `f6071c6`, with example values (`WEB_NAME=demo.webarchi.example.org`, `ADMIN_EMAIL=admin@example.org`, no mail transport) and `--allow-unmerged`:
  - `stack:demo:up` started it with the profile `demo` and ended healthy (exit 0). Docker published `127.0.0.1:5276` alone, and the root was exported to `.cache/pki/demo/root_ca.crt`. The generated files were `.cache/demo-*`, mode `0600` except the pinned fingerprint.
  - `stack:demo:status` exited 0.
  - Through the web, verified against that root by the name `localhost`:
    - the first admin signed in with `.cache/demo-admin-password`, had to change it, changed it, and created a model beside the demo model;
    - a model's event stream answered `text/event-stream` with its first event;
    - HSTS of a year was sent for the public name, none for `localhost`;
    - without the root, TLS failed;
    - with `X-Forwarded-For: 203.0.113.9` the app-api logged that address, and without the header the gateway `10.231.27.1`.
  - `stack:demo:reset` refused a commit that is not on `origin/main` without the flag, a checkout with an untracked file, and `--profile empty`. Each exited 1, and the stack and the model stayed as they were.
  - `stack:demo:reset -- --allow-unmerged` removed OneDB's volume, matched the pinned root, and ended healthy (exit 0); the exported root was byte for byte the one before.
  - After the reset:
    - the earlier token answered `401`;
    - the changed password answered `401 InvalidCredentials`;
    - the first admin, a new user, signed in with the first password from `.cache/demo-admin-password` and had to change it;
    - the demo model was installed again, the created model was gone, and the first admin was the one user.
  - `pnpm healthydata:check demo` passed. After `stack:demo:stop`, `stack:demo:status` exited 1. `node scripts/stack.mjs production status` without a production stack named production's root and `pnpm stack:prod:up`, and exited 1.
  - The test run was removed by hand afterwards; the preview, running throughout, was untouched.
- Not run: a test run of the production stack, whose compose file and actions are unchanged. Its code paths in `scripts/stack.mjs` and `scripts/lib/production.mjs` now take the stack's name, and the demo's run went through them. Also not run: the smoke suite and the GUI tests, as no development stack changed. Not tested: a real reverse proxy in front of the web (`curl` and Node took its hop with the exported root), mail through Microsoft Graph, and Docker on the production host.

## Known limitations and follow-up

- The demo has no backup: its data may be lost by design.
- A reset whose start fails after the removal leaves the demo down without its data and exits non-zero; `pnpm stack:demo:update` or another reset starts it with a fresh database.
- The demo and production build HealthyData's image under the tag of its commit (`webarchi-healthydata:<commit>`), as the development stacks do; a running container keeps the image it started with.
