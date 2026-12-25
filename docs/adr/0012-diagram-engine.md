# 0012. The diagram engine: an own SVG engine on the notation package

- Status: Accepted
- Date: 2026-10-10 (proposed and accepted by the user)
- Decides: decision C, the diagram engine ([development-plan.md](../development-plan.md), iteration 6; [technology-choices.md](../technology-choices.md) §3)
- Builds on: [ADR-0008](0008-diagram-storage.md) (diagrams as triples), [ADR-0011](0011-read-models-over-healthydata.md) (the view read model)
- A living description: it says how the engine works today, and the list at the end says what changed and when (the user's decision on issue #311, 2026-12-25)

## The decision

**WebArchi draws and edits its views with an SVG engine of its own, `packages/diagram`, on the notation package.** The engine draws a view in the browser, and turns what the pointer and the keys do into changes of what it draws. It is plain TypeScript, without React, and both shells use it.

The other candidate was JointJS core. A spike in iteration 6 built both on the same geometry ([measurements](../measurements/iteration06-engines.md)). The reasons for the own engine:

- **One model instead of two.** JointJS keeps a graph of its own. Most of that prototype's code, and its subtle behaviour, came from keeping the graph and the view in step.
- **The same fidelity.** Both drew Archi's geometry exactly, because both took it from the notation package. JointJS's own anchors and routers cannot be Archi's, so they were bypassed.
- **No commercial edition.** Selection, snapping, and undo are in JointJS+, not in the free core. The core is under the MPL-2.0, which asks to publish changes to its files.
- **Smaller, and testable without a browser.** JointJS added 428 kB to the build.
- **Somewhat faster.** With 500 objects, the first drawing took 25 ms against 117 ms. Both dragged at the display's rate, so speed alone did not decide.

The price is that WebArchi builds and maintains the engine itself. React Flow, GLSP, yFiles, and GoJS were ruled out before the spike ([technology-choices.md](../technology-choices.md) §3).

## The words

- **The view** is a diagram of the model, as Archi has them.
- **The scene** is a view worked out for drawing: every object with its place, its figure, and its label, and every connection with its route. A scene never changes. An edit makes a new one, which shares every part that stayed the same.
- **The viewport** is the part of the view that the screen shows: a place and a scale.
- **The host** is the shell that mounts the engine (`mountDiagram`): the classic workbench or the touch shell. It gives the engine scenes, answers which connections the rules allow, and hears of changes. The engine stores nothing and calls no server.
- **A gesture** is what a press of a pointer begins, such as a drag, a resize, or a marquee.

## The parts

| Part | What it does | What it works on |
| --- | --- | --- |
| The notation (`packages/notation`) | Archi's geometry: the figures, the labels, the routes, and the drawing of each | a view; it knows no screen and no pointer |
| `packages/diagram/src/interactions.ts` | the rules of a gesture as calculations: what lies under a point, where a drag snaps, what a marquee selects, the scene after a move | a scene and a point |
| `packages/diagram/src/touch.ts` | the calculations and limits of touch: the viewport of a pinch, a double tap, the size of a handle | points and times |
| `packages/diagram/src/viewport.ts` | from the screen to the model and back, and the viewport that fits a view | a viewport |
| `packages/diagram/src/svgPatch.ts` | writes a new drawing into the nodes of an old one | a node and a drawing |
| `packages/diagram/src/dom.ts` | binds it all: the SVG elements, the events, the state, and the calls of the host | the scenes and calls of the host, and the events of the browser |

The state of a diagram is in `dom.ts` only, in the one large function `mountDiagram`. "The split" below is the plan to cut it.

## What is on the screen

From the outside in:

1. **The host's element,** which the shell gives.
2. **The stage,** a `div` of the engine. A pinch of a large view moves and scales it as a picture.
3. **The SVG element.** The grid is its background.
4. **The root group,** whose transform is the viewport.
5. **Four layers in it,** from back to front: the objects, the connections, the feedback of the gesture, and the selection with its handles.

The engine finds what lies under the pointer from the scene, not from the elements on the screen. It looks through the connections first and then the objects, each from front to back.

## Who writes what

Each part of the state has few writers. Whatever else wants to change it goes through them.

| State | Written by |
| --- | --- |
| **The scene** (`scene`) | a drag, a resize, and a bendpoint, at every move, and a drop into a container (`gestureRules`); a move by the keys (`nudge`); a scene from the host (`takeScene`); an end without a result, which puts back the scene of the start (`cancelGesture`, `setReadOnly`) |
| **The viewport that is set** (`viewport`) | one place: the listener of d3's zoom. The wheel, the middle button, the space bar, and a viewer's drag reach it through d3. A finger's move of the view, a pinch, and the host's `fit`, `zoomTo`, `panTo`, and `reveal` reach it through `setViewport` |
| **The viewport that a pinch shows** (`shown`) | `showViewport`, and `unshow`, which ends it |
| **The gesture** (`gesture`) | a press begins it; its release, or an end without a result, ends it |
| **The selection** (`selected`) | `changeSelection`, for the user and for a scene that lacks what was selected, which the host hears of; `select` and `selectAll`, for the host, which it does not |

The host hears of a changed scene once, when the gesture ends (`onChange`), with the scene that the gesture began on. The host sends the edit, and gives the engine a scene again after the next read.

## From a move of the pointer to the screen

1. **The pointer moves.** The engine keeps the last move of each pointer and asks for one frame, since a pointer reports more moves than the screen shows frames.
2. **What only the way tells is noted at once:** that a finger went too far for a tap or a long press, and that a gesture went beyond its slop, the distance that it needs to start.
3. **The frame comes.** The gesture takes the last move and works out the new scene from the scene that it began on, not from its own last step. So nothing adds up, and an end without a result has a scene to go back to.
4. **The new scene is drawn.** Only the nodes of what changed are touched.
5. **The feedback is drawn again:** the drop target and the guides, the marquee, or the line of a connection.

**Everything else that reaches the engine handles the waiting moves first.** A release ends a gesture where the last move took it, and a zoom starts from where the moves left the viewport. This holds by the way things come in:

- **Events** are registered with `listen`, which handles the waiting moves before each. The exceptions are the move itself, and three events that only let go of the space bar: the focus leaves the diagram, the window loses it, or the tab is hidden.
- **Calls of the host** that change the diagram pass through `eachAfter`, which does the same. A call that only reads takes the diagram as the last frame left it, and `destroy` drops the waiting moves. A new call handles the moves first unless it is named among the reads; the type check asks for one of the two.

## What is kept, and until when

| Kept | Its key | When the key is the same | Otherwise |
| --- | --- | --- | --- |
| The node of an object | the object's ID | the same object in the new scene: untouched. The same figure, label, and style: only its place is set | a new node; removed when the object is gone |
| The node of a connection | the connection's ID | the same connection: untouched. A drawing of the same shape: its values are written into the node | a new node, such as when a label comes; removed when it is hidden or gone |
| A connection's drawing that did not fit its node (`unpatched`) | the connection | the new node takes it, so that nothing is drawn twice | dropped as it is used |
| The border and handles of a selected object (`objectMarks`) | the object's ID, with its size, the scale, whether it is the primary one, whether it can be resized, and large targets | only moved, with the object | made again; dropped when it is not selected |
| The connect handle `⊕` (`plusMark`) | its component and the scale | only moved | made again; dropped when none shows |
| What a drag works out once (`fixed`): what moves along, and the bounds of the rest for the guides | the drag | used for every move | gone with the drag |
| The scene that a drag showed last (`shown` of the drag) | the distance in whole units, and the scene | no new scene is built | a new scene |
| The diagram's place on the screen (`place`) | the pinch | used in every frame, since reading it would lay the page out | gone with the pinch |
| The viewport that the host heard of last (`reported`) | its place and scale | the host is not told again | the host is told |

Three things outside the engine decide how much this helps:

- **The host's scenes keep what a read did not change.** `apps/web/src/views/keepScene.ts` puts the earlier object in the place of an equal new one. Without it, every node would be drawn again after every edit.
- **The scene edits do the same,** and work out only the lines that a change can touch (`drawnLines` in the notation).
- **The widths of texts are kept** in `apps/web/src/views/textMeasure.ts`, until fonts load or the session ends.

## The states

At any moment the engine has one value of each of these. They are separate from each other.

| State | Values |
| --- | --- |
| **The tool** (`mode`) | select, marquee, connect, or create. The host sets it. In a read-only diagram, connect and create act as select |
| **What the user may do** (`editable`, `frozen`, `readOnly`) | edit; frozen, while the outcome of an edit is unknown: a press selects and nothing changes; read-only, for a reader: the same, and a double click only opens; or a viewer: read-only, with the presses reported to the host (`onSelect`) |
| **The gesture** (`gesture`) | none, or one of the next section |
| **The keys** (`nudgeBase`) | at rest, or moves by the arrow keys that wait for 400 ms of rest to be reported as one change |
| **A scene that waits** (`heldScene`) | none, or the last scene that the host gave while a gesture or the keys changed the scene |
| **The fingers** (`touches`, `touchSpent`) | which are down, and whether they are spent: they then start nothing until all are lifted |
| **The press of a finger or pen** (`press`, `longPress`, `longPressed`) | it can still be a tap; it can still be a long press; its long press was reported, and the rest of it does nothing |
| **The viewport** (`shown`) | set, or shown by a pinch as a picture |

**A scene that waits** is dropped when the gesture changed something, because a newer scene follows the edit. When the gesture changed nothing, the scene is taken into use at its end. `onGesture` is true for exactly as long as a scene would wait, so that the host can hold its reads.

## The gestures

One variable, `gesture`, is empty or holds one gesture with everything that the gesture knows. So two gestures cannot exist at once, and once it is emptied, nothing of the gesture is left.

| Gesture | A press begins it | Its release gives |
| --- | --- | --- |
| `drag` * | on an object | the scene with the selection moved, in another container when it was dropped there; without a move, a click: the object alone selected, and on its label the question to edit it |
| `resize` * | on a handle of a selected object | the scene with the object resized |
| `bend` * | on a bendpoint of a selected connection, or on the middle of a segment | the scene with the bendpoint moved or added, or gone when it lies in line |
| `reconnect` | on an end of a selected connection | the component that the end goes to, where the rules allow it |
| `connectHandle` | on the connect handle `⊕` | its tap, or where its drag ended |
| `connect` | on a component, with a tool that connects | a connection, or none; for a click, the next press gives it |
| `marquee` | on the background | the selection of what lies within |
| `create` | anywhere, with a tool that creates | the place, the size, and the container of a new object |
| `pan` | of a finger or pen that moves the view, where the host asks for it (`panOnDrag`) | nothing more, as the viewport followed it; without a move, a tap, which selects |
| `pinch` | of a second finger | nothing more |
| `click` | on what is selected already and cannot be dragged, such as a connection | that alone selected |
| `background` | in a viewer, on the background | nothing selected, unless it moved: d3 then moved the viewport |

**The three with a \* change the scene while they last.** Each holds the scene that it began on, as `base`. That is how the engine knows them: a scene from the host waits, the arrow keys do nothing, and an end without a result puts `base` back.

**What a kind does is in one table,** `gestureRules`: its moves, its release, its feedback, what a scene from the host does to it, and what else its end without a result puts back. A new gesture is a kind in `PointerGestures` with its entry in that table, and the type check refuses one without the other. The press that begins it is a line in one of the functions that `onPointerDown` calls.

**A gesture belongs to the pointer that began it.** What another pointer does, does not reach it. A press of another pointer ends it without its result, and then begins its own. Two gestures differ:

- **A connection being drawn** takes the press of any pointer as its second click. Between its two clicks it belongs to no pointer.
- **A pinch** belongs to its two fingers. A third finger does nothing, but when the browser takes any of them away, the pinch ends.

**A gesture ends without its result** through `cancelGesture`:

- by the host: `cancel`, which the classic shell calls for Escape and before its own edits, `setFrozen`, `setReadOnly`, and `setMode`;
- by the browser: it takes the pointer away, or the diagram loses the pointer's capture;
- by the user: a long press, a second finger that pinches, or a press of another pointer;
- by a fault: a move of the gesture that fails.

The line of a connection also ends when the host's new scene lacks what it started from.

## The pinch

A change of the scale makes the browser lay out every label again, which takes longer than a frame in a large view. So in a view of 110 objects or more, a pinch moves and scales the drawing as a picture, and sets the viewport only now and then. In a smaller view it sets the viewport in every frame. The numbers are constants in `packages/diagram/src/touch.ts`, and the [measurements](../measurements/iteration23-touch-gestures.md) give the reasons.

```mermaid
stateDiagram-v2
    [*] --> Set: a second finger presses
    Set --> Shown: the fingers move on
    Shown --> Shown: the fingers move on
    Shown --> Set: a rest, 300 ms, or a picture too small
    Set --> [*]: the pinch ends
    Shown --> [*]: the pinch ends and sets its viewport
```

| State | On the screen | What leaves it |
| --- | --- | --- |
| **Set** | the drawing, laid out for the viewport of the pinch | the fingers move beyond their jitter, which is 1 pixel or 1% of the scale. When the picture would not cover the screen, the viewport is set at once and the pinch stays in Set |
| **Shown** | the drawing as it was laid out last, moved and scaled as a picture, with labels a little blurred | the fingers rest for 100 ms; 300 ms passed since the picture began to move; the picture no longer covers the screen; the wheel, or a call of the host that changes the viewport. Each sets the viewport first |

- **The picture is larger than the screen.** From the first time in Shown until the pinch ends, the SVG element reaches half the screen beyond it on every side (`layer`). So the picture still covers the screen at half the scale.
- **The pinch ends** when one of its fingers lifts, when the host turns the pinch off, or as any gesture ends without its result. The viewport stays where the pinch took it, and the stage and the host's element are as they were before. A finger that is still down is spent.
- **What the first finger began** ends without its result when the second one presses, and what it selected is undone.

## What always holds

Each rule names the test that fails when it is broken. The files are in `packages/diagram/test/`. Mutants, one-line changes that break a rule on purpose, show that the tests notice (`pnpm mutants`, those whose name begins with `gesture-` or `moves-first-`; [testing.md](../testing.md)).

| Rule | Test |
| --- | --- |
| A press begins one gesture, and its release gives one result | `one-gesture.test.ts`, "a press begins one gesture" |
| An end without a result leaves nothing: no change, no feedback, no cursor, no tap, and nothing for the moves and the release that follow | `one-gesture.test.ts`, "leaves nothing of a gesture", for each way to end it and each gesture; `dom.test.ts`, "without its result when the capture is lost" |
| A gesture is one pointer's, and another pointer's press ends it | `one-gesture.test.ts`, "a gesture and another pointer" |
| The waiting moves come before every other event and every call that changes the diagram | `one-gesture.test.ts`, "the pointer moves that wait for their frame come first" |
| A change is reported once, against the scene that the host knows | `dom.test.ts`, "lets a drag go on with the scene it started on"; `one-gesture.test.ts`, "starts a drag from the scene without what the drag of another pointer showed" |
| `onGesture` is true exactly while a scene from the host waits | `dom.test.ts`, "holds the scene and the gesture through a cancel, a freeze, or a change of mode" |
| The keys move nothing during a gesture that changes the scene | `dom.test.ts`, "takes no move by the keys during" |
| The line of a connection follows its start in a scene from the host, and ends without it | `one-gesture.test.ts`, "a gesture and a scene from outside"; `dom.test.ts`, "goes on drawing over a scene from outside" |
| Read-only, nothing changes the scene, with any tool and any key | `dom.test.ts`, "the own engine, read-only with the selection tool" |
| A frame takes all moves together, and the same place builds no new scene | `frames.test.ts`, "the pointer moves of a drag" and "the same snapped place" |
| What did not change keeps its node | `dom.test.ts`, "the DOM of the own engine"; `frames.test.ts`, "the handles of the selection" |
| A pinch sets and shows the viewport as the table above says, and leaves the host's element as it was | `frames.test.ts`, "the moves of a pinch" |
| Of overlapping handles the nearest wins, and the cursor shows the one that a press takes | `touch.test.ts`, "the nearest handle" |
| A move that fails ends its gesture, and its error is reported | `frames.test.ts`, "ends a gesture whose move fails without its result" and "reports a move that fails" |
| `destroy` leaves no listener, no wait, and no element | `dom.test.ts`, "listens to the window, the document, and its host no longer"; `frames.test.ts`, "end with the host as it was" and "drops the waiting moves when it is destroyed" |
| Two diagrams on one page share no SVG ID | `dom.test.ts`, "the SVG IDs of a diagram" |

What a figure and a view look like is not the engine's. The notation draws them, and its frozen drawings guard them ([testing.md](../testing.md)).

## The split

This is the plan for the next pull requests of issue #317, not the present state. `mountDiagram` is one function of about 2,000 lines. It is cut along four parts that the sections above describe:

| Part | Takes with it | Needs from the others |
| --- | --- | --- |
| **The viewport presenter** | the viewport, set and shown; the stage and the margin; the waits of a pinch; d3's zoom | how many objects the scene has, and whether a press of the mouse may move the viewport |
| **The renderer** | the layers; the nodes and handles that are kept; the grid; the drawing of the feedback | the scene, the selection, and the scale |
| **The touch recogniser** | the fingers; the tap, the double tap, and the long press | whether a gesture has started |
| **The gesture controller** | the gesture and its table; the scene and the selection; the keys; the scene that waits; the waiting moves | all three |

- **The order** is that of the table. The presenter has the fewest ties to the rest, and the controller is what is left in the end. `mountDiagram` puts the four together and answers the host.
- **Who calls whom:** the controller calls the presenter and the renderer. The presenter only reports that the viewport changed, after which the renderer draws the handles and the grid for the new scale. The recogniser reports what the fingers mean.
- **No step changes behaviour.** The tests above use the engine from the outside, so they stay as they are.

## Limits

- **There is no index for what lies under the pointer.** Every press and every move without a gesture looks through the whole scene. `rbush` is the index that [technology-choices.md](../technology-choices.md) §3 names, for when a measurement asks for it.
- **Undo is not the engine's.** It is the command stack's, in `packages/editing`, which the host uses.
- **Assistive technology hears nothing of the drawing.** The engine gives its SVG elements no roles and no labels.

## Changes

| Date | Change |
| --- | --- |
| 2026-10-10 | Accepted after the spike of iteration 6. In iteration 7 JointJS left the web app, and the workbench showed its views with the engine, read-only |
| 2026-10-14 | Iteration 11: selecting, moving, resizing, nesting, creating, and editing labels. A gesture goes on when the view is read again, and the new scene waits |
| 2026-10-15 | Iteration 12: drawing connections, the Magic Connector, bendpoints, and reconnecting |
| 2026-11-11 | `onGesture`, by which the host holds its reads during a gesture (#71) |
| 2026-11-23 | The touch gestures, as options of the host (#169, #171) |
| 2026-11-24 | The moves of a frame are taken together, the same place builds no scene, and handles move with their object (#74) |
| 2026-11-26 | What a read did not change keeps its node (#210), and a connection's new drawing is written into its node (#211) |
| 2026-11-30 | A pinch of a large view moves the drawing as a picture, sets the viewport while it goes on, and draws beyond the screen (#267, #271, #274, #276) |
| 2026-12-04 | A reader's diagram keeps the selection tool and changes nothing, and a double click never zooms (#300). A lost capture ends the gesture of a mouse or pen too, and a lost focus lets go of the space bar (#328) |
| 2026-12-10 | `onGesture` lasts until the keys rest (#448). From 2026-12-11 the keys move nothing during a gesture that changes the scene (#477) |
| 2026-12-25 | This description takes the place of the decision's first text. There is one gesture at most, in one variable, and it is one pointer's; the waiting moves come first by the way that events and calls come in (#317) |
