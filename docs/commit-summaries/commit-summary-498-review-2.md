# Commit summary: the own review of the review fixes of the drawn connection's place in the order (#498)

## Scope

The own review of the fix commit `055a0fb` of pull request #508. That commit adds tests that show that a place given up or dropped lets the later edits through. It also links #511, and ends a place's guard in a `finally`. The coordinator read the diff of `apps/web/src/views/viewEdits.ts` and `apps/web/src/touch/touchConnect.ts`. This summary records the review; it changes no code.

## Review and outcome

No finding.

- **A place's turn:** it now runs in `try`/`finally`. A guard that was not handed over ends as dropped, and the promise always resolves. If the turn throws, the error goes on into the view's order chain, which catches it (`.catch(() => undefined)`), so the order goes on. Such an error shows no notice. No input that a test can give makes `show` or `send` throw, as the fix's summary says, so this is recorded here and is not a finding.
- **The touch shell's `⊕`:** if the targets or the place throw after the read, the place is given up and the error is reported under "Create connection", as a failed read is. A test covers it.
- **The new tests** fail under the two mutations of `give(undefined)` that the review named.

## Validation

- The fix agent's full check and smoke run at `055a0fb` passed: HealthyData `7befee5`, 169 of 169 integration steps, `connections.spec.ts` and `touch-shell-connect.spec.ts`.
- HealthyData: no stack ran in this review.

## Known limitations

#511, as the first summary says.
