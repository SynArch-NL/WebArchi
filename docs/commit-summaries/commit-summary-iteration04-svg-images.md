# Commit summary: iteration 4, images as SVG text and HealthyData main 993c2da

## Scope

Workset 5a of iteration 4, between the storage layer and the import route. It contains three changes:

- **Decision K revised.** On 2026-10-09 the user revised decision K: SVG images are stored as their SVG source, as text. Raster images stay bytes, because Archi models carry them and the export must give them back exactly.
- **HealthyData `main` `993c2da`.** The stacks now run HealthyData `main` `993c2da`. Pull request #20 there was made, approved, and merged at the user's request. It stores long values, which were refused with HTTP 500 since workset 5, and it passes the `code` of an error on.
- **Error codes.** The app-api now recognises the triple limit and the time limit by that `code`.

## Main changes

- **HealthyData** (SynArch-NL/HealthyData pull request #20, merged as `993c2da`, with its own commit note `docs/commits/2026-10-09-large-values-and-error-codes.md`):
  - `dtDecimal`, `dtInteger`, `dtString`, and `dtBinary` keep their values unique with `EXCLUDE USING hash ("value" WITH =)` instead of a btree constraint.
  - The idempotent schema converts existing databases.
  - Typed values are written with `ON CONFLICT DO NOTHING`, and their IDs read back in input order.
  - The error payload carries `code` and `retryable`.
- **Generator and assets:**
  - The structure term `mdl:imageSvg` (`xsd:string`, the SVG source of an image) joins the vocabulary and `RDF_TERMS`.
  - `shape:Image` no longer requires `mdl:imageData`. It allows at most one of each form and requires exactly one of the two (`sh:xone` over `shape:Image-withData` and `shape:Image-withSvg`).
  - The comments of `mdl:Image` and `mdl:imageData` describe the two forms.
- **`packages/model-rdf`:**
  - `svgSource` (in `images.ts`) gives the SVG source of an image when its path ends with `.svg` (in any case), its bytes are UTF-8, and re-encoding gives back the same bytes. A byte order mark stays part of the text. Text with U+0000 is excluded, because PostgreSQL text cannot store it.
  - `modelToTriples` writes such an image as `mdl:imageSvg`, any other image as `mdl:imageData`.
  - `triplesToModel` reads either form and refuses an image with both (`TooManyValues`) or neither (`MissingValue`).
  - `objectKindOf` knows `mdl:imageSvg`.
- **App-api:**
  - `HealthyDataError` takes its details as an object and carries the `code` of HealthyData's error payload.
  - The model store maps `ValidationResourceLimit` to `DatasetFull` and `ValidationTimeout` to `ValidationTimeout`; it no longer reads the message text.
- **Tests:**
  - `model-rdf`: an SVG with ☕ and 𝄞 and an `.SVG` with a byte order mark are stored as text. An `.svg` that is not UTF-8, an `.svg` with U+0000, and a PNG are stored as bytes. All of them come back byte for byte.
  - `object-kinds.test.ts` covers `mdl:imageSvg`.
  - `semantic-install`:
    - the stored model of `test/model-data.ts` has an SVG image;
    - the image shape refuses an image with neither form or both forms (`Xone`), bytes of the wrong datatype, a missing path, and two SVG sources;
    - shacl-engine supports `sh:xone`, as HealthyData uses it.
  - App-api: the client passes on the error code, and the store maps the codes.
- **Documentation:**
  - ADR-0007 records the two image forms and the rule for SVG, and the value limit and its fix in HealthyData.
  - Development agreements §3 and §12-K follow.
  - `docs/todo.md` adds workset 5a with the revised decision K; nothing is waiting for the user any more.

## Validation

- **HealthyData**, in its own repository:
  - `npm run typecheck` and `npm run build`;
  - 184 tests against a temporary PostgreSQL 16 container (removed afterwards);
  - a database with the old schema converted by hand.
- **Smoke stack**, rebuilt clean at HealthyData `main` `993c2da`. The value tables have the new constraints. Through the model store and the real HealthyData (a scratch script), all canonically equal with the same images, the dataset audit valid:

  | Model | Write | Read |
  | --- | --- | --- |
  | Kitchen sink, images of 182 B to 21 KB | 1.4 s | 0.12 s |
  | `model_zipped`, 26 KB and 6.5 KB | 0.4 s | |
  | Archisurance, a documentation of 60,000 characters | 1.8 s | |

- `pnpm check`: exit 0. `pnpm smoke:integration`: all steps pass.
- **Preview:** `pnpm stack:preview:update` moves it to HealthyData `993c2da`; its schema converts the value tables, and its data is kept.

## Limitations and follow-up

- No reference model contains an SVG image; the SVG form is tested with built images. The kitchen sink could get one in a later revision, saved by the user in Archi.
- An SVG that is not UTF-8 is stored as bytes, which keeps it exact.
