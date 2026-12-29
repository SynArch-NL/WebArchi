# 0018. The production stack behind the host's reverse proxy

- Status: Accepted
- Date: 2026-11-15

## Context

WebArchi goes public as a production installation, separate from the preview: its own data, `main` only, on a host of its own behind a reverse proxy there that serves the public name over HTTPS on 443 (issue #137). The host, its proxy, and the public name in DNS belong to the environment. The repository provides the stack that the proxy fronts, and the commands that a rollout runs.

Earlier decisions frame it:

- [ADR-0016](0016-end-user-authentication-and-https.md): nginx terminates TLS with one configuration in every environment.
- The plan's section 2.7 (`docs/end-user-authentication-plan.md`) gives production "the same ACME sidecar, or the organisation's CA" and HSTS of a year.
- The user's request of 2026-11-02 puts a host's proxy in front of the web, with the client's address taken from `X-Forwarded-For` of a trusted proxy alone.
- [ADR-0015](0015-access-to-healthydata.md): one client per caller with the least scopes.

## Options

1. **The web's certificate behind the proxy:**
   - (a) a Let's Encrypt certificate for the public name through the ACME sidecar, as in the preview;
   - (b) a certificate of the stack's own CA, which the proxy verifies against the exported root;
   - (c) plain HTTP on the loopback interface.
2. **What the stack publishes:** the web, the app-api, and HealthyData on the loopback interface, as in the preview; or the web alone.
3. **The client for test scripts** (`webarchi-smoke`, with every scope): keep it, as in the preview; or leave it out.
4. **The trusted proxy:** an installation setting, as in the preview; or fixed to `net-web`'s gateway.

## Decision

1. **(b), the stack's own CA.** The proxy terminates TLS for the public name and opens TLS again to `https://127.0.0.1:5275`. It verifies the web by the name `localhost` against `.cache/pki/production/root_ca.crt`, which `pnpm stack:prod:up` exports from the stack's pinned CA. This needs no DNS credentials and no second public certificate, keeps TLS on the hop, and keeps the one nginx configuration. (a) adds a deSEC delegation and a token for a name whose public certificate is the proxy's anyway. (c) would need a second nginx configuration.
2. **The web alone, on `127.0.0.1:5275`.** The health check reaches the app-api through the web, as the proxy does. The backup reads the database over PostgreSQL's local socket in its container.
3. **Without the client for test scripts.** No suite or measurement runs against production. Its key on the host's disk would hold `shapes:write` and `validation:audit`.
4. **Fixed to `net-web`'s gateway (`10.231.23.1`).** The web publishes on the loopback interface only, so every connection comes from a process on the host, which Docker brings in from the gateway. nginx takes the client's address from the proxy's `X-Forwarded-For` with `real_ip`, and the app-api trusts nginx's fixed address.

With these:

- HSTS of a year for the public name, as the plan sets.
- The profile `empty`, fixed in the compose file.
- No `down`, `destroy`, or `reset`.
- `up` and `update` build a clean checkout of a commit on `origin/main`, and check it again after the build. They need no stack lock on the production host, and take it where `STACK_LOCK_DIR` is set. Since #321 a clean checkout also holds no ignored file that an image's build would take (below).
- `pnpm stack:prod:status` is the health check by exit code.
- `pnpm stack:prod:backup` writes a `pg_dump` that `pg_restore` reads back in full before the dump gets its name.

**The generated files belong to the volumes** (issue #321, 2026-12-04). Until then the scripts wrote a new CA provisioner password, session key, and first admin's password whenever the file was missing, on every action, and pinned the CA's root anew whenever the pin was missing. After a lost file the sidecars got no certificate in the middle of an update, with the CA's message and not the script's, and a lost session key signed everyone out without a word. Decided, for the production stack, the demo, and the preview alike:

- A generated file is written at the stack's first start, when the stack has neither the file nor the Docker volume that depends on it: `ca_data` for the CA's password and the pin, `healthydata_postgres_data` for PostgreSQL's bootstrap password, and for the session key and the first admin's password, which no volume holds but which belong to the users in OneDB. While that volume is there, a missing or empty secret stops every action that starts, changes, or reads the stack (`up`, `update`, `reset`, `certificate`), before the stack changes, with a message that names every lost file. Docker says whether the volume is there; when it cannot say, the action stops too. The alternative, a marker file beside the secrets, would be lost with them.
- The pin is checked where the CA's root can be read: a start asks for the CA's volume, starts the CA alone, and stops there when the volume was there and nothing is pinned, naming the fingerprint that the CA serves. The demo's `reset`, which keeps the CA's volume, checks the pin before it removes anything: it refuses a lost pin, and a pin that names another root than the CA's. The root is asked of the CA when it runs; of a CA that does not run, it is read from the CA's volume by a throwaway container without network that mounts the volume read-only, with the image of the compose files' `ca-fingerprint`, which reads the same file (issue #374): starting the CA alone would change the stack in the step that checks and writes nothing, and refusing the reset of a stopped demo would make the operator start it first. A pin over a demo without the CA's volume is refused as well, as the start would make a new CA, and so is a root that cannot be read.
- The way out is never a reset of data. A lost session key, first admin's password, or PostgreSQL bootstrap password is written anew only when the update is asked to, with `--new-secret <name>`: losing them loses no data, but the choice is the operator's. The CA's provisioner password is taken again from the CA's volume, which keeps it; no flag writes a new one. A lost pin is written by hand, from the fingerprint that the stopped start names, once it is compared with the root that the installation trusts; the same step replaces a CA deliberately, instead of removing the pin and letting the next start pin whatever answers.
- `status` and `backup` read no generated file and go on, so that a backup can still be taken of a stack whose file is lost.
- `stop`, `down`, and `destroy` go on with a lost file as well. This departs from the letter of the issue's criterion ("every action stops"), after the review of its pull request. **Chosen:** these three read no file of the stack at all (no generated file, no pin, no setting or credential, no state of HealthyData's sync) and ask Docker for no volume, so that a missing, empty, or damaged file stops none of them. Since issue #401, the preview's `down` and `destroy` read one thing more, which stops neither: the note of an update with `--profile` that did not finish, with the kept install variant that settling it may write, and Docker's answer about the installer's container (`docs/testing.md`, "Install variants"). They stop or remove what is there and use no secret's value: Compose refuses a compose file while a variable that it requires (written `${NAME:?...}`) has no value, so every such variable gets a placeholder that no container takes, and a test holds those placeholders against the compose files. Refusing them protects nothing, and it leaves a stack that the script can no longer stop, and a preview whose removal would first need the repair of what is about to be deleted. **Not chosen:** every action stops, `stop` included, as first built: one rule without an exception per action, and the earliest notice of a lost file; but the notice comes at the next start, update, or reset all the same, before anything changes. **Not chosen:** only `destroy` goes on: `stop` and `down` use no value either, and a stack that cannot be stopped is the worse state. A `reset` keeps refusing, before it removes anything, since it ends in a start.
- A new secret is written only once every refusal that comes before the stack changes has passed (another lost file, a missing setting or credential, a changed checkout), also one asked for with `--new-secret`, so that a start that stops before it changes anything has written no file. The write comes before the CA starts: the CA's volume must never exist without its password on file. The check of the pin needs the running CA and so comes after the write: a start that stops at the pin has written its secrets, which the next start reads. A secret is read only from a file that its owner alone may read and write (mode `0600`), as the script writes it: a restored file that others may read is refused, not corrected silently, so that the operator knows it was readable.
- The backups keep their default folder, `.cache/production-backups` in the checkout. Moving the default would split the backups of an installation that has them there, and a rollout reads the folder from the command's output or sets `WEBARCHI_PRODUCTION_BACKUP_DIR`; any other default inside the checkout would be removed by a clean of ignored files as well, and one outside it would write where nobody named a folder. Instead, `docs/testing.md` ("What `.cache/` holds") says what such a clean removes, and `backup` says so each time it uses the default folder.
- A clean checkout holds no ignored file that an image's build would take: `git status` does not show ignored files, and the web's image copies its folder as it is. The root `.dockerignore` leaves out, at any depth, everything that `.gitignore` ignores, and `up`, `update`, and the demo's `reset` refuse an ignored path that it does not leave out.
- Not changed: `up` and `update` stay one action under two names, the smoke stack keeps the command name `test`, and the modules named after the preview keep their names though they serve the hosted stacks too. Other tools and documents use these names.

**What a container may take** (issue #319, 2026-12-29, the owner's choice of option 2: in the repository, with limits that an installation can set; the logs and the memory first). Until then no container of any stack had a limit: the logs grew until the disk was full unless the host limited them, and production and the demo shared a host with nothing between them. Decided, for every stack alike:

- **Every service has a limit** on its log, its memory, and the number of its processes. The compose files hold the defaults, chosen with a wide margin above a [measurement](../measurements/container-limits.md) of the largest imports, exports, and validations that the capacity of a dataset allows. A unit test fails for a service without one of them, in any of the four files.
- **An installation sets others** in the settings file that its stack has already: one value for all containers for the logs and the processes, and one per service for the memory of the four that work on the whole dataset, with one for the rest. A value that is no limit stops the start before a container changes. The settings and their defaults are in `infra/docker/README.md`, "What a container may take".
- **The log driver is `json-file`, named in the compose files.** It is Docker's default, so every stack that ran on the default keeps its driver, and a tool on the host that reads those files goes on. Not chosen: `local`, which compresses the files it has turned, but in a form that only Docker reads.
- **The limit of memory is firm**, without swap beside it. A container that leaks then ends and starts again, where with Docker's default it would first fill as much swap again and slow the host down for everyone on it.
- **Node's heap follows the limit by itself**, so there is no second number to keep in step. The defaults leave room for the heaps of all processes of a container at once, so that a process that needs too much ends at its own heap, with a line in the log, before the kernel ends it without one.

What stays with the host: enough memory (its swap no longer helps these containers) and disk for the sum of what its stacks take, limits below the defaults where it has less, the limits of its own reverse proxy and of Docker itself (images and the build cache are not limited here), and keeping a log for longer than the files hold. What follows of issue #319: the rights of the containers (capabilities, no new privileges, a read-only root), and the versions of the base images.

## Consequences

- The proxy's configuration names the exported root and the name `localhost`. A new CA (a lost `ca_data`) means a new root for the proxy, so the CA's volume and the `.cache/production-*` files go with the host's own backup. The database dump does not hold them.
- A production checkout whose `.cache/` was cleaned keeps running, and `stop`, `status`, and `backup` go on with it, but no script starts or updates it until its generated files are back (#321). A later version that adds a generated file to a stack that has its volumes must say how the file is first written.
- Every local process on the host that reaches `127.0.0.1:5275` can name a client's address, as with the preview behind a proxy. This is acceptable on a host without untrusted local processes.
- No script on the host reaches production's HealthyData. `healthyDataEndpoint` refuses the stack, and `pnpm healthydata:check production` reads the image's label.
- A restore is not scripted. Iteration 22 holds "backup and restore of OneDB" ([#101](https://github.com/SynArch-NL/WebArchi/issues/101)).
- The commands, the files, and a rollout are in `docs/testing.md`, "Production stack". The layout is in `infra/docker/README.md`, "The production stack".
