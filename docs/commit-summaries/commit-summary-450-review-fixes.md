# Commit summary: the review fixes of the linear lists of connections (#450)

## Scope

The agent's own review of the pull request for #450 left one finding after the refutation (no candidate was refuted): a test finding of P2. The duplicate check of the reading of triples was correct, but no test pinned its equivalence of RDF terms or that its set of keys starts with the values read before it. This workset adds those tests; no production code changes.

## Findings

- **tests-1 (P2), no test pins the reading's duplicate check** (`packages/model-rdf/src/from-triples.ts`). Fixed with tests in `packages/model-rdf/test/mapping.test.ts`:
  - "the work of the lists (#450)": the profile test also gives the first profile again, so the profiles are read from `[profile0, profile1, profile2, profile1, profile0, profile1, profile0]` and still come out as the three in order.
  - "errors on reading", a new test: the role's name given twice, the first value of a single-valued predicate, reads as one name; the same name as a literal of another datatype, and as an IRI, are each a second value and fail as `TooManyValues`.

## Tests

The mutations of the finding, each of which passed all tests before, now fail:

- (1) The set of keys not started from the values read before (`keys = new Set()`): the new test fails with `TooManyValues` on the name given twice, and the profile test reads `profile0` twice.
- (2) A literal keyed by its value without its datatype: the new test fails on the second datatype.
- (3) The key of every term its value alone: the new test fails. A narrower mutation that only makes an IRI's key equal to that of a string literal of the same value fails on the IRI line of the new test.

## Validation

- `packages/model-rdf`: 175 unit tests passed.
- `pnpm check` passed: 5,737 unit tests passed and 2 skipped, and the scripts' 32 tests passed.
- No smoke run in this round: the change is tests only; the smoke suite runs in the pull request's CI. The first commit's smoke run used HealthyData at `main` (7befee5).

## Known limitations

None.
