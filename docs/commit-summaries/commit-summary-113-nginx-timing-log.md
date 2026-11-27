# Commit summary: the web's nginx logs the request's time and the app-api's Server-Timing (#113)

## Scope

Issue #113, raised by the preview's baseline (#68). The branch is `perf/113-nginx-timing-log` from `main` at `31ebbdb`.

The baseline of the preview's edits was read from three logs: the app-api's for the durations, HealthyData's audit for its transactions, and nginx's for the browsers. The HealthyData calls of a request are in the app-api's `Server-Timing` header, which no log kept, so they came from the smoke stack's measurement instead.

## Changes

- **`apps/web/nginx.conf`:** a log format of its own, `webarchi`, used by the access log. After nginx's own fields it holds:
  - the request's time (`request_time`);
  - the app-api's time (`upstream_time`);
  - the app-api's `Server-Timing` (`server_timing`), with the HealthyData calls, their time, and the request's total in the app-api.

  The upstream's fields are `-` for the files that nginx serves itself. The format is static, so it lives in `nginx.conf`, not in `infra/docker/web-config.sh`, which writes the settings that the environment chooses.
- **`docs/testing.md`, "A running stack's log":** how to read a stack's baseline of edits and reads from this log alone, with a line as nginx writes it.

No Archi source is involved.

## Validation

- `pnpm check` passed: 3231 unit tests, with 1 skipped, and the performance tests.
- On a fresh smoke stack, HealthyData at `origin/main` `f6071c6`:
  - `pnpm smoke:integration`: 152 of 152 steps passed;
  - the web's log afterwards holds lines such as `"POST /api/models/…/operations HTTP/1.1" 200 413 "-" "node" request_time=0.107 upstream_time=0.107 server_timing="healthydata;dur=105.5;desc=\x225 calls\x22, total;dur=106.5"`, and, for a script that nginx serves itself, `request_time=0.000 upstream_time=- server_timing="-"`.
- The preview logs the new format after its next update; its baseline is not taken again here.
