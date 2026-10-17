# Commit summary: iteration 15, images in the app-api

## Scope

Workset 3 of iteration 15 (specializations, the Properties Manager, and images), on the branch `iteration15`. The app-api adds and deletes the images of a model, as Archi's archive manager loads an image file and its save drops an image that nothing shows:

- `addImage`: the bytes of an image file under a path in Archi's form, or no change and the path of the same bytes when the model holds them;
- `deleteImage`: an image that no diagram object or specialization shows;
- each the inverse of the other; Set Image with a new file is the compound of `addImage` and `setFormat` (or, from workset 4, `setProfile`);
- the images read tells whether each image is used;
- a paste into another model keeps image bytes once and names a moved image in Archi's form.

## Archi sources

Archi's own code, MIT; only behaviour is taken over.

- **`model/impl/ArchiveManager`** (`com.archimatetool.editor`): `addImageFromFile` and `addByteContentEntry` (bytes that are there keep their path; a path in use gets a new name; "Not a supported image file"), `copyImageBytes` (a paste into another model), `getImagePaths` (the images in use, specializations included), and `saveModel` (only the images in use are saved).
- **`propertysections/ImageManagerDialog`:** the file types of its dialog, SVG among them since Archi 5.10.
- **`diagram/actions/PasteAction`**, through `CopySnapshot` and `PasteCommand.copyImageToTargetModel`.

## Main changes

- **The contract** (`operations-contract.ts`):
  - `AddImageOperation` (`path`, starting with `images/`; `data`, the file in base64, at most 2 MiB of bytes) and `DeleteImageOperation` (`path`), in the union of single operations;
  - `image` in the result: the path that `addImage` added or found, also for a dry run;
  - `ImagesResponse` items have `used`.
- **`apps/app-api/src/models/operations.ts`:**
  - `buildAddImage`: refuses data that is not base64 or no image (400 `UnsupportedImage`), more than 2 MiB (413 `ImageTooLarge`), and a path with characters that XML cannot hold (400 `InvalidText`); finds the same bytes by their exact stored literal (`pathOfBytes`, in hexadecimal and, for the text of an SVG file, in its SVG form); refuses a path that another image has (409 `ObjectExists`); writes the image with the model's last change. The inverse is `deleteImage`.
  - `buildDeleteImage`: refuses an image that an object of the model shows (400 `ImageInUse`, naming the object) and one that the model lacks (404 `ObjectNotFound`). The inverse is `addImage` with the image's bytes.
  - `pastedImages`: an image whose bytes the target model holds takes their path there; a path in use gets a new one from `createImagePath`, in Archi's form, where it took `images/id-…`.
  - The new reason codes, with their HTTP status in `routes/operations.ts`.
- **`apps/app-api/src/models/reader.ts`:** the images read searches the objects of the model that show each image (one search per chunk of paths) and answers `used`.
- **`packages/model-rdf`:** `imageToTriples`, the triples of one image, which `modelToTriples` and `addImage` share.
- **The generated client:** regenerated.
- **`apps/app-api/test/memory-healthydata.ts`:** the search of the fake HealthyData takes every datatype token that HealthyData takes (`xsd:hexBinary`, `xsd:int`, `xsd:boolean`, `xsd:dateTime`), not only `xsd:string`.
- **Docs:** ADR-0007 (images added in WebArchi), `docs/testing.md` (the operations smoke and the mutation measurements).

## Deviations from Archi

- **An image is at most 2 MiB** (decision K) and recognised by its first bytes or, as SVG, by its text; Archi has no limit and decodes the file.
- **An image that nothing shows stays** until `deleteImage` takes it, and the export leaves it out; Archi keeps it in memory until the model closes and its save leaves it out.
- **Archi's `copyImageBytes` gives a moved image a new name only when its path is taken;** WebArchi does the same, and also takes the path of the same bytes under another name, as `addByteContentEntry` does.

## Tests

- **`apps/app-api/test/image-operations.test.ts` (new):** an image added under its path, served with its type and bytes, deleted by its inverse and added again by the redo; the same bytes under another name (Archi's `img1.png` and `img1-copy.png`) change nothing, also in a dry run, which answers the path; an SVG stored as text, served as SVG, and found again; a path in use, a file that is no image, data that is not base64, a file above 2 MiB, a path that XML cannot hold, a path outside `images/`, and a model that is not stored; an image in use by a diagram object or a specialization refused by `deleteImage`; Set Image with a new file as one compound, undone with the image; the image in the export only while it is used.
- **`round-trip.test.ts`:** `addImage` and `deleteImage` in the operations of every type, and an SVG image shown by a component in the exported archive.
- **`paste.test.ts`:** a moved image's path in Archi's form, and an image whose bytes the target holds under another path.
- **`format-operations.test.ts`:** the images read with `used`, before and after an image object shows one.
- **`tests/integration/operations-smoke.mjs`:** a step for images: a PNG added, its bytes found again by a dry run, an SVG added and shown on a group in one compound, served as SVG, refused to `deleteImage`, exported in an archive that Archi's checker accepts, and both taken away again by the inverses.
- **`tests/integration/measure-mutations.mjs`:** `addImage` of a PNG of 26 KB, an SVG, and an image of 2 MiB, each with its inverse.

## Validation

- **`pnpm check`:** the generators, typecheck, lint, format, and dependency rules passed; `pnpm test` passed 1908 of 1909 tests in 157 files, and `pnpm test:performance` its 6 budgets. The one test that failed, a different one in each of two full runs (`search.test.tsx` of the web app and `restore-places.test.ts` of the app-api), timed out under the load of the full run and passes on its own; neither touches images. The full run took 299 to 326 s, where it took 199 s before this workset.
- **Smoke tests:** `pnpm smoke:integration` passed 83 of 83 steps on a smoke stack rebuilt with this workset, among them the new image step: `addImage` of a PNG of 26 KB in 1.2 s (the first write after a start), the dry run of its bytes in 68 ms, the compound of an SVG image and its `setFormat` in 1.5 s, its inverse in 0.9 s, and `deleteImage` in 0.6 s. A literal search for the hexadecimal and the SVG form of an image works against HealthyData `main`.
- **Mutation budget:** measured on the smoke stack on a copy of Archisurance, five times each with its inverse: `addImage` of a PNG of 26 KB took 0.40 to 0.56 s and its `deleteImage` 0.35 to 0.47 s; of Archi's `img1.png` (662 KB) 1.02 to 1.53 s and 0.72 to 0.89 s, most of it HealthyData's write of the value. An image of 2 MiB will take longer; the full measurement follows in workset 9, and whether a large image may stay over the budget is a question for the user at the iteration's check-in (`docs/todo.md`).
- **Preview:** rolled out with `pnpm stack:preview:update`, its data and install profile `demo` kept.
- **HealthyData:** `main` `a7c0f3a`, which the smoke stack confirmed as `origin/main`.

## Known limitations and follow-up

- **Next:** workset 4, specializations in the app-api.
