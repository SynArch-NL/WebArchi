# Commit summary: a view as an SVG image from the app-api

## Scope

The first follow-up of the editing package (`commit-summary-editing-package.md`, the backlog item "A second shell" in `docs/todo.md`), on branch `feat/second-shell-followups` from `main` at `6dbf63a`, after the user asked on 2026-10-28 to pick the follow-ups up. The web app draws "Export View As Image…" in the browser, on the canvas's text measure; a second shell, or any client of the app-api, had no way to get a view as an image. This workset adds `GET /api/models/:modelId/views/:viewId/image`, which draws the view as a standalone SVG document on the same notation.

## Changes

- **`packages/core/src/images.ts`:** `imageSize(bytes)`, the natural size of an image from its bytes: a PNG (IHDR), JPEG (the first frame header, past the segments before it), GIF (the logical screen), or BMP (the info header, a negative height for a top-down image) by its header, and an SVG by its root element's `width` and `height` in pixels or, without both, its `viewBox`, as a browser reports them. Nothing for TIFF and ICO, and for bytes without a size. Tests in `packages/core/test/images.test.ts` with crafted headers.
- **`packages/notation/src/text.ts`:** `ESTIMATED_MEASURE`, a text measure without a browser that estimates each character's width from the advance widths of Helvetica (Adobe's metrics, a sans-serif font close to Segoe UI, Archi's default), bold a tenth wider, with Archi's line metrics for its default font and lines of about 1.2 of the size otherwise. `APPROXIMATE_MEASURE` (an average character width) stays as the tests' deterministic measure; with it, the app-api broke words of the Layered View in the middle ("Insuranc" and "e"), as its average overestimates lowercase text. Tests in `packages/notation/test/text.test.ts`.
- **`apps/app-api/src/models/view-image.ts`** (new): `viewSvg(reader, modelId, viewId)` reads the view and the model as the web does for its export, inlines the images that the view shows as data URLs at their natural size (an image the model lacks, or whose size its bytes do not give, is left out, as the web draws none it cannot load), builds the scene with the estimated measure, the model's ARM settings, and its fill colours, and answers the SVG document with its XML declaration, as `exportView.ts` of the web writes it.
- **The route** (`apps/app-api/src/routes/read-models.ts`, `read-contract.ts`): `GET /api/models/:modelId/views/:viewId/image?format=svg`, `image/svg+xml; charset=utf-8`, as a download named after the view (`Content-Disposition`), with the Content Security Policy and `nosniff` of the image route, since the document is the model's content. `format` takes `svg` only: a PNG needs a rasterizer with fonts in the app-api's image, which is a decision for the user; another value is 400 `InvalidRequest`. 404 `ViewNotFound` and `ModelNotFound` as the view read answers them.
- **`apps/app-api/src/models/file-names.ts`** (new): `safeFileName(name, fallback)`, which the catalog, the templates, and the route share; the two private copies in `catalog.ts` and `templates.ts` are gone.
- **The contract:** `packages/app-api-client` regenerated (`pnpm generate:app-api-client`).
- **Tests:** `apps/app-api/test/view-image.test.ts` on Archisurance in memory with an image object in the Layered View: the document and its headers, the names of the elements as its text, the image as a data URL at 3 by 2 pixels from a crafted PNG, an image the model lacks left out, the 404s, and SVG as the only format.
- **Smoke:** the read smoke (`tests/integration/read-smoke.mjs`) draws every view of the demo model and of the kitchen sink: a well-formed document (parsed with `saxes`) from the XML declaration to `</svg>`, every image a data URL, within the read budget, with the HealthyData calls and the slowest view reported.
- **Documentation:** `docs/testing.md` (the read smoke), `THIRD_PARTY_NOTICES.md` (the row of the view export names the app-api's module), `docs/todo.md`.

The web keeps its own export, drawn in the browser with the canvas's measure, which is the reference; the route serves every other client. Archi's export is the reference of both (`DiagramUtils`, `com.archimatetool.export.svg`); no code was ported.

## Validation

HealthyData `main` `1c25f37`.

- The tests of `core` (images), `notation` (text), and the app-api (all): green (20 image tests of core with 3 new, 13 text tests of the notation with 2 new, and 537 tests of the app-api with the 5 new ones, after the contract listing test took the route up)
- `pnpm generate:check`: green: the client is current with the contract
- The read smoke on the smoke stack runs once for the whole branch, under the machine-wide lock, with the GUI suite; its result is in `commit-summary-second-shell-followups-runs.md`.

## Known limitations and follow-up work

- The estimated measure is not the browser's: a label may break into lines where the browser does not, or the other way round. The widths are Helvetica's; a table of Segoe UI's own widths would come closer.
- A PNG, as Archi's export and the web's menu offer, needs a rasterizer with the fonts in the app-api's image (`resvg` or a browser); not added without the user's decision. The template thumbnails stay drawn in the browser for the same reason.
- The image route reads the view, the model, and every image as separate reads, each checked against the model's last change (ADR-0011); a change between them is not detected across the reads.
