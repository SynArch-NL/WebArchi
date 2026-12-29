# Commit summary: the review fixes of the recorded decisions (#312)

Refs #312, pull request #665.

## Scope

The review compared every statement of the pull request with the code and the earlier records. It left six findings, one P2 and five P3. All are fixed.

## Main changes

- **The missing licence texts had no issue beside them** (P2). They are #666, which ADR-0023 and the first summary now name.
- **"Nothing reports a newer version" was too wide.** The technology choices now say that an advisory against an npm package does come to notice, and through what.
- **The row on `restore` read as complete.** It now says that a client can also reconnect a relationship without the relationship rules, which narrows ADR-0003, and that its examples are not all.
- **The row on the capacity budget left a case out:** a stored model that is saved as a template.
- **The comment at `straightens` said that the source of GEF's rules was not recorded.** Only that of the value 7 was not.
- **The first summary called `d3-selection` and `jsdom` not recorded.** Both were in part, and it says where. This corrects that summary.

`main` is merged in.

## Archi

Nothing ported.

## Validation

- `pnpm docs:check`, `pnpm generate:check`, prettier, the lint, and the type check pass. In the code only a comment changed.
- The full check was not repeated on this commit; CI runs it, with the smoke suite.
