# Commit summary: iteration 20c, the review fixes of worksets E8 and E9

## Scope

The fixes of the independent review of the commits 22ef660 (workset E8, the preview's mail through Microsoft 365) and 1eeeed7 (workset E9, the client's address behind Caddy) on pull request #47, on `email-login`. The full review of `AGENTS.md`: the code review skill at high effort over correctness and regressions, security, tests, and documentation. The skill ran without its own verification, so the author agent checked every finding against the code and tried to refute it. It is posted on the pull request as a comment review marked "Claude review" (review 5738176316), with one inline comment per finding. Ten findings, none refuted, one only partly confirmed; nine are fixed, and the partly confirmed one is fixed by recording its reason.

## Findings and fixes

1. **The code mail named `:5273` after the publication on 443** (confirmed). `.cache/preview-mail-credentials` takes an optional `PUBLIC_WEB_URL` (`https://host` or `https://host:port`), the web the mail names, `https://<name>:5273` by default; `docs/testing.md` says to set it to `https://<preview-name>` with the publication.
2. **The smoke step could not tell whether `real_ip_recursive` is on** (confirmed). A third probe sends `203.0.113.11, 127.0.0.1` through the trusted loopback, whose rightmost hop is trusted: the app-api must see `203.0.113.11`, where it would see `127.0.0.1` without the recursion. The host's address must be none of the forged ones.
3. **Catch-all ranges were accepted as trusted proxies** (confirmed). `web-config.sh` refuses a range wider than `/8` for IPv4 and `/16` for IPv6, such as `0.0.0.0/0` and `::/0`.
4. **Glob characters could expand in the split** (confirmed, minor). The split runs with `set -f`; `*` and `?` are refused as they are.
5. **SMTP settings went unchecked beside Microsoft Graph** (confirmed, minor). With Graph, `WEBARCHI_SMTP_USER` and `WEBARCHI_SMTP_ALLOW_PLAINTEXT=true` are refused as a second transport, and `WEBARCHI_SMTP_ALLOW_PLAINTEXT` is parsed with either transport, so a malformed value fails at start.
6. **Section 10 of the agreements still described the preview as LAN-only** (confirmed). It now records the publication behind Caddy, the user's decision O9 of 2026-11-02, with the trusted proxy.
7. **The preview was not rolled out, and no exception recorded** (partly confirmed). The rollout of iteration 20c is blocked until the user's mail settings exist: `scripts/stack.mjs` refuses a preview update without `.cache/preview-mail-credentials`, and without mail the user's own account `<admin-account>` could not sign in, as its address is not verified yet. This summary and `docs/todo.md` record it; the preview is updated once the app registration and the file exist.
8. **The todo's next step was stale** (confirmed). It names the review fixes, the replies, the pull request ready and merged, the user's app registration and file, and then the preview's update.
9. **No single flight for the Graph token** (confirmed, minor). Concurrent sends share one token request, and a send whose token Graph refuses drops that token only, not a newer one.
10. **A stale doc comment above `senderAddress`** (confirmed). `parseMail` has its comment back, now naming both transports.

## Changes

- `scripts/lib/preview-mail.mjs` and its test: `PUBLIC_WEB_URL`.
- `tests/integration/smoke-suite.mjs`: the probe past a trusted hop, the host's address against every forged one.
- `infra/docker/web-config.sh` and `scripts/lib/web-config.test.mjs`: the narrowest prefixes, `set -f`, the refusals of catch-all ranges and glob characters.
- `apps/app-api/src/config.ts` and `test/config.test.ts`: the second transport's settings refused beside Graph, the flag parsed with either, `parseMail`'s comment.
- `apps/app-api/src/mail/graph.ts` and `test/graph-mailer.test.ts`: the shared token request.
- `docs/development-agreements.md` (section 10), `docs/testing.md` (`PUBLIC_WEB_URL`), `docs/todo.md`.

## Archi sources

None.

## Validation

- `pnpm check` (generation, typecheck, lint, format, depcruise, 2649 unit tests in 233 files, 10 performance tests): clean.
- The stack run on the smoke stack under the machine-wide lock, with HealthyData at `origin/main` `7a96e79`: 138 of 138 smoke steps, the trusted proxy's step with "past the trusted hop 203.0.113.11", and 112 of 112 GUI tests; the stack down afterwards.
- Not performed: the preview's update, for the reason of finding 7.

## Known limitations and follow-up

- As in the summaries of E8 and E9.

The installation's values in this summary were replaced by placeholders on 2026-12-04 (#291).
