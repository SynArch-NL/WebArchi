# Commit summary: the external review of D1, an image's version without a request (#210)

## Scope

This commit fixes the two findings of the external review of 179e210, workset D1 (`commit-summary-performance-d1.md`).

## The findings

Both concern the version of an image's bytes, which D1 asked with a `HEAD` request before every load of an image (`imageLoadUrl`):

1. **P2: the request had no time limit.** The image's own load is bounded (`IMAGE_LOAD_LIMIT_MS`), the request before it was not, so one route that did not answer could hold the view's images, and the view, without end.
2. **P2: the image route ran twice.** Fastify answers a `HEAD` by running the route's `GET`, which reads the image's bytes from HealthyData to hash them, so every image was read twice: up to 8 MiB each, once only to learn its version.

Both held: neither could be refuted.

**Fixed, with no request at all.** A model's images have a version in the page (`newImageVersion` in `api/queries.ts`). It rises when the reads after an edit, or after another tab's change, read the images again (`invalidateReads` in `editing/EditingContext.tsx`). That happens only for the operations that can put other bytes under a path (performance plan C1): an import into a model and its inverse, a change of the images, and a change of the profiles.

- The images loaded after it come from the addresses of the new version (`&version=n`).
- Equal bytes keep their address in every view and at every load, as before.
- Without a version, the plain address.

## Changes

- `apps/web/src/api/queries.ts`: `newImageVersion` and the model's version in the address, without the `HEAD` request.
- `apps/web/src/editing/EditingContext.tsx`: `invalidateReads` gives a new version when the images are among the reads.
- `apps/web/test/views.test.tsx`:
  - an image keeps its address until a new version;
  - `invalidateReads` gives one only when the images are among the reads.
- `apps/web/test/mocks/handlers.ts`: no `HEAD` of the image route any more.

## Validation

- **`pnpm check`** passed: 3156 unit tests, with 1 skipped, and the performance tests.
- **The smoke stack**, with HealthyData at `origin/main` `0532da9`: the flows of images, specializations, the redraw, and the import of a model into a model (`images.spec.ts`, `specializations.spec.ts`, `redraw.spec.ts`, `import-model.spec.ts`) passed, 4 of 4.
