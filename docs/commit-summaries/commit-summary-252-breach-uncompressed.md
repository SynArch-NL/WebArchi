# Commit summary: the answers that render text of the request travel uncompressed (#252)

## Scope

Issue #252, a finding of the agent's review of pull request #251 (#242). Since #72 (F6), the web's nginx gzips JSON answers from 1 kB. Some answers render text that the request chooses beside the content of a model the user may read:

- the label previews render the query's `expression` with the model's text;
- the Open Exchange export writes the query's Dublin Core metadata (`dc.*`) into the file beside the model.

That is the pattern of BREACH. An attacker who can make the user's browser send such requests, and who sees the sizes of the encrypted answers, can recover the model's text guess by guess. It needs a page on the same registrable domain, as the session cookie is `SameSite=Strict`, and a view of the network. The user chose option 1 on 2026-11-28: leave exactly these answers uncompressed. The branch is `fix/252-breach-uncompressed` from `main` at `a2aef56`.

## Changes

- **`apps/web/nginx.conf`:** the location of `/api/` turns gzip off for:
  - the label previews, `GET /api/models/:modelId/views/:viewId/label-preview` and `GET /api/models/:modelId/tree/:folderId/label-preview` (by `$uri`, which nginx has decoded);
  - any request whose query holds `dc.` in any case, also with its dot as `%2E`, which the app-api decodes to a dot. Only the export takes such metadata.

  Within `if`, nginx keeps the location's proxy and changes gzip alone. The comment on compression says why, and names the user's choice.
- **`infra/docker/README.md`, "The web":** the uncompressed answers, and that a new route that renders text of its request beside a model's content joins them.
- **`docs/adr/README.md`, "Other decisions":** the user's choice among the three options.

No Archi source is involved.

## Tests

- `scripts/lib/web-config.test.mjs`: the two rules are read from `nginx.conf` and matched as nginx matches them:
  - the two label previews, but not a view or the tree;
  - `dc.`, `DC.`, `dc%2E`, and `dc%2e` in the query, but not a query without them, nor `xdc.`.
- `tests/integration/smoke-suite.mjs`, "web sends the answers that render text of the request uncompressed". Through the web, with `Accept-Encoding: gzip`:
  - a view is compressed;
  - the two label previews, with an expression whose literal text, rendered back, brings the answer above 1 kB, are not. The folder's preview renders its first concept, so the step takes the folder of the business actors, which holds them itself;
  - the export with `dc.title`, and with `dc%2Etitle`, is not.

  The export is not compressed today anyway: `application/xml` is not among nginx's `gzip_types` until #242 (pull request #251) adds it. The step holds then too.

## Validation

- `pnpm check` passed: 3265 unit tests, with 1 skipped, and the performance tests.
- On a fresh smoke stack, HealthyData at `origin/main` `f6071c6`, `pnpm smoke:integration`: 154 of 154 steps passed. The new step found the view compressed, and the two label previews (1,341 and 1,367 bytes) and the two exports with metadata (220,668 bytes) uncompressed. The label previews are JSON above 1 kB in the same location as the view, so without the rules nginx would compress them.

## Known limitations

- An answer whose size depends on text of the request, without the text itself, such as a search's matches, says what it says by its size, compressed or not. That is no question of compression, and stays as it was.
