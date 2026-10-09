# Commit summary: iteration 4, why the xsd:string check of rdf-validation is a bug

## Scope

An analysis on the user's question whether the behaviour behind the fix `commit-summary-iteration04-string-shapes.md` is intentional. The library refuses every character above U+FFFF as `xsd:string`. Documentation only; no code changes.

## Findings

- **The library.** `rdf-validation` comes from `rdf-ext/rdf-validation` on GitHub, by Thomas Bergwinkl; the earlier summary wrongly named zazuko. shacl-engine 1.1.2 depends on it (`^0.1.0`). Version 0.1.1 (2024-06-22) is the latest. The pattern `stringPattern = /^([^\ud8ff-\udfff\ufffe-\uffff]*)$/` in `lib/term/xsd.js` has not changed since the initial commit (`785c0d9`, 2024-02-04), and is the same on `master`. The repository has no issue about it.
- **The specification.**
  - XML Schema 1.1 Part 2, §3.3.1, defines the value space of `xsd:string` as the sequences of characters that match the `Char` production of XML.
  - That production is `#x9 | #xA | #xD | [#x20-#xD7FF] | [#xE000-#xFFFD] | [#x10000-#x10FFFF]`, so every character above U+FFFF is allowed.
  - RDF 1.1 defines a lexical form as a Unicode string.
  - Under the specification, an emoji or 𝄞 is a well-formed `xsd:string`.
- **What the pattern tries to do.** Its excluded ranges mirror the gaps of the `Char` production: the surrogate block (U+D800–U+DFFF) and U+FFFE–U+FFFF. Its own tests check exactly those: two lone surrogates (`\ud8ff`, `\udfff`), and U+FFFE and U+FFFF, refused. No test has a character above U+FFFF.
- **Why it fails.**
  - Without the `u` flag, a JavaScript regular expression works on UTF-16 code units. Every character above U+FFFF is a surrogate pair, and its low surrogate (U+DC00–U+DFFF) falls in the excluded range.
  - The lower bound is U+D8FF, not U+D800. The pattern therefore accepts lone high surrogates U+D800–U+D8FE, which are not characters at all. It also accepts U+0000, which no version of XML allows.
- **A comparison** of the published pattern with the same pattern with the `u` flag and U+D800 as lower bound:

  | Text | 0.1.1 | With `u` and U+D800 | Specification |
  | --- | --- | --- | --- |
  | U+1F600 (emoji), U+1D11E (𝄞), U+20000 (CJK extension B) | refused | accepted | valid |
  | U+2615 (☕, below U+FFFF) | accepted | accepted | valid |
  | lone surrogates U+D800 and U+D8FE | accepted | refused | invalid |
  | lone surrogates U+D8FF and U+DC00, U+FFFE | refused | refused | invalid |

## Conclusion

The intent is visibly to refuse what is not a character: lone surrogates and U+FFFE–U+FFFF. Refusing valid characters above U+FFFF is a side effect of the missing `u` flag. Together with the typo U+D8FF, it makes the pattern disagree with the specification in both directions.

Nothing in the code, tests, issues, or documentation suggests a deliberate restriction; the author's intent cannot be known for certain without asking. A fix upstream is one line: the `u` flag and U+D800 as lower bound.

## Main changes

- This summary.
- `commit-summary-iteration04-string-shapes.md` and `docs/todo.md`: the project is `rdf-ext/rdf-validation`, not zazuko; the backlog item refers to this analysis.

## Validation

- The comparison was run in Node 24 with the published pattern and the corrected one (a scratch script, not committed).
- Upstream versions came from `npm view`; issues and history came from the GitHub API, read only. Nothing was posted.
- `pnpm format:check` and `git diff --check`: passed. Documentation only, so no tests were run.
- **Smoke tests:** not affected. **Preview:** no update needed.

## Limitations and follow-up

- Reporting the bug upstream, as an issue or a one-line pull request, is a public post and waits for the user's approval.
