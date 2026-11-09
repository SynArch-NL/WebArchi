# Commit summary: the live work of the to-do file as issues

Refs #65.

## Scope

The last step of the move to "Work and decisions": the live work of the removed to-do file exists as issues and milestones, and living documents link to them. The comment in `tests/integration/measure-mutations.mjs` points to issue #94 (finding F1 of the review), which makes the pull request more than documentation, so CI runs its checks and smoke suite on it (finding F2).

## Changes

Milestones: "Performance plan", and "Iteration 18", "19", "20b", "21", and "22". Each issue states why, scope, acceptance criteria, and links; a bug also its reproduction; a decision also its options and advice.

- **Performance plan:** #67 to #77 for the work; #78, #79, and #80 are decisions that wait for measurements.
- **Open decisions and input, with `waiting-for-user`:** #81 (product name), #82 (licence), #83 (second shell), #84 (two edits over the mutation budget), #85 (reference exports from Archi 5.5), #86 (Sketch and Canvas), #99 (the provider of single sign-on), with #78 to #80 above.
- **Other work:** #87 to #93, #94 and #95 as bugs, #96 and #97 from the review of #61, and #62 rewritten to the format.
- **Refinement of iterations:** #98, #100, and #101, with #99 above.
- **Another error in a document:** #102, the README and the status lines of the plan and the agreements.

## Not carried over, and why

- HealthyData's authentication: merged. Branch protection: `main` has its rules. Inserts without the mutation token: closed by HealthyData, which removed the token.
- SVG exports of views: no longer needed as references.
- The flakes of the resize and bendpoint flows: fixed by pull request #52.
- The scan of the small integer table: it is G5, in #80.
- The writes that add many triples over the mutation budget: accepted by the user, a row in the ADR index.
- The comparison with Archi's Validator and the image of a legend from Archi 5.10: dropped by the user.
- The installation's own steps: they may not be in issues, and are kept with the installation.
- The sections Current and Next step, and the tables of finished worksets: state that has passed; they remain in Git.

## Validation

`pnpm format:check` and `eslint` on the changed script are clean. A comment and links change here, and `pnpm check` was green on `77b844b`. No stack test was run locally, so no HealthyData commit applies; CI runs the smoke suite. Each issue's text was checked by script for names of persons and details of the environment.
