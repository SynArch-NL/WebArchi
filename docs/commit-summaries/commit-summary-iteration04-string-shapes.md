# Commit summary: iteration 4, text outside the Basic Multilingual Plane in the shapes

## Scope

A defect that workset 4 found when it validated mapped models against the shapes. Text with a character outside the Basic Multilingual Plane, such as an emoji or a musical symbol, broke every shape that checked `xsd:string`. HealthyData uses the same validator, so it would refuse the whole import of such a model.

The defect has been there since the concept shapes of iteration 2 (ADR-0006). It never showed because no model was stored yet.

## Cause

- shacl-engine 1.1.2 is the validator of HealthyData `main` and of the tests.
- It checks `sh:datatype xsd:string` with `XsdValidation` of rdf-validation 0.1.1.
- That check uses the pattern `/^([^\ud8ff-\udfff\ufffe-\uffff]*)$/`. Without the Unicode flag, the pattern works on UTF-16 code units and refuses every low surrogate, so it refuses every character above U+FFFF.
- Confirmed on HealthyData `main` `e4bbfa1` (smoke stack): a folder named "Coffee ☕ and clef 𝄞" was refused by `shape:Nameable-label` with `DatatypeMismatch`. The ☕ (U+2615) passes; the 𝄞 (U+1D11E) does not.

## Main changes

- **Generator:**
  - `literalConstraint` in `scripts/lib/metamodel-turtle.mjs` gives text `sh:nodeKind sh:Literal` instead of `sh:datatype xsd:string`; other datatypes keep `sh:datatype`.
  - It is used for the concept attributes (`am:strength`) and the tool attributes (`modelling-turtle.mjs`).
  - The hand-written concept shapes (`shape:Concept-archiId`, `-label`, `-description`) use `sh:nodeKind sh:Literal` too.
- **Assets** (regenerated): in `archimate-shapes.ttl` and `modelling-shapes.ttl`, 21 triples change. The asset count stays 17,059.
- **Where the cause occurs:** every shape with `sh:datatype xsd:string`. These were the concept shapes of ADR-0006 and all text shapes of the tool structure, and all of them are changed. HealthyData stores and returns such text without problems; only its validation was affected.
- **What the shapes no longer check:** whether text has the datatype `xsd:string` rather than another literal datatype. `packages/model-rdf` writes all text as `xsd:string` and refuses another datatype when it reads (workset 4). Integers, booleans, and image bytes keep `sh:datatype`.
- **Tests:**
  - `shapes.test.ts` and `modelling-shapes.test.ts` accept names, documentation, Archi IDs, property keys and values, strengths, and colours with 😀 and 𝄞.
  - A documentation that is an IRI is refused with `NodeKind`; before, a number gave `Datatype`.
- **Documentation:** ADR-0007 records the decision and its cause; ADR-0006 notes the amendment.

## Validation

- `pnpm check` over the working tree: exit 0, with 524 tests and the performance tests. The working tree also holds the uncommitted package of workset 4.
- `semantic-install` tests: 58 passed. They include the validation of mapped models (Archisurance, the kitchen sink, the edge cases with 𝄞, and generated models with 😀), which comes with workset 4.
- **Smoke stack** at HealthyData `main` `e4bbfa1`, rebuilt clean with `pnpm stack:test:down` and `pnpm stack:test:up`: the assets were installed (17,059 triples), and `pnpm smoke:integration` passed all 11 steps.
- After the fix, the same probe batch with 𝄞 was accepted by HealthyData. Its triples were removed again with the clean rebuild of the smoke stack.
- **Preview:** updated with `pnpm stack:preview:update` together with workset 4.

## Limitations and follow-up

- The cause is a bug in rdf-validation 0.1.1 (`rdf-ext/rdf-validation` on GitHub; `commit-summary-iteration04-rdf-validation-analysis.md` explains why it is a bug). Reporting it upstream needs the user's approval, because it is a public post. Once a fixed version reaches shacl-engine and HealthyData, `sh:datatype xsd:string` can return.
- HealthyData's other consumers meet the same limit when they use `sh:datatype xsd:string`.
