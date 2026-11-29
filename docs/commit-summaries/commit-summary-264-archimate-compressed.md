# Commit summary: the .archimate export travels compressed (#264)

## Scope

Issue #264, found by the agent's review of pull request #251. The branch is `perf/264-archimate-compressed` from `main` at `e2f905f`.

The `.archimate` export, the most used export, travelled uncompressed. The app-api labels it `application/octet-stream`, also when it is plain XML because the model uses no images, and the web's nginx compresses by type. The Open Exchange export has been gzipped since #242.

## Changes

- **The media type stays `application/octet-stream`.** A first attempt labelled plain XML `application/xml`, which nginx already compresses. It was dropped, because the issue asks that the browser download the same file as before. Archi's file has no media type of its own, and a browser could give a file of an XML type the extension `.xml`, as some add the extension of the type to a name whose extension they do not know.
- **`apps/web/nginx.conf`:** a location of its own within `/api/` for the export of a model (`^/api/models/[^/]+/export$`).
  - It gzips `application/octet-stream` beside JSON and XML.
  - The proxy's settings of `/api/` hold there too, all but `proxy_pass`, which it repeats.
  - Elsewhere a stream of bytes stays as it is: a model's image of an unknown format, whose strong ETag gzip would weaken, and a template, an archive.
- **The archives are not compressed again.**
  - `ModelFile` (`apps/app-api/src/models/catalog.ts`) says whether its bytes are compressed already: the CSV zip, and an `.archimate` file with images, an archive.
  - The export route marks those with `Content-Encoding: identity` (`asItIs`, `apps/app-api/src/routes/as-it-is.ts`). nginx's gzip leaves an answer that names a coding as it is, as for the answers of #252.
  - The header of `as-it-is.ts` names both kinds of answers that are marked.
- **Tests:**
  - `apps/app-api/test/models.test.ts`: the export of Archisurance is `application/octet-stream` without a coding, and the archive of a model with images is `application/octet-stream` with `identity`.
  - `apps/app-api/test/as-it-is.test.ts`: the CSV zip names `identity`.
  - The stack smoke suite's compression step (`tests/integration/smoke-suite.mjs`) also reads the demo model's `.archimate` export. It is gzipped for a client that accepts it, and the same bytes for one that does not. The kitchen sink's `.archimate` export, an archive, and the CSV zip name `identity` and are not gzipped; before, the step checked the demo model's `.archimate` export there.
- **Documents:**
  - `docs/testing.md`: the smoke table;
  - `infra/docker/README.md` ("The web");
  - the comments of `nginx.conf`;
  - the plan's section 4.7, with the sizes.

No Archi source is involved.

## Measurement

On the smoke stack, the demo model's `.archimate` export read through the web with a client that does not decode it: 110,250 bytes without gzip, 13,823 with it, `application/octet-stream` both times. The bytes without gzip are those of the export before this workset.

## Validation

- `pnpm check` passed: 3265 unit tests, with 1 skipped, and the 20 performance tests.
- On a fresh smoke stack, HealthyData at `origin/main` `f6071c6`:
  - `pnpm smoke:integration`: 154 of 154 steps passed, the compression step with the `.archimate` exports among them;
  - `pnpm test:gui --trace off library`: 12 passed. These are the flows that download the `.archimate` file and import it again: on the desktop with its name `.archimate`, and from the touch shell's `⋯` on the phone, the tablet, and the PC.
- Not tested: the download in Safari or Firefox. The media type, which decides their name of the file, is the same as before. The codings are new on this download: `gzip`, a transport coding that browsers decode for a download (Firefox keeps it only for extensions such as `.gz` or `.zip`), and `identity`, which the Open Exchange export with metadata has carried since #252.

## Known limitations

- `Content-Encoding: identity` is reserved for `Accept-Encoding` (RFC 9110, 8.4.1), as for the answers of #252. Browsers and the web's nginx take it as no coding.
- An `.archimate` file with images is not compressed further: its images are compressed already, and its XML inside the archive is deflated.
