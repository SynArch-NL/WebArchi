# Commit summary: iteration 12, router

## Scope

Workset 9 of iteration 12 makes the router of a view editable, and fans straight connections between the same ends as Archi does:

- Connection Router ▸ Manual or Manhattan in the context menu of a view;
- the Connection Router of a view in its Appearance tab;
- draw2d's FanRouter, rebuilt from its behaviour: straight connections between the same two ends spread out, in the order in which Archi's editor adds them.

Each router change is one `setConnectionRouter` (workset 3) with Archi's label "Connection Router".

## GUI slice

- **Screen intent:** the modeller switches a view between straight lines along bendpoints and Manhattan routing. Several connections between the same two elements stay apart, as in Archi.
- **Archi's behaviour** (Archi's own code, MIT; draw2d's routers and GEF's edit parts are EPL, and only their behaviour is rebuilt):
  - **the menu** (`AbstractDiagramEditorContextMenuProvider`, `GROUP_CONNECTIONS`): Connection Router ▸ comes after Position ▸ and before Properties, also without a selection.
    - It holds Manual and Manhattan as radio items (`ConnectionRouterAction`, `AS_RADIO_BUTTON`), the router of the view checked.
    - The shortest path router, which Archi no longer offers, is checked as Manual.
    - The edit is `ConnectionRouterTypeCommand`, "Connection Router". Choosing the router that the view has changes nothing.
  - **the properties** (`DiagramModelConnectionSection`, on the Appearance tab of a view, `plugin.xml`): "Connection Router:" with Manual and Manhattan, applied to every selected view.
  - **the fan** (`AbstractDiagramPart.setConnectionRouter`: a `FanRouter` before the `BendpointConnectionRouter`; under Manhattan only the `ManhattanConnectionRouter`).
    - **Who belongs to a fan:** the visible connections without bendpoints whose ends are the same two components, in either direction. A junction, a note, and a connection as an end count too. Hidden nested connections have no figure in Archi, and so no place.
    - **The bends:** the first stays straight. The others bend at the middle of their line, alternately to its left and its right as seen along the line running east or south, one separation of 10 further every two. That is up and down for a horizontal line, right and left for a vertical one. As in draw2d, the middle and the bend are whole numbers cut toward zero.
    - **The order** is the order in which GEF adds the figures to the connection layer (`AbstractGraphicalEditPart.refresh`). Every object comes after its children, with its source connections and then its target connections in its own order (`targetConnections`). A connection adds the connections attached to it once both its ends are there.
  - **the handles of a bent connection without bendpoints** (GEF's automatic bendpoints): a creation handle in the middle of every segment, each adding the first bendpoint, and no move handle.
- **Checked against Archi:** a new reference model, `packages/notation/test/fixtures/fan-router.archimate`, drawn by Archi 5.5's command line into `tests/gui/fixtures/archi-5.5/fan-router/`. It holds:
  - fans to the east, the south, the north, and the south-east;
  - fans at a junction, from a note, and to a connection;
  - a fan beside a connection with a bendpoint;
  - an object whose `targetConnections` list another order than its source's;
  - the same connections under Manhattan.

  Archi's image decided the sides and the order. The pixel comparison now covers its two views.
- **Contract matrix:** `setConnectionRouter` expects the version of the view as read. The engine keeps the view's own version beside its components' versions for this. A conflict answers 409, and the view is read again.

## Deviations from Archi

- **The order of a fan is the order of the view as read**, after every edit. Archi's FanRouter keeps its order for the session, and moves a connection to the end of its fan whenever the connection is routed again, so in Archi the order after edits depends on their history. A fresh opening in Archi gives WebArchi's order.
- **The connections are still painted in the view's order.** Archi paints them in the order of its connection layer, the order the fan uses.

## Main changes

- **`packages/notation`:**
  - `connectionLayerOrder`: GEF's order of the connection layer;
  - `layerOrder` of a `SceneConnection`, and `targetConnections` of the view input;
  - `fanBend` and `FAN_SEPARATION`;
  - the fan in `routeConnections`. With `only`, the other connections of a fan and what is attached to them are routed again.
- **`packages/diagram`:** `bendpointHandles` gives a bent connection without bendpoints GEF's automatic handles.
- **`apps/web`:**
  - `ContextMenu.tsx`: radio items (`menuitemradio`, a dot);
  - `viewMenu.ts`: Connection Router ▸;
  - `ViewEditor.tsx`: the menu's router, and `setConnectionRouter` with the view's version;
  - `PropertiesPanel.tsx`: the Appearance tab of a view with Connection Router;
  - `i18n/en.ts`: the labels.
- **`tests/gui`:** the pixel comparison takes the fan router's model, with Archi's two images. The README of the images and `docs/testing.md` name it.

## Tests

- **`packages/notation/test/scene.test.ts`:**
  - the fan router's model gives every fan the bends of Archi's image, and none under Manhattan;
  - a fan closes up when one of its connections gets bendpoints or is hidden;
  - a fan bends square to its new line when an end moves, and what is attached to it follows;
  - `fanBend` at the first place, at a connection without length, and with the cut toward zero;
  - GEF's order: a child before its parent, the target connections in the order of their object, and the connections of a connection once its ends are there.
- **`packages/diagram/test/interactions.test.ts`:** a bent connection without bendpoints has two creation handles that add the first bendpoint, and no move handle.
- **`apps/web/test`:**
  - `viewMenu.test.ts`: Connection Router ▸ before Properties, Manual or Manhattan checked;
  - `contextMenu.test.tsx`: a radio item with its dot;
  - `views.test.tsx`: Manhattan from the menu sends `setConnectionRouter` with the view's version, and Manual sends nothing; the menu lists of the selection and the background gain Connection Router ▸;
  - `mainTab.test.tsx`: the Appearance tab of a view sets the router.
- **`tests/gui/specs/connections.spec.ts`:**
  - Connection Router ▸ Manhattan takes the bendpoint handles away, and "Undo Connection Router" restores Manual;
  - the Appearance tab does the same;
  - a flow drawn beside Accept's trigger of Valuate bends with two creation handles and no move handle, and a drag of one makes its first bendpoint;
  - the export passes Archi's checker.

## Validation

- **Checks:** `pnpm check` passed in full: `pnpm test` (1508 tests in 125 files), `pnpm test:performance` (6 tests), and the generators, typecheck, lint, format, and dependency rules.
- **GUI:** the connections spec passed (8 flows) on the smoke stack rebuilt with this workset, on HealthyData `main` `a7c0f3a`.
- **Pixel comparison:** `pnpm compare:archi` passed for all views (`docs/measurements/iteration08-archi-images.md`).
- **Smoke tests:** not affected. `setConnectionRouter` has its smoke step since workset 3.
- **Preview:** rolled out with `pnpm stack:preview:update`, on HealthyData `main` `a7c0f3a`.

## Known limitations and follow-up

- **The order of a fan between an object and its child** follows GEF's order but has no image. With Archi's default ARM settings, Archi hides those connections.
- **Painting the connections in the layer's order** is left for later.
