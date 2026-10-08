# Commit summary: iteration 3, the archive format

## Scope

Workset 5 of iteration 3: reading a `.archimate` file from its bytes in `packages/archimate-io`, as Archi opens it. The file is either a zip archive with `model.xml` and the images in `images/`, or the plain XML of the model. This workset also adds the image paths in Archi's format and adding image bytes the way Archi's `ArchiveManager` does. Writing archives follows with the serialiser in workset 8.

## Main changes

- **`readArchimateFile(bytes, options)`** (`read.ts`) returns the model, the warnings, the images by path, and whether the file was an archive:
  - a file that starts like a zip archive is unpacked with fflate (new runtime dependency `fflate` 0.8.3). Only `model.xml` and the entries in `images/` are read, as Archi's `loadImagesFromModelFile` does; directory entries and other files are ignored;
  - the total unpacked size that the entries declare is checked against `maxUnpackedBytes` (default 512 MiB) before anything is unpacked. fflate allocates exactly the declared size, so a zip bomb cannot use more memory than the limit;
  - new error `ArchiveError`: an archive that cannot be read, is too large, or has no `model.xml`. Archi then fails with an XML error;
  - new warning `MissingImage`: an image path of the model without an image in the file, reported once per path;
  - the images are returned referenced or not, as Archi loads them; Archi drops unreferenced images when it saves.
- **`decodeXml`** (`decode.ts`): the encoding comes from a byte order mark (UTF-8, UTF-16), else from the XML declaration, else UTF-8. An unknown encoding or invalid bytes give an `XmlError` with a readable message. `TextDecoder` is declared locally, as `crypto` is in core, so the package keeps no DOM or Node types.
- **Images** (`images.ts`):
  - `isImageName`, `fileNameExtension`, and `createImagePath`: names in Archi's form, `images/_` with 22 characters and the extension in lower case;
  - `addImage`: bytes that are already there keep their path; a path that is in use for other bytes gets a new name; bytes that are not an image Archi can show are refused (`Not a supported image file`);
  - `imageFormat` recognises the formats of SWT (PNG, JPEG, GIF, BMP, ICO, TIFF) by their first bytes.
- **Parser:** the `LaterModelVersion` warning now carries the position of the model element instead of the end of the file.
- **Tests** (20 new, 105 in the package):
  - Archi's `model_zipped.archimate`: both images, their formats, and no missing images;
  - archives built in the test: images and other entries, stored entries, no `model.xml`, a damaged archive, the size limit, and errors of the model passed on;
  - missing images, and the encodings: UTF-8 with and without a byte order mark, UTF-16LE, ISO-8859-1 from the declaration, invalid bytes, an unknown encoding;
  - image names, extensions, and paths; `addImage` with the cases of `ArchiveManagerTests` on Archi's test images; the image formats.
- **Documentation:** `THIRD_PARTY_NOTICES.md` and `docs/todo.md`.

## Affected Archi sources

- Ported:
  - `IArchiveManager.FACTORY.isArchiveFile` from `com.archimatetool.editor/src/com/archimatetool/editor/model/IArchiveManager.java`;
  - `ArchiveManager.loadImagesFromModelFile`, `isImageName`, `createArchiveImagePathname`, `getFileNameExtension`, and `addByteContentEntry` from `com.archimatetool.editor/src/com/archimatetool/editor/model/impl/ArchiveManager.java`.
- Tests translated: `ArchiveManagerTests` (adding images, loading the images of the zipped model). Its test images and zipped model are read from the submodule.
- Archi names images with EMF's `EcoreUtil.generateUUID`; WebArchi builds names of the same form from random bytes, without EMF (EPL) code.

## Deviations from Archi

| Archi | WebArchi | Reason |
| --- | --- | --- |
| A zip archive without `model.xml` is read as XML and fails with a parse error | `ArchiveError` with the reason | A clear message |
| No limit on the unpacked size | `maxUnpackedBytes`, 512 MiB by default | Uploaded files will be read on the server |
| A missing image is not reported | `MissingImage` warning | The user sees that an image is lost, for example for a model whose images were in a folder |
| An image is checked by loading it with SWT | Checked by its first bytes | No image decoder needed; the formats are the same |
| An `images/` directory entry would be stored as an empty image | Directory entries are ignored | Archi never writes them |

## Validation

- `pnpm check` (generator check, typecheck, lint, format, depcruise, 326 unit tests) with its own exit code: passed.
- **Smoke tests:** not affected; no app uses the package yet, and the Docker images install only their own workspace packages. No stack test was run; HealthyData was not involved (the script-managed clone is at `e4bbfa1`, `origin/main`). **Preview:** no update needed.

## Limitations and follow-up

- A plain XML model whose images are in an `images/` folder next to it (Archi's format in a Git folder) can only be read without those images; a later import of several files could pass them along.
- Writing archives, with only the referenced images as Archi does, comes with the serialiser (workset 8).
- The compatibility handlers (workset 6) and the model checker (workset 7) still have to run on the result.
