# Commit summary: fixes after the third external review of the touch gestures (iteration 23, T1)

## Scope

The fixes after the external review of pull request #181 at `acd9390`, whose three findings survived the attempt to refute them. They come with four more findings of the agent's own pass over the touch paths, posted as a review on the same commit. That pass looked for state that a scene update, an option change, or a mode does not follow, as the external findings showed.

## Changes

The external review's findings:

1. **A press on the connect handle follows the scene.** A scene update during the press moves the handle's line to where its source is now. When the source is gone, the press ends without a report, as drawing a connection does. Before, it reported a tap or a drag from a component that no longer existed.
2. **A pan that moved is no tap.** A pan that came back within 10 px of its press was counted as a tap, so two of them made a double tap.
3. **`setTouch` drops a waiting long press.** The long press also checks, when its time comes, that the options still have one, and otherwise leaves the gesture as it is. Before, a long press removed by `setTouch` still cancelled the drag under way and swallowed its release.

The agent's own findings:

4. **A tap after a pan's press on what left the scene** is a tap on the background: it selects nothing, or reports nothing in read-only mode.
5. **`setTouch` ends a pinch** that the new options do not allow. Its fingers start nothing until they are lifted.
6. **The long press is for the select mode only,** as the double tap and `panOnDrag` are. It no longer cancels a creation or a connection under way.
7. **Inside the object that an end of a selected connection meets,** a finger reaches that end's handle no further than a mouse's 6 px, as an object's own handles do. Before, a press 15 px inside the object moved the connection's end instead of dragging the object.

**Tests:** `packages/diagram/test/touch.test.ts` gets seven tests, one per finding.

## Archi sources

None.

## Validation

- `pnpm check`: green; 2,982 tests (1 skipped), and 20 performance tests.
- **On a clean smoke stack** with HealthyData `main` `b9b68fa`, built from the working tree of these fixes before their commit (the app-api reported `acd9390-dirty`), in one stack session, taken down afterwards: the integration smoke suite passed 151 of 151 steps, and the GUI suite 127 tests in 12.0 minutes.
- The preview is rolled out after this commit.

## Limitations and follow-up

None beyond those of `commit-summary-iteration23-engine-touch.md`.
