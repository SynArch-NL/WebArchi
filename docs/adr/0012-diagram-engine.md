# 0012. The diagram engine: an own SVG engine on the notation package

- Status: Accepted
- Date: 2026-10-10 (proposed and accepted by the user)
- Decides: decision C, the diagram engine ([development-plan.md](../development-plan.md), iteration 6; [technology-choices.md](../technology-choices.md) §3)
- Builds on: [ADR-0008](0008-diagram-storage.md) (diagrams as triples), [ADR-0011](0011-read-models-over-healthydata.md) (the view read model)
- A living description: it says how the engine works today, and the list at the end says what changed and when (the user's decision on issue #311, 2026-12-25)

## The decision

**WebArchi draws and edits its views with an SVG engine of its own, `packages/diagram`.** SVG is the browser's way to show drawings made of shapes, lines, and texts. The engine draws a view with it, and turns what the pointer and the keys do into changes of what it draws. It is plain TypeScript, without React, and both shells use it: the classic workbench and the touch shell.

The engine stands on the notation package, `packages/notation`. That package knows Archi's geometry: where each object and line of a view lies, and what it looks like.

The other candidate was JointJS core, a library for diagrams. A spike in iteration 6 built both on the notation package ([measurements](../measurements/iteration06-engines.md)). The reasons for the own engine:

- **One model instead of two.** JointJS keeps a model of the diagram of its own. Most of that prototype's code, and its subtle behaviour, came from keeping the two models in step.
- **The same fidelity.** Both drew Archi's geometry exactly, because both took it from the notation package. JointJS's own ways to route a line cannot be Archi's, so they were bypassed.
- **No commercial edition.** Selection, snapping, and undo are in the paid JointJS+, not in the free core. The core's licence, the MPL-2.0, asks to publish changes to its files.
- **Smaller, and testable without a browser.** JointJS added 428 kB to the build.
- **Somewhat faster.** With 500 objects, the first drawing took 25 ms against 117 ms. A drag was equally smooth in both, so speed alone did not decide.

The price is that WebArchi builds and maintains the engine itself. React Flow, GLSP, yFiles, and GoJS were ruled out before the spike ([technology-choices.md](../technology-choices.md) §3).

## The words

What there is to see:

- **The view** is a diagram of the model, as Archi has them. **A component** of it is an object or a connection.
- **A container** is what can hold objects: the view itself, or an object in it, such as a group or an element.
- **The scene** is a view worked out for drawing: every object with its place, its figure, and its label, and every connection with its route. A scene never changes. An edit makes a new one, which shares every part that stayed the same.
- **The viewport** is the part of the view that the screen shows: a place and a scale.
- **A node** is one element of the drawing in the browser, such as a rectangle or a text. Making one takes time, so the engine keeps the nodes and changes them where it can.
- **A frame** is one picture of the screen. A usual screen shows 60 a second.

What the user works with:

- **A pointer** is a mouse, a pen, or one finger.
- **A gesture** is what a press of a pointer begins in the engine, such as a drag or a resize. Its release gives the result. A gesture that is cancelled, such as by Escape, ends without a result.
- **A tap, a double tap, and a long press** are what a finger or pen does without moving. A long press lasts half a second.
- **A pinch** is what two fingers do to move and zoom the view.
- **A marquee** is the rectangle that a drag on the background draws, to select what lies within it. With the select tool it selects objects only, and with the marquee tool also the connections that lie wholly within it.
- **The primary selection** is the component that was selected last. Its handles are dark, and those of the other selected ones light.
- **A handle** is a small mark on what is selected, to drag it by. An object has them to be resized. A connection has them at its two ends, at each bendpoint (a corner of its line), and in the middle of each segment, where a drag adds a bendpoint.
- **The connect handle**, `⊕`, is a round handle beside the one component that is selected, where the rules let a connection start from it. A drag or a tap of it begins the connection. Only the touch shell shows it.
- **Large targets** are handles that are drawn larger, and that a finger or pen meets within an area of 44 pixels across. Only the touch shell asks for them.
- **Snapping** puts a dragged object on the grid, or level with another object. **The guides** are the lines that show the latter during the drag.
- **The drop target** is the container that takes the object when it is let go there. It gets a blue border.

Who else has a part:

- **The host** is the shell that uses the engine, the classic workbench or the touch shell. It gives the engine scenes, answers which connections the rules allow, and hears of changes. The engine stores nothing and calls no server.
- **A viewer** is a diagram for a reader in which the host decides what a press selects. The touch shell uses it.
- **d3-zoom** is a small library (ISC licence) that moves and zooms the view. It listens to the mouse itself, and tells the engine every new viewport. The engine leaves its zoom by the wheel off, as a scroll moves the view ("A scroll"). With `d3-selection`, which it needs, it is all that the engine uses from outside this repository.

## The parts

| Part | What it does | What it works on |
| --- | --- | --- |
| The notation (`packages/notation`) | Archi's geometry: the figures, the labels, the routes, and the drawing of each | a view; it knows no screen and no pointer |
| `packages/diagram/src/interactions.ts` | the rules of a gesture as calculations: what lies under a point, where a drag snaps, what a marquee selects, the scene after a move | a scene and a point |
| `packages/diagram/src/touch.ts` | the calculations and limits of touch: the viewport of a pinch, a double tap, the size of a handle | points and times |
| `packages/diagram/src/viewport.ts` | from the screen to the model and back, the viewport that fits a view, and the one that zooms around a point, within the limits of the scale | a viewport |
| `packages/diagram/src/wheel.ts` | how far a scroll moves the view, and by which factor it zooms | what the browser tells of a scroll |
| `packages/diagram/src/svgPatch.ts` | writes a new drawing into the nodes of an old one | a node and a drawing |
| `packages/diagram/src/viewportPresenter.ts`, **the viewport presenter** | shows the right part of the view: it sets the viewport, shows that of a pinch as a picture, and knows which point of the model lies under a point of the screen | the viewports that it is given, a scroll, the fingers of a pinch, and the mouse through d3-zoom |
| `packages/diagram/src/dom.ts` | binds it all: the nodes, the events of the browser, the rest of the state, and the calls of the host | the scenes and calls of the host, and the events of the browser |

Only the last two remember anything between two events. What they remember is the state. That of the presenter is its own: "Who writes what" says which part it is. The rest is in the one large function of `dom.ts`, `mountDiagram`. "The split" below is the plan to cut that function further.

### Who calls whom

**`dom.ts` calls the presenter.** The presenter knows no scene, no selection, no gesture, and no tool. It calls back three functions only, which `mountDiagram` gives it when it makes it:

| Function | Asks or tells | When |
| --- | --- | --- |
| `mouseMoves` | asks whether a press of the mouse moves the view: that depends on the button, the space bar, what lies under the pointer, and whether the diagram is a viewer | at a press of the mouse |
| `redraw` | tells that the grid has to be drawn again, and the handles too when the scale changed | after the viewport was set, and when a pinch begins or ends to draw beyond the screen |
| `onViewport` | tells the new viewport, which goes to the host | when the viewport on the screen is another one than it told last |

**What the others read of the viewport,** they read from the presenter each time, and keep no copy: `viewport` for what is drawn and hit, `onScreen` for the host, and `margin` for the grid. Two gestures hold the viewport that they began on: a finger's move of the view, and a pinch.

## What is on the screen

From the outside in:

1. **The host's element,** which the shell gives.
2. **The stage,** an element of the engine around the drawing. A pinch of a large view moves and scales it as a picture ("The pinch").
3. **The SVG element.** The grid is its background.
4. **The root group.** It holds everything that is drawn, and moves and scales it by the viewport.
5. **Four layers in it,** from back to front: the objects, the connections, the feedback of the gesture (such as the guides and the marquee), and the selection with its handles.

The engine finds what lies under the pointer from the scene, not from the nodes on the screen. It looks through the connections first and then the objects, each from front to back.

## Who writes what

Each part of the state has few writers. Whatever else wants to change it goes through them.

| State | Written by |
| --- | --- |
| **The scene** (`scene`) | a drag, a resize, and the move of a bendpoint, at every move, and a drop into a container; the arrow keys (`nudge`); a scene from the host (`takeScene`); an end without a result, which puts back the scene of the start (`cancelGesture`, `setReadOnly`) |
| **The viewport that is set** (`viewport`), in the presenter | one place: the function that hears d3-zoom. The mouse reaches it through d3-zoom itself. A scroll, a finger's move of the view, a pinch, and the host's `fit`, `zoomTo`, `panTo`, and `reveal` reach it through `setViewport` |
| **The viewport that a pinch shows** (`shown`), in the presenter, with when it began to show it and the wait for the fingers' rest | `showViewport`, and `unshow`, which ends it ("The pinch") |
| **How far the drawing reaches beyond the screen** (`layer`), in the presenter | `show` and `end` of the picture of a pinch, in `createPicture` |
| **The gesture** (`gesture`) | a press begins it; its release, or an end without a result, ends it |
| **The selection** (`selected`) | `changeSelection`, for the user and for a scene that lacks what was selected; the host hears of both. `select` and `selectAll`, for the host, which hears nothing back |

On the page, the presenter alone writes the stage and the transform of the root group, and during a pinch the place and size of the SVG element and the `overflow` of the host's element. Without a pinch, the SVG element is as large as the stage, by the `width` and `height` of 100% that `mountDiagram` makes it with. The nodes in the layers, the grid, and the cursor (`showCursor`) are written by `dom.ts`.

The host hears of a changed scene once, when the gesture ends (`onChange`), with the scene that the gesture began on. The host sends the edit to the server, and gives the engine a scene again after the next read.

## From a move of the pointer to the screen

1. **The pointer moves.** A pointer reports more moves than the screen shows frames. So the engine keeps only the last move of each pointer, and asks the browser for one frame. Until then, that move waits.
2. **How far the pointer went is noted at every move,** as it may be back by the time of the frame: that a finger went too far for a tap or a long press, and that the pointer went far enough for its gesture to start.
3. **The frame comes.** The gesture takes the last move and works out the new scene from the scene that it began on, not from its own last step. So small errors do not add up, and an end without a result has a scene to go back to.
4. **The new scene is drawn.** Only the nodes of what changed are touched.
5. **The feedback is drawn again:** the drop target and the guides, the marquee, or the line of a connection.

**Whatever else the engine is told, it handles the waiting moves first.** So a release ends a gesture where the last move took it, and a zoom starts from where the moves left the viewport. This holds by the way that things come in:

- **Events of the browser** are registered with `listen`, which handles the waiting moves before each. The exceptions are the move itself; a pointer that leaves the drawing, of which the engine only forgets the place; and three events that only let go of the space bar: the focus leaves the diagram, the window loses it, or the tab is hidden.
- **Calls of the host** that change the diagram pass through `eachAfter`, which does the same. A call that only reads takes the diagram as the last frame left it, and `destroy`, which removes the diagram, drops the waiting moves. A new call has to be put with the reads or with the changes, or the type check refuses it.

Two things come another way:

- **A drag of the mouse that moves the view** (the middle button, the space bar, or a viewer's) is d3-zoom's. It listens to the mouse itself, and sets the viewport at every move, without waiting for a frame.
- **The engine's own waits** act when their time has come: for a long press, for the rest of the arrow keys, and for the rest of a pinch. Moves that wait at that moment are handled in the next frame.

**The host tells when its rules for connections change** (`rulesChanged`), as when it has read them only after the view was drawn (#575). The engine asks for the rules when it draws the connect handle and when it handles a move, and keeps no answer. So it draws the handle again at once, and handles the pointer's last place again in the next frame, as after a scroll: the cursor and the line of a gesture follow without a move. That ends no gesture and no long press.

## What is kept, and until when

The engine keeps what is slow to make. Each kept thing has a key: what has to stay the same for it to be used again.

| Kept | Its key | When the key is the same | Otherwise |
| --- | --- | --- | --- |
| **The node of an object** | the object's ID | the same object in the new scene: untouched. The same figure, label, and style: only its place is set | a new node; removed when the object is gone |
| **The node of a connection** | the connection's ID | the same connection: untouched. A new drawing with the same parts: its values are written into the node | a new node, such as when a label comes; removed when the connection is hidden or gone |
| **The new drawing of a connection that could not be written into its old node** (`unpatched`) | the connection | the new node is made from it, so that it is not worked out twice | dropped once the node is made |
| **The border and handles of a selected object** (`objectMarks`) | the object's ID, its size, the scale, whether it is the primary selection, whether it can be resized, and whether targets are large | moved with the object | made again; dropped when the object is not selected any more |
| **The connect handle** (`plusMark`) | its component and the scale | moved with the component | made again; dropped when none shows |
| **What a drag works out once** (`fixed`): what moves along, and where everything else lies, for the guides | the drag | used for every move | gone with the drag |
| **The scene that a drag showed last** (kept in the drag itself; not the `shown` of the viewport) | the distance of the drag in whole units, and that nothing else changed the scene | no new scene is built | a new scene |
| **The diagram's place on the screen** (`place`, kept in the pinch itself) | the pinch | used in every frame, since asking the browser for it takes too long | gone with the pinch |
| **The viewport that the host heard of last** (`reported`, in the presenter) | its place and scale | the host is not told again | the host is told |

Three things outside the engine decide how much this helps:

- **The host's scenes keep what a read did not change.** `apps/web/src/views/keepScene.ts` puts the earlier object in the place of an equal new one. Without it, every node would be made again after every edit.
- **The edits of a scene do the same,** and work out only the lines that a change can touch (`drawnLines` in the notation).
- **The widths of texts are kept** in `apps/web/src/views/textMeasure.ts`, until fonts load or the session ends.

## The states

At any moment the engine has one value of each of these. They are separate from each other.

| State | Values |
| --- | --- |
| **The tool** (`mode`) | select, marquee, connect, or create. The host sets it. In a diagram that is read-only, connect and create act as select |
| **What the user may do** (`readOnly`, `frozen`) | one of the four below |
| **The gesture** (`gesture`) | none, or one of the next section |
| **The arrow keys** (`nudgeBase`) | at rest, or moves that wait. They are reported as one change once the keys rest for 400 ms |
| **The space bar** (`spaceDown`) | up, or held. A press then begins no gesture, a double click opens nothing, and the main button of the mouse moves the view from anywhere. A finger's own move of the view in a viewer goes on as without it. The diagram hears the space bar while the host's element has the focus, which both shells give it at a press on the view. A shell that answers a press itself asks for it first (`spaceHeld`): then the Format Painter paints nothing, and the press is not where a paste goes |
| **A scene that waits** (`heldScene`) | none, or the last scene that the host gave while a gesture or the arrow keys changed the scene |
| **The fingers** (`touches`, `touchSpent`) | which are down, and whether they are spent: the fingers of a pinch start nothing else until all are lifted |
| **The press of a finger or pen** (`press`, `longPress`, `longPressed`) | it can still be a tap; it can still be a long press; its long press was reported, and the rest of it does nothing |
| **The viewport** (`shown`) | set, or shown by a pinch as a picture |

**What the user may do** is one of these:

- **Edit.**
- **Frozen,** while the outcome of an edit is unknown. A press selects, the view still moves, and nothing else begins.
- **Read-only,** for a reader. Everything that selects works, also the marquee, and nothing changes the scene. A double click opens, and never edits a label.
- **A viewer:** read-only, and the presses go to the host (`onSelect`).

**A scene that waits** is dropped when the gesture changed something, because a newer scene follows the edit. When the gesture changed nothing, the scene is taken into use at its end.

**The host waits with reading the view again meanwhile.** `onGesture` tells it when a gesture or the arrow keys begin to change the scene, and when that is over and its result was reported. A scene that the host gives while the engine reports that result does not wait any more: it is shown at once, and one that waited is dropped, as it is older.

## The gestures

One variable, `gesture`, is empty or holds one gesture with everything that the gesture knows. So there is never more than one of these:

| Gesture | A press begins it | Its release gives |
| --- | --- | --- |
| `drag` \* | on an object | the scene with the selection moved, in another container when it was dropped there. Without a move it is a click, described below |
| `resize` \* | on a handle of a selected object | the scene with the object resized |
| `bend` \* | on a bendpoint of a selected connection, or on the middle of a segment | the scene with the bendpoint moved or added, or gone when it lies in line |
| `reconnect` | on an end of a selected connection | the component that the end goes to, where the rules allow it |
| `connectHandle` | on the connect handle `⊕` | to the host: that it was a tap, or where its drag ended |
| `connect` | on a component, with a tool that connects | a connection, or none. After a click instead of a drag, the next press gives it. With the Magic Connector, where no component takes the line, such as on an empty spot, the host hears the place, and offers there what to make |
| `marquee` | on the background | the selection of what lies within; without a move, nothing selected |
| `create` | anywhere, with a tool that creates | the place, the size, and the container of a new object |
| `pan` | of a finger or pen, on the background or on what is not selected, where it moves the view | nothing more, as the viewport followed it. Without a move it is a tap, which selects |
| `pinch` | of a second finger | nothing more |
| `click` | on what is selected already and cannot be dragged: a connection, or an object in a reader's diagram | that alone selected |
| `background` | in a viewer, on the background | nothing selected, unless it moved: d3-zoom then moved the view |

**The three with a \* change the scene while they last.** Each holds the scene that it began on, as `base`. That is how the engine knows them: a scene from the host waits, the arrow keys do nothing, and an end without a result puts `base` back.

**A press can also begin nothing.** On a connection that is not selected, or on any component with Ctrl or Shift, it only changes the selection.

**A click on an object** depends on whether the object was selected before the press:

- If not, the press selected it, and the click does nothing more.
- If it was, the click selects it alone. On its label, it also asks the host to edit the label. A finger in the touch shell does that by a double tap instead.
- While a finger selects several, the click takes a selected object out of the selection.

**Two movements stand outside the table:** a drag of the mouse that moves the view, and a scroll. Both change the viewport only, so they can go on beside a gesture.

**The drag** is one with the middle button, or with the main button while the space bar is held. It begins anywhere, also on an object, a connection, or a handle. In a viewer a drag of the main button from an empty spot moves the view without the space bar too, and the middle button does nothing. d3-zoom follows the mouse for it.

### A scroll

A scroll is what the wheel of a mouse does, and two fingers on a trackpad: a browser tells the page of both in the same event. It does the same in an editor and a viewer:

| Scroll | What the view does |
| --- | --- |
| Up, down, or sideways | It moves by as much as the scroll, at the same scale. Nothing stops it, as nothing stops a drag |
| Up or down with Shift | It moves sideways |
| With Ctrl, or Cmd on a Mac | It zooms around the pointer, within the limits of the scale. A notch of a wheel zooms by about a sixth |
| A pinch on a trackpad | It zooms as far as the fingers go. Most browsers tell of a pinch as a scroll with Ctrl. Safari on a Mac has events of its own for it (`gesturestart`, `gesturechange`) |

- **The page neither scrolls nor zooms by it,** also where the scale is at its limit.
- **What a pointer drags stays under it.** The view may scroll during a drag of an object, a marquee, or the line of a connection. The next frame then handles the pointer's last place again (`followView`), and shows the cursor of what came to lie there. A pointer that left the drawing has no place any more. A finger's move of the view and a pinch of two fingers go on from where they began.
- **It goes on over what the shell shows over the drawing** (`area`): the editor of a label in both shells, and the action bar of the touch shell. They move with the view, so they would come under the pointer and end the scroll. What scrolls itself keeps its scroll. The palette of the classic shell lies beside the drawing, and is not part of it.

### What a finger does in each shell

Without an option of the host, a finger does what the left mouse button does. The shells turn on:

| Option | Classic | Touch |
| --- | --- | --- |
| Two fingers move and zoom the view (`pinch`) | yes | yes |
| A finger moves the view (`panOnDrag`) | no | yes |
| Large targets (`largeTargets`) | no | yes |
| A long press and a double tap are reported (`onLongPress`, `onDoubleTap`) | no | yes |
| The connect handle (`onConnectHandle`) | no | yes |
| A tap adds to the selection or takes out of it (`multiSelect`) | no | while the user selects several |

### Where a gesture is in the code

**What a kind does is in one table,** `gestureRules`: its moves, its release, its feedback, what a scene from the host does to it, and what its end without a result puts back beside the scene. A new gesture is a kind in `PointerGestures` with its entry in that table, and the type check refuses one without the other. The press that begins it is a line in one of the functions that `onPointerDown` calls.

**The pinch is the exception.** It has two pointers, its moves are taken together, and its release gives no result. So it has functions of its own, `pinchTo` and `endPinch`, and no entry in the table. They hold and end the gesture, and know where its fingers are. The viewport that follows from the fingers is the presenter's, by its functions of the same names.

### Whose a gesture is

**A gesture belongs to the pointer that began it.** The moves and the release of another pointer do not reach it. The press of another pointer (a finger, a pen, or the main button of the mouse) ends it without its result. The second press wins, because a hand that rests on the screen would otherwise keep the pen from working. So a finger no longer moves the view while a pen drags.

Two gestures differ:

- **A connection being drawn** takes the press of any pointer as its second click. Between its two clicks it belongs to no pointer.
- **A pinch** belongs to its two fingers. A third finger does nothing, but when the browser takes any of the three away, the pinch ends.

**A gesture captures its pointer.** From then on the browser sends the moves and the release of that pointer to the diagram, also when the pointer is outside it. The browser can take the capture away, for example when the system takes the pointer for something else. The diagram then hears no release, and the gesture ends without its result.

`click` and `background` do not capture. When their release comes outside the diagram, the engine never hears it. So the next press of the same pointer forgets them, whatever its button.

### An end without a result

A gesture ends without its result, through `cancelGesture`:

- **by the host:** `setFrozen`, `setReadOnly`, `setMode`, and `cancel`. Both shells call `cancel` when an edit is refused and when the editing of a label begins. The classic shell also calls it for Escape, for the actions of its menu, and for most of its keys;
- **by the browser:** it takes the pointer or its capture away;
- **by the user:** a long press, a second finger that pinches, or a press of another pointer;
- **by a fault:** a move of the gesture that fails.

After it, no gesture is under way. `cancelGesture` also puts back what lies outside the variable: the scene, the cursor, and the tap and the long press that the press could have become. Two things stay. What the press selected stays selected; only a pinch undoes that. And the viewport stays where a finger's move of the view, or a pinch, took it.

The line of a connection also ends when the host's new scene lacks what it started from.

## The pinch

When the scale changes, the browser works out every label again. In a large view that takes longer than a frame. So in a view of 110 objects or more, a pinch moves and scales the drawing as a picture, and sets the viewport only now and then. In a smaller view it sets the viewport in every frame.

The numbers are constants in `packages/diagram/src/touch.ts`, and the [measurements](../measurements/iteration23-touch-gestures.md) give the reasons. In a large view, a pinch goes between two states:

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
| **Set** | the drawing as worked out for the viewport of the pinch: sharp | the fingers move on, by more than the small moves that a finger held still reports: 1 pixel, or 1% of the scale. When the picture would not cover the screen, the viewport is set at once and the pinch stays in Set |
| **Shown** | the last drawing, moved and scaled as a picture: the labels a little blurred | the fingers rest for 100 ms; 300 ms passed since the picture began to move; the picture no longer covers the screen; a scroll, or a call of the host that changes the viewport. Each of these sets the viewport |

- **The picture is larger than the screen.** From the first time in Shown until the pinch ends, the drawing reaches half the screen beyond it on every side (`layer`). So the picture still covers the screen at half the scale.
- **The pinch ends** when one of its fingers lifts, when the host turns the pinch off, or as any gesture ends without its result. The viewport stays where the pinch took it, and the stage and the host's element are as they were before. A finger that is still down is spent.
- **What the first finger began** ends without its result when the second one presses, and what it selected is undone.

## What always holds

Each rule names tests that fail when it is broken. That was tried for every rule when this was written: the rule was broken in one line, and only the tests named with it were run. The files are in `packages/diagram/test/`. Some of those one-line changes are kept as a list that `pnpm mutants` runs again, those whose name begins with `gesture-`, `moves-first-`, or `viewport-` ([testing.md](../testing.md)).

| Rule | Test |
| --- | --- |
| A press begins one gesture, which captures its pointer, and its release gives one result | `one-gesture.test.ts`, "a press begins one gesture" |
| A click whose release never came is forgotten at the next press of its pointer | `one-gesture.test.ts`, "without its release" |
| An end without a result leaves nothing but the selection, and the viewport where the gesture took it: no change, no feedback, no cursor, no tap, and nothing for the moves and the release that follow | `one-gesture.test.ts`, "leaves nothing of a gesture": each gesture with each call of the host and with the loss of its pointer, and a long press; `dom.test.ts`, "without its result when the capture is lost" |
| A gesture is one pointer's, and another pointer's press ends it | `one-gesture.test.ts`, "a gesture and another pointer" |
| The waiting moves come before every other event that the engine listens to, but a pointer that leaves the drawing and the three that only let go of the space bar, and before every call that changes the diagram | `one-gesture.test.ts`, "the pointer moves that wait for their frame come first" |
| A change is reported once, against the scene that the host knows, and a press that changed nothing reports none | `dom.test.ts`, "lets a drag go on with the scene it started on" and "reports nothing for a click on a resize handle"; `one-gesture.test.ts`, "starts a drag from the scene without what the drag of another pointer showed" |
| A scene from the host waits while a gesture or the arrow keys change the scene, `onGesture` says so, and an older scene never takes the place of a newer one | `dom.test.ts`, "a scene from outside during a gesture", "reports when a gesture that can change the scene begins and ends", and "holds the scene and the gesture through a cancel, a freeze, or a change of mode" |
| The arrow keys move nothing during a gesture that changes the scene | `dom.test.ts`, "takes no move by the keys during" |
| The line of a connection follows its start in a scene from the host, and ends without it | `one-gesture.test.ts`, "a gesture and a scene from outside"; `dom.test.ts`, "goes on drawing over a scene from outside" and "ends without a change once its connection is gone"; `touch.test.ts`, "ends a press on the connect handle without a report when its source goes" |
| Read-only, nothing changes the scene, with any tool and any key | `dom.test.ts`, "the own engine, read-only with the selection tool" |
| A frame takes all moves together, and the same place builds no new scene | `frames.test.ts`, "the pointer moves of a drag" and "the same snapped place" |
| What did not change keeps its node | `dom.test.ts`, "the DOM of the own engine"; `frames.test.ts`, "the handles of the selection" |
| A pinch sets and shows the viewport as "The pinch" says, and leaves the host's element as it was | `frames.test.ts`, "the moves of a pinch"; `viewport-presenter.test.ts`, "a pinch that shows its viewport as a picture"; `touch.test.ts`, "ends a pinch when the browser takes one of its fingers or a third one away" |
| A drag of the mouse moves the view with the button, the key, and from the place that "The gestures" names, and with no other | `viewport-presenter.test.ts`, "the mouse"; `dom.test.ts`, "moves its view with the space bar held from an object, its handle, and a connection" and "leaves a finger's drag of a viewer as it is with the space bar held" |
| With the space bar held, a press and a double click do nothing else, also in what a shell does with them itself | `dom.test.ts`, "never zooms on a double click with the space bar held either, and opens nothing" and "tells the host page whether the space bar is held"; `apps/web/test/viewTakesKeys.test.tsx`, "the Format Painter of the classic shell and a press that moves the view" and "says where a paste goes, but not with the space bar held" |
| A scroll moves and zooms the view as "A scroll" says, once, and the page not at all | `viewport-presenter.test.ts`, "a scroll", "a scroll over what the host page shows over the drawing", and "a pinch on a trackpad that comes as events of its own" |
| What a pointer drags stays under it while the view scrolls, and a pointer that is gone has no place | `frames.test.ts`, "a scroll of the view under a pointer" |
| The host hears of every new viewport on the screen once. When one is set, the grid is first drawn again for its place and its scale, and the handles for its scale | `viewport-presenter.test.ts`, "what the host hears of the viewport" and "what is drawn again for the viewport"; `frames.test.ts`, "keep the grid on the drawing"; `dom.test.ts`, "shows the grid when it is visible" |
| The lines that a gesture draws are as wide in pixels at every scale, and a press or a drag has to come as many pixels close. The line of a connection is the exception: it is taken within 4 units of the model, or by a finger or pen with large targets within 12 pixels where that is more | `scale.test.ts` |
| What the rules for connections decide follows them where the pointer rests: the connect handle, the cursor, and the line of a gesture | `touch.test.ts`, "shows the connect handle of what is selected once the rules let it, and takes it away" and "goes on with a long press when the rules change meanwhile"; `frames.test.ts`, "a change of the rules of connections under a pointer that rests" |
| Of handles that overlap, a press takes the nearest, and the cursor shows which | `touch.test.ts`, "the nearest handle" |
| A move that fails ends its gesture, and its error is reported | `frames.test.ts`, "ends a gesture whose move fails without its result" and "reports a move that fails" |
| `destroy` leaves no listener, no wait, and no element | `dom.test.ts`, "its host no longer once it is destroyed" and "reports the moves by the keys when it is destroyed"; `touch.test.ts`, "forgets the long press of a finger that is gone, or of a diagram that is"; `frames.test.ts`, "end with the host as it was when" and "drops the waiting moves when it is destroyed"; `viewport-presenter.test.ts`, "changes nothing of a diagram that is destroyed, nor does a scroll or a trackpad" |
| Two diagrams on one page do not mix up their parts: the names by which a drawing refers to a part of itself (SVG IDs) are its own | `dom.test.ts`, "the SVG IDs of a diagram" |

What a figure and a view look like is not the engine's. The notation draws them, and its frozen drawings guard them ([testing.md](../testing.md)).

## The split

`mountDiagram` is cut into four parts, one after another, under issue #317. **The first is done: the viewport presenter.** The other three are the plan, not the present state. `mountDiagram` had about 2,400 lines, comments included, and has about 2,100 now.

| Part | Takes with it | Needs from the others |
| --- | --- | --- |
| **The viewport presenter** (done) shows the right part of the view | the viewport, set and shown; the stage, and how far the drawing reaches beyond the screen; d3-zoom; from a point of the screen to the model and back; a scroll; for a pinch, whether its viewport is set or shown as a picture, and its waits; the host's `fit`, `zoomTo`, `panTo`, and `reveal` | how many objects the scene has; the extent of the scene, for `fit`, and the bounds of a component, for `reveal`; whether a press of the mouse may move the view |
| **The renderer** draws | the layers; the nodes and handles that are kept; the grid; the drawing of the feedback | the scene, the selection, and what the gesture shows; the scale, for the handles; the place of the viewport and how far the drawing reaches, for the grid |
| **The touch recogniser** says what fingers and pens mean | which fingers are down, where, and whether they are spent; the tap, the double tap, and the long press | what lies under the finger; and of the gesture: that it started, that it was cancelled, and whether it is the connect handle's. Each of these means no tap or no long press |
| **The gesture controller** decides what happens | the gesture and its table; the scene, with the bounds of a component in it (`boundsOf`), and the selection; the scene that waits; the waiting moves; the arrow keys and the space bar; the cursor; what lies under a point | all three; from the renderer also where it drew the connect handle: a press goes by the handle that the user sees, also when the host's rules changed after it was drawn |

- **What the host set stays with `mountDiagram`,** which gives it to the parts that read it. The tool, for example, decides for the renderer whether the connect handle shows, for the recogniser whether a long press exists, and for the controller what a press begins. What the user may do, the touch options, the grid, and the rules for connections are read by more than one part too.
- **The pinch is shared by three.** It is a gesture, so the controller holds it and ends it, and undoes what the first finger selected. The recogniser says which two fingers pinch and where they are. The presenter works out the viewport from them, and sets it or shows it: this part is done.
- **Who calls whom** in the end: the controller calls the presenter and the renderer. The presenter's `redraw` reaches the renderer through `mountDiagram`, as it reaches the functions that draw today ("The parts"). The recogniser reports to the controller.
- **The order** is that of the table. The presenter had the fewest ties to the rest, and the controller is what is left in the end. `mountDiagram` puts the four together and answers the host.
- **No step changes behaviour.** The tests above use the engine from the outside, so they stay as they are. A moved part that no test guards gets its test first, and that test passes before the move.

## Limits

- **There is no index for what lies under the pointer.** Every press, every move without a gesture, and every frame of a drag or of a connection's line looks through the whole scene. `rbush` is the index that [technology-choices.md](../technology-choices.md) §3 names, for when a measurement asks for it.
- **Undo is not the engine's.** It is in `packages/editing`, which the host uses.
- **Assistive technology, such as a screen reader, gets at most the texts of the labels.** The engine adds no roles and no names. So nothing tells what a label belongs to, what is selected, or what a line connects. The classic shell presents the whole drawing as one image with a name, and the touch shell does not.

## Changes

| Date | Change |
| --- | --- |
| 2026-10-10 | Accepted after the spike of iteration 6. In iteration 7 JointJS left the web app, and the workbench showed its views with the engine, read-only |
| 2026-10-14 | Iteration 11: selecting, moving, resizing, nesting, creating, and editing labels. A gesture goes on when the view is read again, and the new scene waits |
| 2026-10-15 | Iteration 12: drawing connections, the Magic Connector, bendpoints, and reconnecting |
| 2026-11-10 | A diagram can be frozen: after an edit whose outcome is not known, it takes no change until a read shows what is stored (#69) |
| 2026-11-11 | `onGesture`, by which the host waits with its reads during a gesture (#71) |
| 2026-11-23 | The touch gestures, as options of the host (#169, #171) |
| 2026-11-24 | The moves of a frame are taken together, the same place builds no scene, and handles move with their object (#74) |
| 2026-11-26 | What a read did not change keeps its node (#210), and a connection's new drawing is written into its node (#211) |
| 2026-11-30 | A pinch of a large view moves the drawing as a picture, sets the viewport while it goes on, and draws beyond the screen (#267, #271, #274, #276) |
| 2026-12-04 | A reader's diagram keeps the selection tool and changes nothing, and a double click never zooms (#300). A lost capture ends the gesture of a mouse or pen too, and a lost focus lets go of the space bar (#328) |
| 2026-12-10 | `onGesture` lasts until the keys rest (#448). From 2026-12-11 the keys move nothing during a gesture that changes the scene (#477) |
| 2026-12-25 | This description takes the place of the decision's first text. There is one gesture at most, in one variable, and it is one pointer's; the waiting moves come first by the way that events and calls come in (#317) |
| 2026-12-26 | The viewport presenter is a module of its own, the first part of the split (#317) |
| 2026-12-30 | A scroll moves the view, and zooms with Ctrl or Cmd, where the wheel zoomed until then. With the space bar held, a drag moves the view from anywhere, not only from an empty spot (#686) |
| 2027-01-02 | `rulesChanged`, by which what the rules for connections decide shows once the host has read them (#575) |
