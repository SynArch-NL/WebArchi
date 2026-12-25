# Commit summary: checks and layout of a text do work in proportion to it

Refs #569.

## Scope

Four checks of a text read it once now: what an XML file is by its root element, the format and the size of an SVG image, and the white space at the ends of a text in the Open Exchange export and of a display name. The layout of a label finds the words of a line by doubling and halving their number. What they answer stays the same, but for the cases below.

## Main changes

- `packages/core/src/xml-prolog.ts` (new): `xmlRootStart` answers where the root element of an XML text begins, behind the white space, the processing instructions, the comments, and, where the caller allows one, the document type declaration.
- `packages/core/src/images.ts`: the format and the size of an SVG image take the start of the root from it, and a length is read by a pattern with one way to match.
- `packages/exchange/src/exchange/globals.ts`: `isExchangeXml` takes the start of the root from it too, and reads the attributes of the start tag one after the other for the declaration of the root's own prefix.
- `packages/exchange/src/xml/write.ts` and `apps/app-api/src/access/display-name.ts`: the white space at the ends goes by a walk from both ends.
- `packages/notation/src/text.ts`: `wrapText` finds how many words a line takes by doubling and halving their number, as it finds the piece of a long word (#474).

What reads differently, each as XML has it:

- An SVG image may have any processing instruction before its root, not only one that begins with `<?xml`, and a processing instruction may hold a `>`.
- For an exchange file the root itself counts: not a `model` inside another root behind a comment, nor a namespace that stands in a comment, in the value of an attribute, or under a prefix that only resembles the root's.

## Archi

Nothing ported. Archi reads both kinds of file with its libraries, and its labels wrap as before (`packages/notation/test/fixtures/drawn/` is unchanged).

## Validation

- `xmlRootStart` agrees with the pattern that it replaces on 5,000 random texts, and `wrapText` with adding one word after the other on 3,000 random samples of a text and a width, more than 2,000 of them with another text. The sample of the test of #474 beside it takes its numbers from the same generator now, as its own gave few different texts.
- New tests in tables for each check, and tests with long texts: by a count of the measurements for `wrapText`, and by a time limit far above what they take for the others.
- `pnpm check` passed on the change with `main` at `5467945c`, with 5,916 unit tests (2 skipped) and 32 performance tests. After it only tests, comments, and this summary changed, and `main` moved to `57994084`; the tests of the changed files, the type check, and the lint of the four packages passed again on that. The CI run of the pull request runs the whole check.
- Not run locally: the smoke suite and the GUI tests; the CI run of the pull request runs them.

## Known limitations and follow-up

None of this change. #569 goes on.
