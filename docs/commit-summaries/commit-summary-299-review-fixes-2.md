# Commit summary: the second review of the request log without the query (#299)

## Scope

The agent's second review of pull request #349, of the commit of the first review's fixes (`da00c70`), which changed behaviour: the logged request lost its field `version`. One reviewer read that commit for correctness, security and tests, and documents and rules, and tried to refute its own candidates: ten of eleven were refuted (among them that the new way of collecting a request's lines can hang, that the tests pass when a query or a header is logged, and that something reads `req.version`), and one finding held, low.

## The finding and what changed

1. **(P3) The default of nginx's request body buffer is two memory pages, 8 kB on x86-64, not "16 kB on a 64-bit platform".** nginx's documentation of `client_body_buffer_size` gives 8 kB for x86 and x86-64 and 16 kB for some other 64-bit platforms. The error log so names the file of more imports than the text said. **Changed, the text:** `docs/testing.md`, "Where a query can still reach a log", gives the default as two memory pages with both sizes, and no longer a fixed size for the imports that the log names; it also says that a line of the error log "names" the request line, where it said "ends with" (nginx writes the host and the referrer after it). The same number is corrected in the "Known limitations" of the first summary and in finding 1 of the first review's summary, as a factual error. The text of issue #352 is corrected too; its acceptance criterion, an import above 16 kB, holds either way. The commit message of `da00c70` keeps the number.

No code or test changed. No Archi source is involved.

## Validation

- `pnpm exec prettier --check` and `pnpm docs:check` on the changed documents: passed.
- Not run again: `pnpm check` and the smoke suite, which passed on `da00c70` (3515 unit tests with 2 skipped, 20 performance tests; 158 of 158 smoke steps with HealthyData `main` `f6071c6`); this commit changes documents only.
- Not measured: the size from which nginx buffers a body to a file in the web's image. The number is nginx's documented default; a body between 8 and 16 kB through the web of a stack would show it.

## Known limitations and follow-up

- The places where a query still reaches a log are issue #352.
