# Commit summary: rendered documentation holds a closed list of HTML and loads nothing (#302)

## Scope

Issue #302, a medium finding of the quality review 2026-12 (#333). Documentation was rendered as Markdown with HTML allowed, sanitised with DOMPurify's defaults without `style` and form elements. `class` passed, and the class names of the application's CSS modules are fixed by the build and the same for every client: a block of documentation with the touch shell's own class (`position: fixed; inset: 0`) covered the screen of whoever previewed the field. An image to any host passed too, also as a Markdown image, and so did SVG, MathML, and every `data-*` and `aria-*` attribute.

Reproduced first: thirteen of the sixteen new tests of the sanitiser's output failed on `main`, and the two previews of the component test showed the block as `position: fixed`. In a browser, by hand (a bundle of `markdown.ts` alone in headless Chromium, with the shell's own rule): on `main` the block covered a window of 800 by 600 and the page asked another host for five images; with this change nothing is laid out of the field and nothing is asked.

The branch is `fix/302-documentation-sanitiser` from `main` at `79ff5f4`.

## Changes

- **`apps/web/src/markdown.ts`:** the sanitiser takes a closed list in place of a list of what is forbidden ([ADR-0022](../adr/0022-rendered-documentation.md)).
  - Tags: what Markdown writes (paragraphs, breaks, rules, headings, quotes, code, lists, tables, links, emphasis, strikethrough, and the plugin's inserted text) and the HTML that formats text without an attribute (`b`, `i`, `u`, `del`, `sub`, `sup`, `small`, `mark`, `kbd`, `samp`, `var`, `cite`, `q`, `abbr`, `dfn`, `span`, `div`, `dl`, `dt`, `dd`, `caption`, `tfoot`). A tag outside the list goes and its text stays; SVG, MathML, styles, and scripts go with what they hold.
  - Attributes: `href`, `title`, and the `start` of an ordered list. No `class`, `style`, `id`, or `name` (so the prefix for names is gone with them), and no `data-*` or `aria-*`, which DOMPurify allows unless told otherwise.
  - A link names `http://`, `https://`, or `mailto:` in full; any other address is left out and the text stays. As before it opens in a new tab without the opener and the referrer, now also when the text gives a `target` of its own.
  - An image is never loaded. It becomes a link to its address with its description as the text (its address when it has none, its title kept); inside a link, or with an address that is no web address, it is its description alone. A hook puts what stands in for the image behind it, where DOMPurify sanitises it next, as it does with the content of a tag that it removes.
  - The hooks are on an instance of DOMPurify of its own, not on the shared one.
- **`docs/adr/0022-rendered-documentation.md`**, with its row in the index: the decision, its options, and why HTML stays within the list and images do not load.
- **`docs/technology-choices.md`** and **`docs/testing.md`:** the row of Markdown names the decision; the sentence on the jsdom tests names the new ones.

**Deviation from Archi:** Archi does not escape or sanitise HTML in documentation and shows it, images included, in an embedded browser that holds nothing else (`MarkdownControl`, `MarkdownConverter`). Here the rendered text is part of the page of the signed-in user, so HTML outside the list shows as its text and an image as a link. Archi sources: none ported; `MarkdownConverter.java` and `MarkdownControl.java` of `com.archimatetool.markdown` and `com.archimatetool.editor` were read for the behaviour.

Comparable places, searched for in `apps/web` and `packages/*` (`dangerouslySetInnerHTML`, `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `srcdoc`, `DOMParser`, `createContextualFragment`, `document.write`):

- **Documentation, both shells:** `workbench/properties/sections.tsx` (`Documentation`) and `touch/ObjectFields.tsx` (`TextArea`, which `ObjectDetails.tsx` and `ViewDetails.tsx` use) both render through `markdownQuery` of `model/markdownPreview.ts`, the only caller of `renderMarkdown`. None bypasses it. The storage of the choice in `markdownPreview.ts` is not touched (issue #301).
- **The Outline** (`workbench/views/OutlinePanel.tsx`): the notation's drawing as markup. Safe as written: `svgMarkup` escapes every text and attribute value, and `cssFontFamily` drops the double quotes of a font's name. It had no test with hostile input; it has one now.
- **Hints and explanations** (`workbench/hints/HintsPanel.tsx`, `touch/AboutType.tsx`, `touch/ValidatorSheet.tsx`): generated from Archi's pages by `scripts/generate-hints.mjs`, and the Validator's explanations with their values escaped (`packages/editing/src/validator.ts`, tested there). No text of a model reaches them unescaped. Not changed.
- **Images of views** (`views/exportView.ts`, `templates/thumbnails.ts`): the same markup as a file, loaded as an image, where nothing in it runs. Not changed.
- The app-api renders Markdown to text only (`models/markdown-text.ts`). No package under `packages/` inserts markup.

## Tests

- `apps/web/test/markdown.test.ts` (24 tests, 3 before): the list is written out in the test, and every case asks that nothing outside it is left. What Markdown writes and the formatting HTML are kept; scripts and handlers; `class` on blocks, links, and code; styling and behaving attributes (`style`, `hidden`, `data-*`, `aria-*`, `role`, `tabindex`, `contenteditable`, `popover`, `background`, `width`, and others); `id` and `name`; styles, forms, `dialog`, `details`, `link`, `marquee`; SVG and MathML with their content; images in Markdown and HTML, `srcset`, `picture` and `source`, `video` and `audio` with `poster`, `input type="image"`, `background`, `link`, `meta`, `base`, frames, and `ping`; a link's target, `rel`, and addresses; nine texts built to come out of a sanitiser changed; and DOMPurify's shared instance left alone.
- `apps/web/test/documentationPreview.test.tsx` (4 tests, new, jsdom): the previews of the classic and the touch shell with a text that uses the touch shell's own class and a menu's, under the names that the test run's CSS modules give them and with their own rules in the document. A first test shows that the rules do make an element `position: fixed`; the previews then hold no element with another position than the text's flow, no class, no ID, no image or SVG, and the links.
- `apps/web/test/outlineHostile.test.tsx` (2 tests, new, jsdom): the Outline of a scene whose names and note hold markup, and of one whose font name, colours, and IDs hold quotes and attributes. Only the notation's SVG elements, no attribute that a text made, the names as text, the font as one family, and the same elements and attributes as the scene with plain texts.

Mutations that make them fail, each tried: `class`, `id` and `name`, or `style` added to the attributes; `img` with `src`, SVG, MathML, or `dialog` and `details` added to the tags; `data-*` or `aria-*` left to DOMPurify's default; DOMPurify's own pattern of addresses; the target not set; an image in a link made a link; the hooks on the shared instance. For the Outline: `<` not escaped, the quote not escaped, and the quotes of a font's name kept.

## Validation

- `pnpm check` passed: the generator check, typecheck, lint, formatting, the documents' check, the architecture rules, 3535 unit tests with 2 skipped, and the 20 performance tests, those of the Markdown advisories among them.
- On a fresh smoke stack with HealthyData at `main` `f6071c6` (`pnpm healthydata:check` confirmed it): `pnpm smoke:integration` passed, 158 of 158 steps.
- By hand, not kept: the bundle of `markdown.ts` in headless Chromium, before and after, as under "Scope".
- No GUI flow previews documentation, so none covers the change in the stack: the unit and component tests are its proof. The two flows that show the documentation fields of the shells as text, `properties.spec.ts` and `touch-shell-model.spec.ts`, passed on that stack (13 tests), which shows that the built web still serves them.
- Not run: the other GUI flows, which CI runs on the pull request.

## Known limitations and follow-up

- The sanitiser is still the only defence of the page: a Content Security Policy is issue #303.
- A relative link in documentation is no link any more, and an image of the model cannot be shown in documentation; ADR-0022 says why and what stays possible.
- A table's column alignment is not shown, as before: Markdown writes it as a style.
- DOMPurify leaves an `is` attribute that it refuses as an empty one, because the browser writes the name back into the HTML otherwise; an empty one names no element.
- The preview of both shells is not in a GUI flow.
