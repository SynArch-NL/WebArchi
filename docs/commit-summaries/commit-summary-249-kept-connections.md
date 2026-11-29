# Commit summary: HealthyData's pool keeps its idle connections to PostgreSQL for 10 minutes (#249)

## Scope

Issue #249, workset F7 of the performance plan (`docs/performance-plan.md`, section 4.7). The branch is `perf/249-kept-connections` from `main` at `2dc7fe0`.

F7 asked to measure first what opening connections costs, from nginx to the app-api and from the app-api to HealthyData, and to keep connections open only where that shows a gain. Neither of those two hops shows one. The cost lay one hop further: HealthyData's pool of connections to PostgreSQL closes an idle connection after 10 s. The issue's scope was widened to that hop with this measurement (comment on #249).

## Measurement

A script signed in on a fresh smoke stack and read the Layered View of Archisurance through the web (`https://localhost:5274`, so nginx is included). The HealthyData commit was `origin/main` `f6071c6`. The script ran three phases:

- a read every 1.5 s for 45 s;
- reads after 2, 4, 6, 10, 20, and 31 s of quiet, each twice and each with a read right after;
- three bursts of four reads at once, each after 31 s of quiet.

Temporary lines, not in the repository, logged two things: nginx's `$upstream_connect_time` per request, and every new connection of the app-api to HealthyData with the time it took (undici's diagnostics channels).

- **nginx to the app-api:** nginx opens a new connection for every request (`proxy_pass` through a variable, without an upstream that keeps them). That took 0.000 s in 60 of 67 requests, and 0.001 s in 7. Keeping it open gains nothing.
- **The app-api to HealthyData:**
  - HealthyData answers `Keep-Alive: timeout=72`, so the client keeps a connection for about 70 s;
  - the app-api opened 8 connections at its start, and none during the reads and the quiet of up to 31 s;
  - it opened new connections only at the first burst, which ran more calls at once than before: 10 connections, 6 to 11 ms each, together.

  The client's settings need no change.
- **HealthyData to PostgreSQL:** after 6 s of quiet a read cost what it costs right after another, but after 10 s or more it cost about 40 ms more in HealthyData, with no new connection of the app-api. HealthyData's pool closes a connection that has been idle for `DB_IDLE_TIMEOUT_MS`, 10 s by default (its `src/validation/env.schema.ts` and `src/infrastructure/db/database.service.ts`). The next read must then open a new one, over TLS with a client certificate.

The time in HealthyData (`Server-Timing`), on `main` and with HealthyData's pool keeping an idle connection for 10 minutes:

| | `main` | 10 minutes |
| --- | --- | --- |
| A read of 10 calls, right after another or in the reads every 1.5 s | 27 to 38 ms | 26 to 38 ms |
| The first read after 10 s of quiet | 71 and 66 ms | 33 and 33 ms |
| The first read after 20 s of quiet | 67 and 70 ms | 38 and 34 ms |
| The first read after 31 s of quiet | 66 and 67 ms | 37 and 37 ms |
| A burst of four reads after 31 s, from its start to its last answer | 126 to 142 ms | 83 to 100 ms |

The reads after quiet ask the user or the role again (11 or 13 calls), which costs 2 to 8 ms of these figures.

This also explains the finding of #246 (F2). There, reading a user and its credential at once cost about 17 ms more, each time, 31 s apart. The client keeps its second connection for about 70 s, so the cost was HealthyData's second connection to PostgreSQL. With the pool keeping it, that read at once took 41 ms in HealthyData (the median of 4, with 13 calls), as much as one after the other.

## Changes

- **The three stacks** (`infra/docker/docker-compose.test.yml`, `docker-compose.preview.yml`, `docker-compose.production.yml`) give HealthyData `DB_IDLE_TIMEOUT_MS: 600000`, 10 minutes. HealthyData's pools hold at most `DB_POOL_MAX` connections, 10 by default, and one for its health check, so at most 11 sessions of PostgreSQL stay open while nobody reads. While HealthyData's own TLS files are renewed, the retiring pools stay open beside the new ones until their work is done, so the count can be twice that.
- **A test** (`scripts/lib/healthydata-database.test.mjs`) checks the setting in each of the three stacks.
- **The performance plan**, section 4.7: how F7 was measured and built; its row; and the cause in the sentence on F2, which named a connection of the app-api.
- **The commit summary of #246** gets the same correction: it named a connection of the app-api to HealthyData as the cost of reading at once. The comment in `apps/app-api/src/access/authentication.ts` says so too.

No Archi source is involved.

## Validation

- `pnpm check` passed: 3240 unit tests, with 1 skipped, and the performance tests.
- On a fresh smoke stack, HealthyData at `origin/main` `f6071c6`, whose container reports `DB_IDLE_TIMEOUT_MS=600000`:
  - the measurement above, on `main` and with the setting;
  - `pnpm smoke:integration`: 152 of 152 steps passed;
  - `pnpm test:gui --trace off access read-only quick-edits`: 9 passed.
- The preview and production stacks take the setting at their next update. The preview is rolled out after the merge.

## Known limitations

- A first read after more than 10 minutes of quiet still opens a connection to PostgreSQL.
- `measure:drag` and `measure:view` were not run again: their reads follow each other within seconds, so they did not meet the closed connections.
