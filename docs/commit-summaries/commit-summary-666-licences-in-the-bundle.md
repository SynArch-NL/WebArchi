# Commit summary: the web's bundle and the images carry the licences of what they pass on (#666)

Closes #666.

## Scope

Whoever opens WebArchi gets the code of the web's packages, and now their licence texts too, in a file that the build writes and the web serves. The images that hold this repository's code hold `LICENSE` and `THIRD_PARTY_NOTICES.md`. The interface links neither yet: that is #524.

## Main changes

- **The file of the build.** `apps/web/licences/plugin.ts` is a small plugin of the web's build. It writes `licences/packages.txt` with every package whose code is in the bundle: name, version, licence, and all licence texts and notices in the package's root. It takes the packages from the modules of the chunks, the styles among them, and from the files that the build puts beside them. The code that Vite and Rolldown add themselves counts as theirs.
- **The check.** The build stops, and names every problem at once, when a package has no licence text or declares no licence. CI builds the web in the job `checks` and again in the image of the smoke stack.
- **The listed texts.** `apps/web/licences/listed.ts` holds the text of a package that ships none, with the address where it was read; the served file names that address. Today those are `@headless-tree/core` and `@headless-tree/react`, whose repository has the MIT licence in its root. The build also stops when a listed package ships a text of its own, declares another licence, or is not in the bundle.
- **The web serves three files** under `/licences/`: `packages.txt`, `LICENSE`, and `THIRD_PARTY_NOTICES.md`, in a location of their own in `apps/web/nginx.conf`: plain text in UTF-8, gzipped, asked for again each time as every file without a hash in its name, with the headers of every other answer. A file that is not there is a `404`, not the application.
- **The images.** The web, the app-api, the installation of the semantic assets, and the smoke stack's mock provider hold both files. `.dockerignore` names the Markdown files of the root that no image takes, instead of all of them.
- **Tests.** `apps/web/test/licences.test.ts` builds a small project with the plugin; `scripts/lib/image-licences.test.mjs` holds the Dockerfiles; `scripts/lib/web-config.test.mjs` holds the location; one step more in the smoke suite, whose floor is 175.
- **Documents.** ADR-0023 says how it stands; `infra/docker/README.md` ("The web") says what to do when the build stops; `docs/testing.md` has the step and the build's check; `THIRD_PARTY_NOTICES.md` points at the file of the packages.

## Choices

- **A plugin of our own, not Vite's `build.license`.** Vite's option writes a package without a text into its file as if nothing were missing, leaves out the code that the build tools add, and takes one file of a package that ships more, such as the second licence of DOMPurify.
- **The build is the check,** not a separate script: what is in the bundle is known there only, and both CI and every image build the web.
- **The web serves `LICENSE` and `THIRD_PARTY_NOTICES.md` too.** The issue asks for them in the image. The bundle and the icons hold parts derived from Archi, whose licence asks for its notice with every copy as the packages' licences do.
- **The images of the CA, its sidecars, and PostgreSQL** hold neither file: they are published images with entrypoint scripts, and none of the works in the notices is in them.

## The bundle

The scripts, the styles, and `index.html` are the same, byte for byte, as before the change. `packages.txt` names 38 packages in 216 kB, 24 kB gzipped, of which 98 kB is the one file that Vite ships. No page loads it.

## Validation

- `pnpm check`: passed.
- The smoke suite on a fresh smoke stack with Trilibre `main` at `fd524bf`: 175 of 175 steps, the new one among them.
- The build before and after the change compared with `diff -r`: `licences/packages.txt` is the only difference.
- Each of these makes a test or the build fail: the plugin without its error, without the files beside the chunks, without the notices, or without the build tools; the web's own build with one package taken off the list; `*.md` back in `.dockerignore`; the app-api's image without the two files; the application as the fallback of `/licences/`.
- Not run: the GUI suite locally, as no flow and no script changes; CI runs it.

## Known limitations and follow-up

- The app-api's image keeps its packages as published; a few ship no licence file. The issue leaves that out.
- The interface has no link to the files yet: #524.
- A style that imports a style of a package by `@import` would not be seen, as Vite puts it in without a module. The web has none, and a test holds that.
