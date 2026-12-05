# Commit summary: the web's sanitiser library on a version without a known advisory (#377)

## Scope

Issue #377, found by the daily audit of production dependencies of #320 (pull request #375): `pnpm audit --prod` reported one high advisory, GHSA-hrxw-jjj6-2g2j, against `dompurify` 3.4.18, the sanitiser of rendered documentation in `apps/web` (ADR-0022). This workset updates `dompurify` to 3.5.1 and checks that the sanitiser of ADR-0022 holds on it. No code of the application changes.

The branch is `fix/377-dompurify-updated` from `main` at `640de46`.

## Changes

- `apps/web/package.json`: `dompurify` `^3.4.18` → `^3.5.1`, the newest release. The advisory is fixed in 3.5.0; 3.5.1 fixes more of the library's edges (below) and is what a fresh install of `^3.5.0` takes anyway.
- `pnpm-lock.yaml`: `dompurify` 3.4.18 → 3.5.1 and nothing else. Its one optional dependency, `@types/trusted-types` 2.0.7, is unchanged.

## The advisory, and whether the web was exposed

GHSA-hrxw-jjj6-2g2j (high): with the option `SAFE_FOR_TEMPLATES`, which removes template expressions such as `{{…}}` for a page that a template engine (Vue's in-DOM templates, AngularJS) compiles, a nested `form` made DOMPurify return a text without `{{` that became one when a browser parsed it again; the engine then ran the expression.

The web was not exposed. Its sanitiser (`apps/web/src/markdown.ts`) does not set `SAFE_FOR_TEMPLATES`, `form` is not on its closed list of tags (ADR-0022), and no template engine compiles the rendered documentation: React puts it into the page as HTML. The update is made because the audit of production dependencies is to report no advisory at all, so that a red daily run means something new.

## What changed in the library between the versions

The changelogs of 3.5.0 and 3.5.1, read against what the sanitiser relies on: an instance of its own (`DOMPurify(window)`), three hooks (`uponSanitizeElement`, `uponSanitizeAttribute`, `afterSanitizeAttributes`), the closed lists `ALLOWED_TAGS` and `ALLOWED_ATTR`, `ALLOW_DATA_ATTR` and `ALLOW_ARIA_ATTR` off, its own `ALLOWED_URI_REGEXP` and `ADD_URI_SAFE_ATTR`, `RETURN_DOM`, and DOMPurify's own list of tags that go with their content.

- Not used by the sanitiser, so without effect on it: the fixes of `SAFE_FOR_TEMPLATES`, of `IN_PLACE`, of `CUSTOM_ELEMENT_HANDLING`, and of `WHOLE_DOCUMENT`; the removal of a `textarea` or `title` with an element child and of a void element with children, which only a tree built by hand holds (the sanitiser gives a string); a `body` or `html` element given as input.
- Touching the hooks, with no change for them: an `uponSanitizeAttribute` hook that removes several attributes of one element no longer crashes the loop over the attributes (the hook here sets `keepAttr` and removes nothing itself), and a `sanitize()` called from inside a hook no longer changes the settings of the outer call (no hook here calls it).
- The type of `sanitize()` with `RETURN_DOM` is now `Element | null`, where it was `Node` (3.5.0 corrected the types of `RETURN_DOM`, 3.5.1 added `null`). The rendering already handles `null` and casts the result to `HTMLElement | null`; the typecheck and lint accept it unchanged.
- The list of tags that go with their content, which ADR-0022 names as DOMPurify's own, is unchanged between the versions.

## Archi sources

Nothing ported.

## Validation

- `pnpm audit --prod`: "No known vulnerabilities found" (one high advisory before).
- The sanitiser's tests on 3.5.1: `apps/web/test/markdown.test.ts` (the closed lists, written out apart from the code, with every element name of HTML, SVG, and MathML and every attribute name of HTML fed through the rendering; the hooks; the content of a dropped tag; images and links; the addresses), `documentationPreview.test.tsx`, and `outlineHostile.test.tsx`: 97 of 97.
- A comparison of the two versions, not kept: the rendering, instrumented for the run to write each text and its result, ran the tests of `markdown.test.ts` and `documentationPreview.test.tsx` once on 3.4.18 and once on 3.5.1. The 3,987 distinct texts gave the same HTML on both versions.
- `pnpm check`: generation, types, lint, format, documentation, dependency rules, unit and performance tests passed (5,064 unit tests and 20 performance tests).
- The smoke stack with HealthyData `main` at `f6071c6`: 163 of 163 smoke steps passed. The GUI tests of the documentation fields, `properties.spec.ts` and `touch-shell-model.spec.ts`: 13 of 13 passed. No GUI test opens the preview of documentation; the component tests above render it in both shells.
- Not run: the whole GUI suite (CI runs it); the rendering in a real browser on the new version.

## Known limitations and follow-up

- `pnpm audit` without `--prod` still reports seven advisories of development dependencies, none of which ships to a user: `js-yaml` below 4.3.2 under `@hey-api/openapi-ts` (three, high), `cross-spawn` below 7.1.1 under `eslint` and `@hey-api/openapi-ts` (one critical, two high), and `minimatch` 11.0.6 to 11.0.9 under `eslint` (low). They do not fail the daily audit, which fails on production dependencies only and reports these as warnings, and are outside this issue; the update bot is #92.
