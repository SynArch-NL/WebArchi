# Commit summary: the second own review of the label's Markdown tables (#475)

## Scope

The own review of the fix commit `88fa9c6` of pull request #483, which changed behaviour. One reviewer covered every angle and then tried to refute each candidate. This summary records the review; it changes no code.

## Review and outcome

No finding. One candidate was refuted: the `alt` list of the ported rule is not covered by the hash of markdown-it's table rule, but a comparison with markdown-it found no input where changing it alters the output.

- **The bound is per text.** In markdown-it 15.0.3, `ParserBlock.parse` makes the only block state, once per parse. Quotes and list items tokenize on that same state.
- **The SHA-256 pin is sound.** It matches the table rule in both of the source maps that markdown-it ships. A build without a source map, or with the rule moved, fails the test. It never passes falsely.
- **The mutations fail.** Each one named in the fix commit's summary fails at least one test, and so do two more: a bound per table, and one global bound that is never reset.
- **`MARKDOWN_EMPTY_END_CELLS` is the only definition left.** It comes through the entry of `@webarchi/core`, which both apps already depend on, and no other definition of the bound remains.

## Validation

- The reviewer's mutation runs, as above.
- HealthyData: no stack ran in this review. The first commit's smoke run used `7befee5`.

## Known limitations

None new.
