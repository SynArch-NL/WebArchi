# The text of Markdown documentation

A frozen fixture of `test/markdown-text.test.ts`: what Archi's `MarkdownConverter.toText` makes of documentation in Markdown, which the label expression `${documentation}` shows.

- **`cases.md`:** the cases, separated by lines of `=====`.
- **`expected.txt`:** the text of each case, in the same order and form.
- **`MarkdownTextOracle.java`:** the program that wrote `expected.txt`. It runs commonmark-java 0.30 with the extensions and settings of Archi's `MarkdownConverter` (`archi-master/com.archimatetool.markdown`), with the jars that Archi bundles in `archi-master/com.archimatetool.markdown/lib/`.

To record the texts again, with a JDK of version 17 or later (on Windows; use `:` between the jars elsewhere):

```bash
L=archi-master/com.archimatetool.markdown/lib
CP="$L/commonmark-0.30.0.jar;$L/commonmark-ext-autolink-0.30.0.jar;$L/autolink-0.12.0.jar;$L/commonmark-ext-gfm-strikethrough-0.30.0.jar;$L/commonmark-ext-gfm-tables-0.30.0.jar;$L/commonmark-ext-ins-0.30.0.jar"
javac -cp "$CP" -d /tmp/oracle apps/app-api/test/fixtures/markdown-text/MarkdownTextOracle.java
java -cp "$CP;/tmp/oracle" MarkdownTextOracle apps/app-api/test/fixtures/markdown-text/cases.md apps/app-api/test/fixtures/markdown-text/expected.txt
```

Record them again only deliberately, and review the diff.

The first case is the one of Archi's own test `DocumentationRendererTests.render_Documentation_With_Markdown`. Its expected text there has no indentation, but commonmark-java 0.30 indents the lines that continue a list item: Archi's test does not match the library it ships with. The fixture holds what the library gives.
