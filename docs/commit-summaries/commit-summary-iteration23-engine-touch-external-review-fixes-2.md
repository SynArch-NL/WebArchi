# Commit summary: fixes after the second external review of the touch gestures (iteration 23, T1)

## Scope

The fixes after the external review of pull request #181 at `12ada30`. Its two findings survived the attempt to refute them and are fixed here. For the second, the comparable path, a finger moving a connection's end, gets the same fix.

## Changes

1. **The nearest of overlapping resize handles wins.** `handleAt` in `interactions.ts` returned the first handle within reach. With a finger's reach of 22 px on a figure smaller than 44 px, a press exactly on the bottom right corner started a resize from the top left one. It now takes the nearest handle within reach, and between equally near ones the last selected object's, as before. A mouse gains the same on figures smaller than its own reach.
2. **A finger's reach of a connection's line holds while it drags.** `componentAt` and `connectTo` take the reach of a line. A finger or pen with large targets reaches a connection within 12 px when it selects one. It now does the same when it drags the connect handle (its feedback and its release) and when it moves a connection's end (`reconnect`). Before, both used the mouse's 4.

**Tests:** `packages/diagram/test/touch.test.ts` gets three tests:

- overlapping handles on a figure of 20 by 20;
- the connect handle dragged with a finger and with a mouse to 8 px beside a connection;
- a connection's end moved with a finger and with a mouse to 8 px beside another connection.

## Archi sources

None.

## Validation

- `pnpm check`: green; 2,975 tests (1 skipped), and 20 performance tests.
- **On a clean smoke stack** with HealthyData `main` `b9b68fa`, built from the working tree of these fixes before their commit (the app-api reported `12ada30-dirty`), in one stack session, taken down afterwards: the integration smoke suite passed 151 of 151 steps, and the GUI suite 127 tests in 12.1 minutes.
- The preview is rolled out after this commit.

## Limitations and follow-up

None beyond those of `commit-summary-iteration23-engine-touch.md`.
