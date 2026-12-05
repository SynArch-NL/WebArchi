# Commit summary: the app-api marks the answers that render text of the request (#252)

## Scope

The fixes for the agent's own review of pull request #263 (issue #252). It was a full review at high effort, and a second pass tried to refute each finding. Seven findings survived, all fixed by one change of approach.

## Findings

The rules in nginx guessed, from the raw address, which requests the app-api renders back. The app-api decodes and routes the address otherwise:

- **A percent-encoded letter of `dc`** (`d%63.title`, `%64%63%2Etitle`) passed the rule of the query, and the app-api still read `dc.title`.
- **The export renders the query's `language` too** (`xml:lang` on every text), which the rule left out.
- **An ID with `%2F`** gets past the rule of the label previews. nginx's `$uri` is decoded into two segments, while the app-api routes on the raw path.
- **The rules copied the app-api's routes and decoding by hand,** and every new route or parameter that renders request text had to be added to them.
- **The unit test of the rules** covered a literal and an encoded dot only.
- **The smoke step's checks of the export passed without their rule,** as `application/xml` is not compressed until #242.
- **A reverse proxy in front of a published web** could compress these answers again.

## Changes

- **The app-api marks the answers** (`apps/app-api/src/routes/as-it-is.ts`, new). The route that renders text of the request beside a model's content sends its answer with `Content-Encoding: identity`, which names no coding. nginx's gzip leaves an answer that names a coding as it is, as compressing proxies commonly do. The route knows what it renders, however the request encoded it. The marked answers:
  - the two label previews (`read-models.ts`), on an answer in full;
  - the Open Exchange export when its query holds Dublin Core metadata or a language (`models.ts`). The app-api decides that from the query it decoded.
- **`apps/web/nginx.conf`:** the two rules are gone. The comment on compression says how the answers are marked.
- **The tests:**
  - `apps/app-api/test/as-it-is.test.ts` (new): the two previews name `identity`, and so does the export with `dc.title`, `d%63.title`, `%64%63%2Etitle`, or `language=en`. A view, the tree, the export without metadata, and the `.archimate` export name no coding. Without the mark in each route, it fails.
  - `scripts/lib/web-config.test.mjs` loses its test of the rules.
  - The smoke step now checks that the mark reaches the client through nginx: the previews and the export with metadata, `d%63`, or a language come as `identity`, the export without metadata does not, and the view is compressed. The checks of the export no longer depend on #242.
- **`infra/docker/README.md`** names the mark, and asks a reverse proxy in front of a published web to leave an answer that names a coding as it is. **`docs/adr/README.md`** describes the decision with the mark.

`identity` is a synonym for "no coding" that RFC 9110 reserves for `Accept-Encoding`. A browser, nginx, and the compressing proxies take it in `Content-Encoding` as no coding. It is chosen because nginx has no other way to leave a proxied answer uncompressed by what the answer says.

No Archi source is involved.

## Validation

- `pnpm check` passed: 3265 unit tests, with 1 skipped, and the performance tests.
- On a fresh smoke stack, HealthyData at `origin/main` `f6071c6`:
  - `pnpm smoke:integration`: 154 of 154 steps passed. The step found the view compressed, and the two previews (1,341 and 1,367 bytes) and the three exports with metadata or a language (220,668 to 223,493 bytes) as `identity`;
  - `pnpm test:gui --trace off formatting touch-shell-edits`, whose flows use the label previews: 16 passed.
