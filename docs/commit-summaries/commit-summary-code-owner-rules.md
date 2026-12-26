# Commit summary: the code owner approves the files with the rules

## Scope

The code owner approved every pull request (`commit-summary-codeowners.md`). From this change on the owner approves only changes to the files that hold the rules of the repository, and the required check `Reviewer`, an independent review, gives the agreement on every other change of a coding agent (issue #592, the owner's decision).

## Changes

- `.github/CODEOWNERS`: the owner for `.github/`, `.claude/`, `.mcp.json`, `AGENTS.md`, and `CLAUDE.md`, instead of for every file.
- `AGENTS.md`, "Reviews on the pull request": who agrees to what.
- `docs/adr/README.md`: the decision, in the second table.

No code or tests change, and nothing was ported from Archi.

## Validation

- GitHub reports no errors in the changed `CODEOWNERS` on this branch.
- `pnpm docs:check` gives the same output as on `main`: it was run in a checkout without the Archi sources, where it cannot find their paths, and names nothing of this change. CI runs it with them.
- The combination was tested before in a separate, private repository: a change to a file with a code owner waited for the owner although the ruleset asks for no other approval, another change merged on the check alone, and an approval lapsed after a push.
- Not performed: the stack and GUI tests, as nothing that they run changes.

## Remarks

- The ruleset `main-via-pr` is a setting of the repository, not a file in it. The required check has to be in it before this change is merged.
- The shared agreements in `AGENTS.md` still say that nothing reaches `main` without the code owner's approval. They are maintained centrally and follow later; the project's own line above them says what holds here.
