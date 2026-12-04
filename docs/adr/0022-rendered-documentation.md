# 0022. Rendered documentation: Markdown, with a closed list of HTML, and no images

- Status: Accepted
- Date: 2026-12-04

## Context

Documentation and a model's purpose are text. Both shells can show them rendered as Markdown, as Archi does: CommonMark with autolinks, inserted text, strikethrough, and tables (`MarkdownConverter` of Archi's plug-in `com.archimatetool.markdown`). Archi does not escape HTML in the text, and shows the result in an embedded browser of its own (`MarkdownControl`: an SWT `Browser` that is given the HTML as a document, at `about:blank`). That document holds nothing but the documentation.

In WebArchi the rendered text becomes part of the page that the signed-in user works in: the same document, the same style sheets, and the same origin as the session. The text is not the reader's own: it is another editor's of a shared model, or the author's of an imported file.

Until now the rendering allowed HTML and sanitised it with DOMPurify's defaults, without `style` and without form elements. A review found what that let through (issue #302, a finding of the quality review 2026-12):

- `class`. The class names of the application's CSS modules are fixed by the build and shipped to every client. The touch shell's own class is `position: fixed; inset: 0`: a block of documentation with that class covers the screen of whoever previews the field, with the author's text and a link to another host.
- `<img src>` to any host, also as a Markdown image: the author learns when the documentation is read, and from which address.
- SVG and MathML, every `data-*` and `aria-*` attribute, `id` and `name` with a prefix, and elements such as `details`.

The sanitiser is the only defence, as the web sends no Content Security Policy; that is issue #303 and not decided here.

The models of the repository itself, the demo model and the kitchen sink, hold neither HTML nor Markdown in their documentation.

## Options

What documentation may hold:

1. **Markdown only.** HTML in the text is not read as HTML and shows as it was typed.
2. **HTML as before, with a longer list of what is forbidden:** `class`, images, SVG, and MathML added to it.
3. **A closed list of tags and attributes:** what Markdown writes, and the HTML that formats text. Everything else goes.
4. **A frame of its own per preview,** sandboxed, as Archi's browser is a document of its own.

Images:

- a. loaded from any host, as before;
- b. loaded only from the image route of the model that the documentation is of;
- c. not loaded.

## Decision

**Rendered documentation holds only the tags and attributes of a closed list (option 3), and loads no image (c).** The rendering is `renderMarkdown` in `apps/web/src/markdown.ts`, the one place that both shells render documentation through.

- **Tags:** what Markdown writes (`p`, `br`, `hr`, `h1` to `h6`, `blockquote`, `pre`, `code`, `ul`, `ol`, `li`, `table`, `thead`, `tbody`, `tr`, `th`, `td`, `a`, `em`, `strong`, `s`, and the plugin's `ins`), and HTML that formats text and needs no attribute for it (`b`, `i`, `u`, `del`, `sub`, `sup`, `small`, `mark`, `kbd`, `samp`, `var`, `cite`, `q`, `abbr`, `dfn`, `span`, `div`, `dl`, `dt`, `dd`, `caption`, `tfoot`).
- **Attributes:** `href` and `title` of a link, `title` on other text, and `start` of an ordered list. No `class`, `style`, `id`, or `name`, no `data-*` or `aria-*`, and no attribute that names an address but a link's `href`.
- **A tag that is not on the list goes and its text stays;** SVG, MathML, styles, scripts, and templates go with what they hold.
- **A link** names a web address (`http://`, `https://`) or a mail address (`mailto:`) in full, and opens in a new tab without the opener and the referrer, whatever the text's own `target` and `rel` say. Any other address is left out and the link's text stays: an address without a host of its own would be one of the application.
- **An image is never loaded.** It shows as a link to its address, with its description as the text, or the address when it has none, for the reader to follow. An image inside a link, or one whose address is no web address, is its description alone.

Why the list, and HTML within it. Option 1 would show the tags of a text that Archi shows formatted, such as `<b>` or `<br>` in a model that was written in Archi, and it would not make the sanitiser unnecessary: what Markdown itself writes goes through it too. With the list, HTML can do nothing that Markdown cannot, so allowing it costs no safety. Option 2 is what failed: a list of what is forbidden misses what nobody thought of, and grows with every element and attribute that browsers add. Option 4 is the closest to Archi and separates the styles for good, but a frame still loads from other hosts without a policy of its own, and it needs its own sizing, theme, links, and accessibility; it stays possible, and would take this list with it.

Why no image. The acceptance criterion left b and c. For b, the address of an image of the model is one of the app-api (`/api/models/<id>/image?path=…`), which answers only with the reader's session. An address without a host in documentation resolves against the page, so to the application itself, and an image there is a request to it with the reader's session: allowing those means holding every such address to the image route of this one model, for which the rendering would need the model. Nothing asks for it: Archi cannot show an image of the model in documentation (its browser resolves no relative address and the model's images have none), so no file from Archi relies on it, and the interface gives a user no address of an image to write. An image of the model in documentation can be built later, as a feature with its own syntax.

The choice between the options was the agent's, within the issue; the owner sees it with the pull request.

## Consequences

- **A deviation from Archi:** HTML outside the list shows as its text and not as Archi's browser shows it, and an image shows as a link.
- A link inside documentation to a place in the same documentation, or to a page of the application by a relative address, is no link. Anchors had no target before either, as an `id` got a prefix.
- A table shows no alignment of its columns, as before: Markdown writes it as a style. A code block keeps no class of its language; nothing used it.
- Following a link tells its host that someone followed it, as any link does; nothing is told before that.
- The text itself can still say anything, such as that a session has ended, within its field. No sanitiser changes that.
- The list is tested as a closed list (`apps/web/test/markdown.test.ts`): the tests fail for any tag or attribute outside it, and both shells' previews are tested with the application's own classes and their rules (`documentationPreview.test.tsx`). A tag or attribute is added to the list deliberately, with this decision in mind.
- A new place that renders documentation as HTML goes through `renderMarkdown`. The app-api's rendering of Markdown is to text (`markdown-text.ts`) and is not affected.
- A Content Security Policy stays its own decision (issue #303). This list does not replace it: it is the one defence of this page until then.
