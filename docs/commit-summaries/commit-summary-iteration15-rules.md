# Commit summary: iteration 15, the rules

## Scope

Workset 2 of iteration 15 (specializations, the Properties Manager, and images), on the branch `iteration15`. The pure rules that the app-api and the web share, in `packages/core`, ported with Archi's tests where Archi has them:

- the names, concept types, usage, and order of specializations, and what the Specializations Manager accepts;
- the keys of user properties with their usage, and a change of keys as the Properties Manager makes it;
- the image formats with SVG, Archi's image paths, the bytes kept once, and the size to which Archi scales an image;
- Java's comparisons of strings that these rules use.

## Archi sources

Archi's own code, MIT; each module names its sources in its header and in `THIRD_PARTY_NOTICES.md`.

- **`model/util/ArchimateModelUtils`** (`com.archimatetool.model`): `hasProfileByNameAndType`, `getProfileByNameAndType`, `findProfilesForConceptType`, `findProfilesUsage`, `isMatchingProfile`, and `sortProfiles`.
- **`tools/ProfilesManagerDialog`** (`com.archimatetool.editor`): `isValidProfileNameAndType`, `generateNewProfileName`, `canHaveImage`, the rename of the Name column (a name that differs only in case is accepted), and the Restricted To column (the types it offers, sorted by name without case, and no change while the specialization is in use).
- **`propertysections/UserPropertiesManagerDialog`:** the keys and their usage (`getAllUniquePropertyKeysForModel`), their order (`compareToIgnoreCase`), and `okPressed` (renames first, then deletes, each property by the key it had).
- **`model/impl/ArchiveManager`:** `isImageName`, `createArchiveImagePathname`, `getFileNameExtension`, `getImagePaths`, and `addByteContentEntry`, already ported in iteration 3; **`propertysections/ImageManagerDialog`:** the file types of its dialog; **`ui/ImageFactory`:** `getScaledSize`.
- **The tests:** `ArchimateModelUtilsTests` (`hasProfileByNameAndType_Model`, `findProfilesForConceptType`, `findProfileUsage`, `findProfilesUsage`, `isMatchingProfile`), `ArchiveManagerTests` (already translated), and `ImageFactoryTests` (`getScaledSize`, `getScaledImageSize`).

## Main changes

- **`packages/core/src/profiles.ts` (new):** `profileByNameAndType`, `hasProfileByNameAndType`, `isMatchingProfile`, `profilesForConceptType`, `profilesUsage`, `sortProfiles`, `isValidProfileName`, `canRenameProfile`, `canChangeProfileType`, `newProfileName` ("Specialization N"), `canHaveProfileImage`, and `PROFILE_CONCEPT_TYPES`. `matchingProfile` of the paste (iteration 14) now compares names as Java's `equalsIgnoreCase` does.
- **`packages/core/src/property-keys.ts` (new):** `propertyKeyUsage` (every user property under its exact key, the empty key too, sorted without case), `withChangedKeys` (a list after renames and deletes, or none when it stays), `changesPropertyKeys`, and `comparePropertyKeys`.
- **`packages/core/src/images.ts`:** moved from `packages/archimate-io/src/images.ts`, which re-exports it, so that the web app can name new images as Archi does. New:
  - `imageFormat` recognises SVG by its text: UTF-8, a byte order mark allowed, whose root element after the XML declaration, comments, and a document type is `svg`; so `addImage` takes SVG images too;
  - `IMAGE_MEDIA_TYPES`, the media type of each format;
  - `MAX_IMAGE_BYTES` (2 MiB, decision K), which `packages/model-rdf` now takes from `core`;
  - `scaledSize`, Archi's `getScaledSize` with Java's `float` arithmetic.
- **`packages/core/src/java-strings.ts` (new):** `javaTrim`, `equalsIgnoreCase`, and `compareToIgnoreCase`, which `label-expressions.ts` and the reader of the app-api had as private copies. A unit whose case mapping has more than one unit stays as it is, as in Java, and `İ` maps to `i` in lower case, its simple mapping.
- **`apps/app-api/src/models/image-types.ts`:** the media type of an image comes from `imageFormat` of `core`, so an SVG image is served as SVG by its text too.
- **`THIRD_PARTY_NOTICES.md`:** the new and moved modules and tests with their Archi sources.

## Deviations from Archi

- **Image formats** are recognised by their first bytes, and SVG by its text; Archi decodes an image with SWT, which reads SVG from Archi 5.10.
- **The Properties Manager's keys leave out the model's metadata entries,** which Archi counts too and fails to delete.
- **Keys that differ only in case** sort in a fixed order (without case, then exactly); Archi lists such keys in the order of their first property in the model (a `LinkedHashMap`, sorted stably).

## Tests

- **`packages/core/test/profiles.test.ts` (new):** the cases of `ArchimateModelUtilsTests`, the first match of `getProfileByNameAndType` and the paste, Java's comparison of `ß`, the usage in the model order, `sortProfiles`, and the rules of the Specializations Manager (a blank name, a no-break space, a rename in case only, a type change while in use or onto a taken name, "Specialization N", which types can have an image, the types offered).
- **`packages/core/test/property-keys.test.ts` (new):** the usage with the empty key, keys that differ in case, and the metadata left out; renames, deletes, a swap of two keys, a merge, and a list that stays; Java's `trim` and comparisons without case.
- **`packages/core/test/images.test.ts`:** moved with the module, with SVG images (a declaration, a byte order mark, a comment, a document type, a prefix; other text and bytes that are not UTF-8 refused), an SVG added as Archi adds images, the media types, the image paths of a model, the largest image, and the cases of `ImageFactoryTests`.

## Validation

- **`pnpm check`:** passed in full: the generators, typecheck, lint, format, dependency rules, `pnpm test` (1898 tests in 156 files), and `pnpm test:performance` (6 tests). A first run stopped on a byte order mark written into a test as a character instead of an escape, and on the format of the reader.
- **Smoke tests:** not affected: the app-api serves the same media types for the stored images of the reference models (PNG and JPEG), and its reads of property keys and values sort as before.
- **Preview:** rolled out with `pnpm stack:preview:update`, its data and install profile `demo` kept.
- **HealthyData:** `main` `a7c0f3a`.

## Known limitations and follow-up

- **Next:** workset 3, images in the app-api: `addImage` and `deleteImage`, the images read with their use, and a paste's new image path in Archi's form.
