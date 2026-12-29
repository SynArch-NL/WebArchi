# 0001. Archi source code as a git submodule at a fixed upstream commit

- Status: Accepted
- Date: 2026-10-06
- Amended: 2026-12-29 (issue #389): the pin is a release of Archi, and the reference images are of the same release ("The version")
- Resolves: open decision J from [development-agreements.md](../development-agreements.md) §12

## Context

WebArchi ports Archi to the web. The Archi source code serves as a read-only reference for model, behaviour, and notation. Generators also read directly from the Archi source files (`archimate.ecore`, `relationships.xml`, `viewpoints.xml`). So it must be fixed which Archi version is the reference, and that version must be available in CI.

The source was delivered as a zip download (`archi-master/`, 2,857 files, ±50 MB including 43 jars) without a commit hash. A comparison per blob hash showed that all 2,857 files are identical to upstream commit [`fbfa447`](https://github.com/archimatetool/archi/commit/fbfa4474c414477ce88257c956999fb9efdf9e69) of `archimatetool/archi` (2026-10-02, "Set default image upscale preference to true and rename helper method", version `5.10.0-SNAPSHOT`). Only file permissions differed.

## Options

1. **Include the zip copy in the repository.** Simple, but 50 MB including jars in our own history, and the upstream version stays implicit.
2. **Keep it outside version control** (`.gitignore`) with a download script. No bloat, but the pin then lives in a script instead of in git.
3. **Git submodule at a fixed upstream commit.** The standard git mechanism: the pin is visible in the tree, and clones and CI fetch exactly that version.

## Decision

Option 3. `archi-master/` is a shallow submodule of `https://github.com/archimatetool/archi.git`, pinned at a commit; until 2026-12-29 at `fbfa4474c414477ce88257c956999fb9efdf9e69`, since then at the one below. The folder name stays `archi-master`, so all references in the documentation remain valid.

## The version

The pin is the newest release of Archi at the time (the owner, 2026-12-29): `2e3c4235acce74aeeedba8026b7c721d16b0cf84`, the tag `release_5.12.1` of 2026-12-08. Before, it was a commit between two releases, while the reference images (`tests/gui/fixtures/archi-images/`) were drawn by Archi 5.5. Archi changed several figures between the two, so a drawing that followed the source differed from the image, and which one was right was open.

The source and the reference images are of one release. A newer release is taken up by an issue of its own, which moves both in one change.

## Consequences

- A new clone uses `git clone --recurse-submodules`, or `git submodule update --init` afterwards.
- Choosing a different Archi version is a deliberate change: update the submodule commit, rerun the generators, draw the reference images again (`pnpm make:archi-images`), go through what changed in the source since the earlier commit, and list the differences in the commit summary. `scripts/lib/archi-images.test.mjs` fails when the release that drew the images is not that of the source, and when a reference model, the recipe, or a font is not the one that they were drawn from; `tests/gui/fixtures/archi-images/drawn-from.json`, which the command writes, holds what they were.
- The Archi code is never changed inside the submodule. dependency-cruiser forbids imports from `archi-master/`.
- CI jobs that need Archi source files (from iteration 2) check the submodule out as well.
- The original zip copy is no longer needed: its content is that of the first pin, `fbfa447`, which is in the history of Archi's repository.
