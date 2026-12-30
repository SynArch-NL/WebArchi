# Commit summary: fixes of the review of the bundle's licences (#666)

Refs #666. The review of pull request #683, of [the licences in the bundle and the images](commit-summary-666-licences-in-the-bundle.md), had six findings, one at P2 and five at P3. None could be refuted, and all are fixed.

- **Code that a package copied from another project was served without that project's notice** (P2). The list has a second part for it, `COPIED` in `listed.ts`, and `packages.txt` gives each of these notices with the package that holds the code. The files of all 36 packages in the bundle were searched for comments that name another project or a build tool. Six packages hold code that their own licence files do not name: React Aria (two files of Microsoft's tabster), entities (a function of he), and DOMPurify, dockview-core, dockview-react, and markdown-it (helpers of Babel, which the last three have from the runtime of Oxc, with a notice of its own). All of it is under the MIT licence. mdurl and d3-ease name theirs themselves, and what React Aria took from React has the text of React's own entry.
- **More ways into the bundle would pass the check unseen** than a style's `@import`: a web worker, a small file that a style or a script names, which Vite writes into it, and a class that a style takes from another. The web goes none of them, and the test that held this for `@import` holds them all now, also for the repository's own packages.
- **Two stops of the build had no way out that a document named.** A package that declares no licence can be listed now, also when it ships a text. `infra/docker/README.md` says what to do for each stop. A helper of the compiler is known by its package without the version, so an update of the compiler does not stop the build again.
- **Three sentences said more than holds:** in `THIRD_PARTY_NOTICES.md` (two packages are named there, for what is derived from them), in `infra/docker/README.md` (which images hold the two files), and in the first commit summary (which image builds the web).
- **A comment in `production.test.mjs`** still said that all Markdown files of the root stay out of a build.
- **No test held two versions of one package, or an empty licence file.** `licences.test.ts` has both now.

A short second review of these fixes had four findings, which are in the list above as they were fixed: the helpers of Babel in three more packages, the further ways into the bundle, the helper of the compiler, and DOMPurify's notice, which named a part that it no longer holds.

## Archi

Nothing ported.

## Validation

- `pnpm check`: 9,834 tests passed (4 skipped), and the 32 of the performance suite.
- Each of these makes a test fail: an empty licence file taken as a text; a copied notice not written, or not checked against the bundle; one entry per name instead of per version.
- The web's build writes `packages.txt` with 38 packages, now 228 kB and 26 kB gzipped; the scripts and the styles did not change.
- The smoke suite and the GUI suite run in the pull request's CI. The first commit had the smoke suite on a smoke stack with Trilibre `main` at `fd524bf`: 175 of 175 steps.

## Known limitations

- The build cannot see that a package copied code from another project. `infra/docker/README.md` says to look for it when a package comes in; an update of a package can bring such code too.
- Those of the first commit summary.
