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
- **Attributes, each on its own tag only:** `href` of a link; `start`, `type`, and `reversed` of an ordered list and `value` of its item; `colspan` and `rowspan` of a table's cell; and `title` on any tag. The value is one of its kind: an address that a link may name (below), a whole number, or one of the kinds of numbering (`1`, `a`, `A`, `i`, `I`). No `class`, `style`, `id`, or `name`, no `data-*` or `aria-*`, and no attribute that names an address but a link's `href`.
- **A tag that is not on the list goes and its text stays,** with three cases of their own:
  - **What holds no text of the document goes with what it holds.** That is DOMPurify's own list, which the rendering does not change: SVG and MathML, scripts, styles, and templates; `title`; what a browser shows only in place of something it cannot do (the content of `video`, `audio`, `iframe`, `noscript`, `noembed`, and `noframes`); and what is read as text and not as HTML (`xmp`, `plaintext`).
  - **A block becomes a `div`,** so that the texts of two blocks do not run into one word: `address`, `article`, `aside`, `center`, `details`, `dialog`, `dir`, `fieldset`, `figcaption`, `figure`, `footer`, `header`, `hgroup`, `main`, `menu`, `nav`, `search`, `section`, and `summary`, the blocks that a browser's parser reads as it reads a `div`. Nothing of the block but its content is kept.
  - **An element that asks to be a custom one (`is`) goes with what it holds:** a browser writes the name that an element was made with into its HTML again, also when the attribute is gone.
- **A link** names a web address (`http://`, `https://`) or a mail address (`mailto:`) in full, and opens in a new tab without the opener and the referrer, whatever the text's own `target` and `rel` say. The address is tested as it is written: it starts with the scheme and, for a web address, the two slashes, with nothing before, in, or between them, and the browser reads it as an address by itself. An address without a host of its own would be one of the application, and so would one with a space or a control character in or after its scheme, which a browser reads as a relative address.
- **An `a` with any other address, or with none, is no link:** the `a` goes and its text stays, as plain text. The address is not shown.
- **A link without a text of its own shows its address,** so that nothing can be followed that is not seen.
- **An image is never loaded.** It shows as a link to its address, with its description as the text, or the address when it has none, for the reader to follow. An image inside a link, or one whose address is no web address, is its description alone, and nothing when it has none.

Why the list, and HTML within it. Option 1 would show the tags of a text that Archi shows formatted, such as `<b>` or `<br>` in a model that was written in Archi, and it would not make the sanitiser unnecessary: what Markdown itself writes goes through it too. With the list, HTML can do nothing that Markdown cannot, but number a list in its own way and merge the cells of a table, so allowing it costs no safety. Option 2 is what failed: a list of what is forbidden misses what nobody thought of, and grows with every element and attribute that browsers add. Option 4 is the closest to Archi and separates the styles for good, but a frame still loads from other hosts without a policy of its own, and it needs its own sizing, theme, links, and accessibility; it stays possible, and would take this list with it.

Why no image. The acceptance criterion left b and c. For b, the address of an image of the model is one of the app-api (`/api/models/<id>/image?path=…`), which answers only with the reader's session. An address without a host in documentation resolves against the page, so to the application itself, and an image there is a request to it with the reader's session: allowing those means holding every such address to the image route of this one model, for which the rendering would need the model. Nothing asks for it: Archi cannot show an image of the model in documentation (its browser resolves no relative address and the model's images have none), so no file from Archi relies on it, and the interface gives a user no address of an image to write. An image of the model in documentation can be built later, as a feature with its own syntax.

The choice between the options was the agent's, within the issue; the owner sees it with the pull request.

### What a closed list costs, and what was chosen for it

A closed list takes away more than what was aimed at. The review of the pull request (#350) found where, and for each case the choice was to change the rendering or to name the loss. The list stays closed in all of them.

1. **The numbering of a list and the merged cells of a table.**
   **Chosen:** `type`, `reversed`, and `value` beside `start`, and `colspan` and `rowspan`, each on its own tag and with a value of its kind. They say which number an item has and under which heading a cell stands: what the text says, not how it looks. Without them a text that refers to "step c" points at nothing, and a table with merged cells shows its cells under the wrong columns.
   **Not chosen:** leaving them out and naming the loss here. `align`, `valign`, `width`, and `nowrap`, which say how a table looks, and `headers` and `scope`, of which the first refers to an `id`.
2. **An `a` whose address is left out.**
   **Chosen:** no `a` at all: the text stays as plain text.
   **Not chosen:** an `a` without `href`, which the application's style sheet colours as a link and which does nothing. The address shown beside the text: a relative address means nothing to the reader, and it would change the text of the document.
3. **A link without a text,** as one around an image that has no description.
   **Chosen:** it shows its own address.
   **Not chosen:** the image's address as its text, which would name one address and lead to another. Leaving the link empty: nothing to see, and still a stop for the keyboard. Taking the link away, which loses its address without a trace.
4. **An image in an `a` that is no link.**
   **Chosen:** it shows as a link to its own address, as any image outside a link: the `a` is gone before the image is looked at.
   **Not chosen:** its description alone, as inside a link, by which neither address is left.
5. **A block that is not on the list.**
   **Chosen:** it becomes a `div`, for the blocks named above.
   **Not chosen:** the blocks added to the list: `main`, `nav`, `header`, `footer`, `aside`, and `section` are regions of a page to assistive technology, so documentation would name regions of the application's page, and `details` and `dialog` open and close. Naming the joined text as a consequence: two words run into one change what the text says. A `form` as a `div`: its fields can stand in for its own properties (a field named `ownerDocument`), so the rendering does not touch a form, and its text is not kept apart.
6. **The tags that go with what they hold.**
   **Chosen:** DOMPurify's own list, unchanged and named above.
   **Not chosen:** a list of the rendering's own that keeps the text inside `video`, `audio`, or `title`: that list is part of DOMPurify's defence against markup that reads differently a second time, and the text inside `video` is not what a browser shows of the document.
7. **How a link's address is tested.**
   **Chosen:** as it is written, so an address with a tab or a line end in its scheme is no link either, although a browser would read past those.
   **Not chosen:** reading the address as a browser does before testing it: two readings of one value are what let an address of the application through.
8. **An element with `is`.**
   **Chosen:** it goes with what it holds, which is what DOMPurify does when it hands over the elements instead of their HTML; the rendering asks for the elements to give a link without text its address.
   **Not chosen:** an emptied `is` left on the element, which is an attribute outside the list. Reading the sanitised HTML a second time to change it.

## Consequences

- **A deviation from Archi:** HTML outside the list shows as its text and not as Archi's browser shows it, and an image shows as a link.
- A link inside documentation to a place in the same documentation, or to a page of the application by a relative address, is no link. Anchors had no target before either, as an `id` got a prefix. A link with another scheme than the three, such as `ftp:`, `tel:`, `sms:`, or `file:`, is no link either. In each case the text stays and the address is not shown.
- A table shows no alignment of its columns, as before: Markdown writes it as a style. A code block keeps no class of its language; nothing used it.
- The text of a `video`, an `audio`, or a `title` is not shown, and neither is that of an element with `is`.
- The texts of a `form`, and of the tags that break a line without being a block to the parser, such as `legend` and `option`, still run together.
- Following a link tells its host that someone followed it, as any link does; nothing is told before that.
- The text itself can still say anything, such as that a session has ended, within its field. No sanitiser changes that.
- The list is tested as a closed list (`apps/web/test/markdown.test.ts`). The test has the list written out, apart from the code's, and feeds every element name of HTML, SVG, and MathML through the rendering, in each place where a browser's parser makes an element, and every attribute name of HTML on every tag of the list: it fails for a tag or attribute that the rendering keeps and the test's list does not have, and for one that the test's list has and the rendering does not keep. A name that is not in the test, as one that HTML gets later, is not tested. Both shells' previews are tested with the application's own classes and their rules (`documentationPreview.test.tsx`). A tag or attribute is added to the list deliberately, with this decision in mind.
- A documentation text has no bound on its length, and taking away a tag that is not listed costs time that grows faster than the text in a browser (issue #354).
- A single line break in the text shows as a space, where Archi shows a new line (issue #355).
- A new place that renders documentation as HTML goes through `renderMarkdown`. The app-api's rendering of Markdown is to text (`markdown-text.ts`) and is not affected.
- A Content Security Policy stays its own decision (issue #303). This list does not replace it: it is the one defence of this page until then.
