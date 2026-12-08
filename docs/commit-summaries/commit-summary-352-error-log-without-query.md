# Commit summary: the web's error log and Fastify's warning without the query (#352)

## Scope

Issue #352, found by the review of pull request #349 (#299): two places still wrote a request's address with its query into a log of a stack, after #113 and #299 had made both request logs name a request by its path. The query may hold a sign-in's code and state, a search's text, the route to return to, or the name of an imported file.

- **nginx's error log**, the web container's standard error. Every line of it that belongs to a request names the request line and, once the request is at the app-api, the upstream's address, both with the query, in a format that nginx fixes. A healthy stack writes such lines: every import of a file above nginx's request body buffer gets a `[warn]` line with `?fileName=…`.
- **Fastify's warning for a reply sent twice**, in its two forms, the error `FST_ERR_REP_ALREADY_SENT` and a plain message.
- **The level `trace`**, decided to stay documented (choice 3).

Not included, as the issue says: what the app-api logs of a failure of storage or mail (#308), and what production's containers may log (#319).

## Choices

1. **nginx's error log: a filter that cuts the query from `request:` and `upstream:`.** The web's entrypoint makes a named pipe, starts `infra/docker/web-error-log.sh` (awk, BusyBox's in the image) on it, and starts nginx with its standard error on the pipe; the filter writes every line on to the container's standard error as soon as it has read it, with the query cut from the two fields, from the `?` up to the space before the protocol or the closing quotation mark. It is the one option that reaches every line of a request: the request body and the answer buffered to a temporary file, a failure at the proxy (the return of a sign-in with its code and state among them), and nginx's own refusals. It keeps the error log's level and what an operator reads in it: the path, the upstream's address, the host. **Not chosen:**
   - A request body buffer as large as an import (`client_body_buffer_size 32m` for `/api/`): nginx would hold every body of up to 32 MiB in memory, before the app-api has authenticated the request, which lets a client without a session claim that memory per request; and it closes the one warning only.
   - An unbuffered request for the import routes (`proxy_request_buffering off`): the app-api would hold a connection for the whole upload of a slow client, and it too closes the one warning only, not the answer buffered to a file, the failures at the proxy, or the refusals.
   - A higher threshold of the error log (`error_log … error`): it hides the `[warn]` lines only; the failures at the proxy and the refusals are `[error]` lines and keep their query. `crit` hides those too, and with them the one line that tells an operator that the app-api could not be reached or did not answer.
   - `sed` as the filter: BusyBox's `sed` has no unbuffered mode and holds the lines of a pipe until its buffer fills (tried in the image), so a running stack's error log would show nothing for a long time.
2. **Fastify's warning: the logger's hook of every call (pino's `hooks.logMethod`), for both forms.** `withoutQueryOfReplySentTwice` in `apps/app-api/src/request-log.ts` finds the warning by Fastify's texts and the code `FST_ERR_REP_ALREADY_SENT`, and puts the path in place of the address before pino reads the arguments: in the error's message and stack, which pino also writes as the line's `msg`, and in the plain message. Every other call passes unchanged. The error is Fastify's own, made for that one line, so the hook cuts it where it stands. **Not chosen:**
   - A serialiser of `err`, which the issue named for the first form: pino takes the line's `msg` from the error's message before any serialiser runs, so the address would stay in `msg`; and the second form, a plain message, has no `err` to serialise. Fastify's own serialiser of `err` is pino's, which the app-api does not depend on directly, so a serialiser of its own would also have to copy pino's.
   - Leaving the second form documented: the hook closes it with the same pattern, at no cost beyond the first.
   - Fastify's `logController` option: Fastify's warning for a reply sent twice does not go through it; `lib/reply.js` logs it through the reply's logger directly.
3. **The level `trace`: stays documented, for development only.** No stack's compose file passes `WEBARCHI_APP_API_LOG_LEVEL`, so every stack logs from `info`, and only a development server reaches `trace`, with the developer's own requests. **Not chosen:**
   - The app-api refusing `trace`: it takes away a level that serves a developer who looks at a request that Fastify cannot parse, for a stack that cannot set it anyway.
   - A stack refusing it: there is nothing to refuse, as no stack passes the variable.
   - Leaving out the error's `rawPacket`, the bytes that Fastify logs at `trace`: possible with the same hook, but it would make a copy of Node's error for a level that no stack runs.

## Changes

- `infra/docker/web-error-log.sh` (new): the filter, an awk program that flushes after every line.
- `infra/docker/web-entrypoint.sh`: the named pipe `/run/web-error-log`, made anew at every start; the filter on it; nginx, through the image's entrypoint, with its standard error on it.
- `apps/web/Dockerfile`: copies the filter into the image; its comment names it.
- `apps/web/nginx.conf`: the comment of the access log says where the error log goes.
- `apps/app-api/src/request-log.ts`: the hook `withoutQueryOfReplySentTwice`, in the logger's options.
- `scripts/lib/web-error-log.test.mjs` (new): the filter over the lines that the web image's nginx wrote for each case, with their queries put back; lines and fields that it leaves as they are, the `referrer:` among them; a query with a `?` of its own, an empty one, and a line that nginx cut at its limit; that it writes a line while its input stays open; and that the Dockerfile and the entrypoint use it.
- `apps/app-api/test/request-log.test.ts`: two routes of the test answer twice, one sending again once its answer is out, one answering while the headers that it wrote itself are out; both forms of the warning hold the path alone, and no line of either request holds the query. A test of the hook by itself: both forms, also with a stack that was read before, and calls that pass unchanged. The connection of the existing test over a connection is opened once for both.
- `tests/integration/smoke-suite.mjs`: the step "the web's error log and both request logs hold an import without its query" imports Archisurance (110 kB) through the web with a probe in `fileName`, and has nginx refuse a body that claims 40 MB from inside the web container; the web's error log has both lines by their paths, the access log and the app-api's log have the import, and none of the three holds the probe. The floor of passed steps goes from 152 to 153.
- `docs/testing.md`, "A running stack's log": "Where a query can still reach a log" says what the error log holds and how the filter cuts it, with its limits and tests; the hook of the warning; why `trace` stays; and the `Referer`, also as `referrer:` in the error log.
- `infra/docker/README.md`, "The web": a paragraph on the error log and its pipe.
- `docs/adr/README.md`: the row "What the request logs of a stack hold, and what may stay in a log" names the filter, the hook, and `trace`, with #352, and is now under the length of a cell; `scripts/paragraph-lengths.json` lists one over-long cell fewer for the index, and `scripts/lib/paragraph-lengths.test.mjs` pins 52 in all instead of 53.

No Archi source is involved.

## Validation

- Targeted: `scripts/lib/web-error-log.test.mjs` 5 tests and `scripts/lib/web-config.test.mjs` passed; `apps/app-api/test/request-log.test.ts` 9 tests passed.
- Each part undone makes its test fail: the filter without `fflush()` (with GNU awk) fails the test of a line written while the input stays open; the filter without `upstream` fails the cases with an upstream address; the logger without the hook fails the test of the two routes that answer twice; the hook without the cut of the plain message fails both tests of the warning; the hook without the cut of the stack fails the test of the hook with a stack read before it (V8 writes the stack at its first read, so in a running app-api the stack is cut with the message already).
- The filter in the web image, by hand, before the smoke run: the image of the smoke stack's web, with the new entrypoint and filter mounted and a configuration of its own whose upstreams listen on the container's loopback, in a container without a network. nginx 1.30.8 wrote, through BusyBox's awk, a `[warn]` line of a request body buffered to a temporary file over HTTP/1.1 and HTTP/2, an `[error]` line of a body above `client_max_body_size`, of a refused connection to the upstream (with a `referrer:`, which stays), and of an upstream that timed out, and a `[warn]` line of an answer buffered to a temporary file; every request line and upstream address without the query, while the access log had it. After `nginx -s reload` the new workers' lines passed the filter too, and `docker stop` ended the container with code 0 and nginx's last line in the log. The container was removed afterwards. Those lines, with their queries put back, are the cases of the filter's test.
- The smoke run on a fresh smoke stack built from this tree, with HealthyData at `main` `7befee5` (`pnpm healthydata:check` confirmed it): `pnpm smoke:integration` passed, 167 of 167 steps, the new one with "110250 bytes imported and 40 MB refused; the error log names both by their paths, and none of the three logs holds the query", and the step of the trusted proxy as before. The stack was taken down afterwards. The step was not run against the old entrypoint; by its construction it fails there, as it looks for both lines by their paths without the query, and the review of #349 saw the line of an import with `?fileName=…` in that log of a smoke stack.
- `pnpm check` passed: the generator check, typecheck, lint, formatting, the documents against the tree, the architecture rules, 5306 unit tests in 367 files with 2 skipped, and the 24 performance tests. A first run failed only on the pinned total of over-long paragraphs, 53 where the shortened row of the index made it 52; fixed above.
- Not run: the GUI flows, which this change does not alter (the web serves and proxies as before; only its standard error passes the filter); CI runs the whole GUI suite on the pull request. The preview is not updated from this branch.

## Known limitations and follow-up

- A client that writes a space or a quotation mark into its own query can leave the part after it in the error log: a browser encodes both, so only that client's own text remains.
- Should the filter end while nginx runs, nginx's next reload waits for good in the open of its error log, the pipe, which then has no reader, and nginx takes no reload after it, a renewed certificate among them, while it serves on with the certificate that it has and its health check stays green, until the container is restarted. (Corrected by the review fixes, `commit-summary-352-review-fixes.md`: this said that only the error log was lost and that nginx kept serving. The review fixes keep a reader on the pipe while awk is started anew.)
- The hook finds Fastify's warning by its texts. A change of them in an update of Fastify fails `apps/app-api/test/request-log.test.ts`, which then needs the new texts.
