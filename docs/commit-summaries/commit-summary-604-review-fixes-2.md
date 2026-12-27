# Commit summary: the second review fixes of the connection of an element that leaves another one (#604)

The external review of pull request #611 at `21f840dd`: one finding, P2, reproduced with a test and fixed.

## Scope

A relationship of an element to itself runs both ways between two objects of that element, one nested in the other. A drag out gave it one connection when the view had none, but a second one, the other way round, when the view had one already.

## Main changes

- `leavingConnections` (`packages/editing/src/arm.ts`) leaves out a connection when the view, or the same move, has one of the relationship the other way round between the same two objects. Only a relationship of an element to itself can run both ways, so nothing changes for the others.

ARM at a nesting still adds one each way, as Archi does, and hides both. That is not part of this issue.

## Tests

- `packages/editing/test/arm.test.ts`: the relationship to itself with no connection, and with one in either direction. It fails on the code before this change.

## Validation

- `pnpm check`: green. Unit suites: 428 files, 7,325 tests passed and 2 skipped; performance suite: 7 files, 32 tests.
- No smoke run: the rule is a pure function under a unit test, and the flows of the commit before ran on it.
