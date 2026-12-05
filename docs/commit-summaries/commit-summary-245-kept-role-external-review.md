# Commit summary: the external review of the kept roles (#245)

## Scope

This commit fixes the one finding of the external review of f3c3363 on pull request #250.

## The finding

**P2: the hold of a model's deletion began before its final write.** The hold started when the deletion read the model's grants. The store then still makes its dry run and its commit, each with the write's time limit. The hold could therefore end before the commit, a lookup could then keep the old role, and a commit that timed out but was applied later announces no deletion that would forget it. It held.

**Fixed:**
- The deletion of a model (`createModelEditor`) and of a template (`createTemplateService`) runs inside a new option, `whileDeleting`. The access data gives them `RoleCache.holdWhile`.
- No role is kept while a deletion runs, nor any asked for before it ended. After a deletion that failed, none is kept until the write's time limit has passed.
- The read of the grants for the deletion (`relatedTripleIds`) no longer holds by itself.
- ADR-0016 and the plan's section 4.7 say so.

## Tests

- `apps/app-api/test/role-cache.test.ts`:
  - a lookup asked while a deletion runs, and answered after it ended, is kept nowhere;
  - after a deletion that failed, nothing is kept for its time;
  - the access data's `whileDeleting` holds.
- The deletion test of `authorization.test.ts` runs through the editor with the option, as the server wires it.

## Validation

- `pnpm check` passed: 3230 unit tests, with 1 skipped, and the performance tests; the app-api's 760 among them.
