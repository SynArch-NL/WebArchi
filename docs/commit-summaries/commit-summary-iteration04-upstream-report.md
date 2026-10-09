# Commit summary: iteration 4, the upstream report of the xsd:string bug

## Scope

With the user's approval, the `xsd:string` bug of rdf-validation 0.1.1 (`commit-summary-iteration04-rdf-validation-analysis.md`) is reported upstream as an issue, with a pull request that fixes it. Only `docs/todo.md` changes in this repository.

## Main changes

- **Issue** [rdf-ext/rdf-validation#17](https://github.com/rdf-ext/rdf-validation/issues/17), with:
  - the reproduction, the cause, and the comparison with the XML `Char` production;
  - the impact on shacl-engine;
  - the proposed fix.
- **Pull request** [rdf-ext/rdf-validation#18](https://github.com/rdf-ext/rdf-validation/pull/18) from the fork `SynArch-NL/rdf-validation`, branch `fix-string-surrogates`. It changes one line:

  ```
  /^([^\ud800-\udfff\ufffe-\uffff]*)$/u
  ```

  It also adds test cases for `string`, `anyURI`, `normalizedString`, and `token`: characters above U+FFFF, and the lone surrogates U+D800, U+D8FE, and U+DC00.
- `docs/todo.md`: the backlog item now follows the issue and the pull request.

## Validation

- **In a clone of `rdf-ext/rdf-validation`** at `613f3a1`:
  - `npm test` passes with the fix: stricter-standard and 6,860 mocha tests.
  - Without the fix, 16 of the new cases fail.
  - The reproduction of the issue gives `true, false, true` on 0.1.1 and `true, true, false` with the fix.
- The posted issue and pull request were read back; the regular expression escapes are literal.
- The upstream CI of the pull request waits for a maintainer to approve workflows from a first-time contributor.
- `pnpm format:check` and `git diff --check`: passed. **Smoke tests:** not affected. **Preview:** no update needed.

## Limitations and follow-up

- When a fixed release reaches shacl-engine and HealthyData, the shapes can return to `sh:datatype xsd:string` (ADR-0007).

## Corrections

- `commit-summary-iteration04-rdf-validation-analysis.md` and `commit-summary-iteration04-string-shapes.md` quoted the pattern of rdf-validation with the characters U+FFFE and U+FFFF themselves instead of their escapes. They now show the escapes, as in the source.
