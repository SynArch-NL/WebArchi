# The touch shell: plan for iteration 23

Status (2026-12-03): T1 to T11 are built (#169 to #179), but for T11's run of the touch flows in WebKit (#206). Modern UI, as the interface names the touch shell, is the shell that a browser starts in unless it remembers the classic one. What is left of the iteration is in the milestone [Iteration 23](https://github.com/SynArch-NL/WebArchi/milestone/8); the current design is [ADR-0020](adr/0020-touch-shell.md) with section 2 of this plan.

Written on 2026-11-22, on `main` at `479a452`, for issue [#83](https://github.com/SynArch-NL/WebArchi/issues/83). The user set the shell's purpose and answered the open questions on 2026-11-22, chose the next iteration for it, left the framework to the agent, and approved the agent's advice on the origin and the framework the same day (section 5, recorded in [ADR-0020](adr/0020-touch-shell.md)). Section 3 lists the iteration's issues, T1 to T11, in the milestone "Iteration 23".

## 0. Requirements (the user, 2026-11-22)

- **The view takes as much of the screen as possible.** Fewer menus and fewer places from which objects are created or dragged onto the view.
- **Actions come from context menus where possible.** A right click on the view offers to add an object, in a small popup that searches the model's existing objects and creates a new one from the same place. A double click on an empty spot should create an object directly.
- **Touch is the starting point,** on a phone, a tablet, and a PC. The phone is not the main target, but the shell must work effectively on it; that is one more reason to give the view the screen.
- **A small bar on top stays:** at least searching the existing views and creating a new one. Creating objects in the model without a view should be possible too. In every case, the number of buttons stays small.
- **The shell is a complete alternative to the current web interface, not a partial one:** every function of the current interface returns in it.
- **It stands beside the current interface,** with a live switch between the two.
- **On touch, only a selected object moves;** dragging an object that is not selected moves the view.
- **The magic connector asks for the target first, then for the relationship.**
- **The framework** is the agent's choice, as long as it fits the existing stack and this design.
- **The origin:** the web's own origin, with both shells in the one web app (the agent's advice A1, approved).
- **The place in the plan:** the next iteration.

## 1. What exists (verified on `main` `479a452`)

- **The web app** (`apps/web`): React 19, Vite, TanStack Query, i18next on `packages/texts`, and `dockview` for Archi's panel layout. Three hash routes (`routing.ts`): the library (`#/`), the workbench of a model (`#/models/<id>[/views/<viewId>]`), and the administration (`#/admin/users`). `App.tsx` loads the workbench and the administration lazily. The editing state of an open model (the command stack, the own versions, and the holds on reads of `packages/editing`) lives in `EditingProvider` (`apps/web/src/editing/EditingContext.tsx`), inside the workbench (`WorkbenchContext.tsx`), so it ends when the workbench ends. The session (`session/`), the access answers (`access/`), the read models (`api/queries.ts`), and the event stream of an open model (`api/modelEvents.ts`, [ADR-0019](adr/0019-model-event-streams.md)) are React modules of the web app.
- **The diagram engine** (`packages/diagram`) is framework-independent. It takes pointer events and sets `touch-action: none` on the canvas; the wheel zooms, the middle button or a drag with the space bar held pans, and `dblclick` edits a label or opens an object. It has no pinch, no pan with two fingers, no long press, and no double tap of its own, and its handles and hit areas have the size of a mouse.
- **The client side of editing** (`packages/editing`): the operations protocol of [ADR-0014](adr/0014-operations-api.md), the command stack, the own versions, the reads that wait for the user's own edits (`ViewReads`), the plans of the editor's gestures (ARM, drops from the tree, drawing connections, direct editing, order and position, copy and paste), the tree filter, the property rows, and the Validator's wording and the magic connector's operation.
- **`packages/core`** holds the relationship rules, the viewpoints, and Quick Add's entries and matching (`quickAddEntries`, `quickAddMatch`). **`packages/texts`** holds every visible text in English ([ADR-0013](adr/0013-ui-language.md)).
- **The app-api** offers every function of the web: the operations, the read models (the model tree, a view, a concept with its relations and its views, `search` with the criteria of Archi's filter, `find`), a view as an SVG image, the exchange routes, templates, grants, users, sessions, and the event stream. Every route declares its requirement ([ADR-0016](adr/0016-end-user-authentication-and-https.md)). The bearer session and the CORS setting for a shell on another origin exist; the touch shell, on the web's origin, needs neither.
- **What the classic shell still keeps in its own folders** that the touch shell needs too (the follow-ups of the second shell of 2026-10-28, the [ADR index](adr/README.md#other-decisions), "A second shell", and section 2.7): the magic connector's menus with their labels, the URL builders and remembered options of the exports and imports (`exchange/`), the template thumbnails and the PNG export drawn in the browser, the hints (`apps/web/src/generated/hints.ts`), and logic in its components, such as the clipboard, the tree's items, and Find/Replace.

## 2. Design

### 2.1 Principles

1. **The view is the screen.** One slim bar on top; nothing else stays on the screen. Panels, the palette, the tree, and the outline become sheets and menus that appear when asked for.
2. **Actions come where the user points.** Selecting shows a few actions at the selection; the full context menu comes with a long press, a right click, or `⋯`.
3. **Touch first, mouse and keyboard as accelerators.** Every target is at least 44 by 44 CSS pixels, nothing depends on hover, and every function is reached without a keyboard. The classic shell's keyboard shortcuts work in the touch shell too.
4. **One picker adds everything.** The same popup finds existing objects and creates new ones.
5. **What is used often is in front; the rest is behind `⋯`.**
6. **The same functions, another presentation.** Every function comes from the same app-api routes and the same packages as in the classic shell; the touch shell decides nothing that the classic shell does not decide (`AGENTS.md`, "Architecture boundaries").

### 2.2 The screen

```text
┌──────────────────────────────────────────┐
│ ☰  Archisurance › Layered View ▾   ↶  🔍  ⋯ │  the bar (44 px)
├──────────────────────────────────────────┤
│                                          │
│            ┌──────────┐ ⊕                │  ⊕: connect, or add a connected element
│            │ Customer │                  │
│            └──────────┘                  │
│       [Rename] [Style] [Details] [⋯]     │  the action bar of the selection
│                                          │
│                                  ⚠ 3  ⤢  │  the Validator's count, fit
└──────────────────────────────────────────┘
```

- **The bar:**
  - `☰` opens the library: the models, with new, import, and from a template.
  - The model's and the view's names open the view picker: a search over the views, the recent views, and `New view`; a view's own menu renames, duplicates, or deletes it, or shows its properties. As built, the picker reads the first 5,000 views, as many as one answer of the app-api's search holds, and a button at the end of the list reads the next 5,000, of all views or of a name typed, so that every view of a model is reached (#183, decision 19). While the list could not be read again, that button waits, as `New view` does (#596, [ADR-0016](adr/0016-end-user-authentication-and-https.md)). The list of all views is virtual: only the rows in sight, and a few beside them, are in the page, so that thousands of views scroll and filter on a phone (#280).
  - `↶` undoes. Redo is next to it on wider screens and in `⋯` on a phone; after each edit a short message offers "Undo". A small indicator shows that an edit is being saved, and short messages tell of a refused or conflicting edit, as the classic shell's messages do.
  - `🔍` opens the search over the whole model (section 2.6).
  - `+` creates an element without a view, and the folder button opens the folder view (section 2.6; #191).
  - `⋯` holds the rest: redo, Find/Replace, the Validator, the model's properties and managers, images, import and export, templates, access, the switch to the classic shell, the account, and the administration.
- **The canvas** fills the rest of the screen, under the safe areas of the device.
- **The action bar** shows three or four actions of the selection and `⋯`. On a phone it is docked at the bottom edge, in reach of the thumb; on wider screens it floats next to the selection and stays on the screen.
- **The details sheet** shows what is selected: its properties, documentation, relations, and the views it is in. On a phone it comes up from the bottom in three heights (the name and type, half, full); on a wide screen it is a panel on the right that collapses. As built, the sheet has those three heights below 1024 px: folded, its head alone; expanded, at most 60 % of the screen or 520 px; and full, all of the screen under the bar (#229). A swipe on its head drags it between them, settling on the nearest one or on the next one in a flick's direction (#226, #229). The head's button folds the sheet from either height and expands a folded one to expanded (decision 18). The relations and the views of a concept are read while their part of the sheet is in sight, and not for every selection or in a folded sheet (#307, decision 22).
- **What is typed in the sheet** and not entered applies when the user goes to something else, once and to the object that it was typed for (#571): at a press on the diagram, wherever it is and whether it taps, moves, or pinches (#663), at the other tab, when another view opens, and when the sheet closes. So does a colour that an open picker moved to. A field that goes by itself, as its object was deleted, sends nothing, and a notice says what was dropped (the user, 2026-12-28). It stays while a later read of the sheet gets no answer, as nothing can be changed in the sheet then: what was left there applies with the next answer when the stored value is still the one that it was typed over, and is dropped with the notice otherwise, or when the user goes on before the answer or presses back or Escape (#596, [ADR-0016](adr/0016-end-user-authentication-and-https.md)). The fields of several objects stay, with what is typed in them, when another tab deletes one, and so does the typing in an object's sheet when the view behind it is gone or gets a new ID. Escape gives a typing up, as back does (decision 20). The classic shell's Properties panel follows the same rule (`apps/web/src/model/leaving.ts`).
- **A name or a text that is edited in the view** is stored at each press outside its editor (#663, `apps/web/src/views/LabelEditor.tsx`), on the diagram, on the bar, or on the sheet, and the press then does what it always does: a tap selects, a double tap on another object edits that one, and one on a view reference opens its view. Escape and back give the text up. A text that is edited again at once begins with what was just stored.
- **A click** presses only the control that its press began on (#663, `apps/web/src/pressedClicks.ts`), of a finger, a pen, and a mouse, anywhere on the page and in both shells. What comes under it meanwhile, as the message with "Undo", the action bar, a menu, or a picker, is not pressed by that tap, nor by the second tap of a double tap in a view.
- **A new element's sheet, a new object's selection, and a new view** come by themselves once the object is stored and read, and only while the user did not go on to something else (#602, `apps/web/src/model/wentOn.ts`): to another object, to a spot beside every figure, or to another view, or into a field, a menu, or a sheet that they opened since, which they are in by then. A gesture in the view that opens a menu or a picker, or draws `⊕`, leaves the field that had the focus. A sheet that they closed is none of these. Otherwise the object is there, a new view in the view picker, and the sheet, the selection, and the view that the user chose stay.
- **Widths:** compact below 600 px (a phone upright), medium from 600 px (a phone on its side, a tablet), and expanded from 1024 px (a tablet on its side, a PC). Only the places of the action bar, the details sheet, and the picker change with the width; the functions do not.
- **Back** (decision 17, #220): a phone's back button or gesture, and a browser's back, first cancel what is under way on the screen, one thing per press, the topmost first, and only then leave the screen. What is under way is:
  - a dialog, a sheet, a picker, or a menu, which back closes as Escape or a tap outside it does;
  - a name being edited in place, which back cancels without storing it;
  - a text being typed in a field, whose typing back ends without applying it, as Escape does;
  - the details sheet where it covers the view, below 1024 px, which back folds.

  The selection and a gesture of the canvas are not. The overview of the views on a model without a view is that model's screen, which back leaves for the library and a view that opens, as by forward, closes; over a view, the view picker is a layer. While layers are open, the browser's history has one entry for them, with the address of the screen (`shells/backLayers.tsx`). Back from it cancels the topmost layer, and it comes again while others stay open. A screen opened from it, by a view chosen or a link, takes its place, so that back and forward move between the two screens. The classic shell keeps no such entry, and its back navigates as before.

### 2.3 Gestures

| Action | Touch | Mouse and keyboard |
| --- | --- | --- |
| Select | tap | click |
| Move the view | drag on an empty spot, or on an object that is not selected; or with two fingers | scroll, with two fingers on a trackpad or the wheel of a mouse, sideways with Shift; or drag from anywhere with the middle button or with the space bar held; as in the classic shell |
| Zoom | pinch | pinch on a trackpad, or the wheel with Ctrl or Cmd, as in the classic shell |
| Move an object | drag a selected object | drag |
| Resize | drag a handle of the selection | drag a handle |
| Add | double tap on an empty spot | double click on an empty spot, or Shift+A |
| Rename | double tap on an object | double click, or F2 |
| Context menu | long press, or `⋯` in the action bar | right click |
| Connect | drag `⊕` onto another object, or tap `⊕` | the same |
| Select several | `Select` in the context menu: then taps add and remove, and a drag on an empty spot draws a marquee | Ctrl or Shift and click, as in the classic shell, or a marquee on an empty spot |

- **Only a selected object moves on touch** (the user's decision): a drag that starts on an object that is not selected moves the view. No edit mode is needed, and moving the view on a phone does not move objects by accident. With a mouse, a press on an object selects it and a drag moves it, as in the classic shell.
- **A long press** is 500 ms without moving more than 10 px; **a double tap** is two taps within 300 ms and 30 px. Both are the agent's choices and may be tuned in the slice.
- **A pen** works as a finger.
- **The keys are the view's after a press on it** (#686), as in the classic shell: the space bar, F2, Delete, and the arrows. The press gives the view the focus. A field that had the focus applies its text first. The view has the keys again when Enter or Escape ends the editor of a label. The ring that shows where the focus is comes only when the user reached the view by a key: also a menu that was closed by a press gives the focus back without it.
- **A reader's view** is read-only in the engine, as the app-api's `access` on the model says (#300): nothing moves, resizes, or connects. A tap or a click selects one object, and a drag on an empty spot moves the view, with a finger and with the mouse, as does a scroll. With the space bar held, the mouse moves the view from anywhere and selects nothing, as for an editor (#686). The middle button adds nothing to that. A double tap or double click opens the view of a view reference and renames nothing; on an empty spot, where an editor gets the picker, it gives the reader's message. A double click never zooms, for a reader or an editor: the zoom has the pinch, the wheel with Ctrl or Cmd, and `Zoom` in the canvas's menu.

### 2.4 The picker

The picker adds objects to the view. It opens from a double tap or double click on an empty spot, `Add…` in the context menu of the canvas, Shift+A, and the `⊕` of a selected object.

```text
┌ Add to view ─────────────────────────────┐
│ 🔍 crm                         [All ▾]   │  the layer chosen; ▾ lists every layer
│ In this model                            │
│  ▣ CRM System    Application Component ✓ │  ✓: already in this view
│  ▣ CRM Service   Application Service     │
│ New                                      │
│  + "crm" as Application Component        │
│  + "crm" as Application Service          │
│  + "crm" as Business Actor            ⌄  │
│  + Note · Group · Junction · Legend      │
└──────────────────────────────────────────┘
```

- **The layer** is chosen beside the search field, in a list of every layer in its colour, Relations, and Views (#227, the user's choice on 2026-11-26, which replaced a row of chips that a phone could show only in part).
- **"In this model"** filters the model tree that the shell already holds, with the tree filter of `packages/editing`, so typing makes no request. It lists the elements, and on request the relationships and the views, as the tree can drop all three. Choosing an element adds a reference to it where the picker was opened, with its connections to what the view holds, as a drop from the tree does (`tree-drop.ts`); "Add without connections" in the result's menu is the drop with Ctrl. A relationship brings its ends, and a view becomes a reference to it, as their drops do. Past the 5,000 matches of one answer of the search, a row at their end reads the next ones, as in the view picker (#183). Within one answer and past it, a text finds the objects whose stored name holds it (#307, decision 21).
- **"New"** lists the types that the view's viewpoint allows, in the palette's order, as Quick Add does (`quickAddEntries`, `quickAddMatch`), the model's specializations, as the palette has them, and the view's own objects (Note, Group, Junction, Legend). Choosing one creates the element with the typed text as its name in one step. With an empty field, the types used last in this browser come first.
- **Placed in another object,** the new object is nested, and ARM asks for the relationship as in the classic shell.
- **From `⊕`, the target comes first, then the relationship** (the user's decision). The list holds only the elements and types for which the rules allow a relationship from the source. After the choice, the valid relationships appear as buttons with the magic connector's phrases, forward and in reverse ("Serves", "Served by"); when only one is valid, nothing is asked. From a note or a group, `⊕` draws a plain connection. When a relationship of that type already exists between the two, the choice of the classic shell's New Connection dialog follows (reuse it, or create a new one). Dragging `⊕` onto an object already in the view asks for the relationship only.
- **On a phone** the picker is a sheet of the full height with the keyboard open; on a wide screen it is a popover at the pointer, as Quick Add is now.

### 2.5 Context menus and the action bar

The action bar shows the first actions of the menu; `⋯`, a long press, or a right click shows all of them. The menus have the classic shell's entries, ordered by use.

| Target | Action bar | The rest of the menu |
| --- | --- | --- |
| Empty canvas | (none) | Add…, Paste, Paste Special, Select, Select All, Fit, Zoom, the view's properties, Show in Model, Find/Replace, Connection Router, Grid and snapping, Export View As Image, Copy As Image |
| Element | Rename, Style, Details | Add… (at a long press or right click, into the element), Connect, Cut, Copy, Delete from View, Delete from View (keep children), Delete from Model, Show in Model, Select Objects of Same Type, Generate View For…, Order, Default Size, Reset Image Aspect Ratio, Copy Style, Paste Style |
| Note, Group, Legend, view reference | Edit text or open, Style, Details | Cut, Copy, Delete from View, Delete from View (keep children), Show in Model (of a view reference, its view), Order, Default Size, Reset Image Aspect Ratio, Copy Style, Paste Style |
| Connection | Style, Details | Connect, Invert Connection Direction, Delete Bendpoints, Delete from View, Delete from Model, Show in Model |
| Several objects | Align, Style, Delete | Match Width, Match Height, Match Size, Default Size, Order, Cut, Copy, Delete from Model |

On touch, the menu is a list of large rows anchored at the finger, or a sheet on a phone; with a mouse, it is an ordinary context menu.

- **Style** is a tab of the details sheet beside `Details` (#175): `Style` in the action bar or a menu opens the sheet there, and each control applies to every selected component, as the classic shell's Appearance, Label, Figure, and Image tabs do. Copy Style and Paste Style take the Format Painter's place: Copy Style takes the style of one component, and Paste Style paints every selected component with it in one command.
- **Order…, Align…, Grid and Snapping…, and Connection Router…** open their entries as a menu of its own at the same point; the grid's settings and the router show which are chosen.
- **Paste and Paste Special…** in the canvas's menu paste where the menu was asked; Ctrl+V pastes where the view was pressed last, as in the classic shell. A reader's menus keep the reads: Copy, Copy As Image, Select Objects of Same Type, and the grid's settings.

### 2.6 The model without a view

- **`🔍` opens the search over the model:** a field with the filters of the classic shell's tree search (name, documentation, property values, types, specializations, views, match case, regular expressions), on the `search` route.
- **`+` in the bar creates an element** in its folder without a view, through the picker (#191).
- **The folder button in the bar opens the folder view** (#191): the model tree's folders, for what only folders do (new folder, rename, move, duplicate, and delete), with `New` for a folder or an element in the folder shown. What moves is dragged by its handle onto a folder of the list or of the path above it, or moved by `Move To…` in its menu at a long press or a right click, which browses the folders to the place where it goes. Dragged out of the folder view onto the view beside it, an element, a relationship, or a view is added there, as a drop from the classic shell's model tree adds it; without an open view, an element dropped beside it asks for a view generated for it (`Generate View For…`), and on a phone, where the folder view covers the view, the picker's "In this model", with its relations and views, and `Add to Current View` of an element's sheet stay the ways (#194).
- **Choosing a result opens its details sheet:** its properties (editable, as the classic shell's properties panel), its relations, and the views it is in, with "Add to current view", "Open view", "Generate View For…", and "Delete from Model" with the impact that the classic shell shows.

### 2.7 Every function of the classic shell

The touch shell is complete when every row has its place (the user's requirement). The last issue, T11, checks the list.

| Area | The classic shell | The touch shell | Issue |
| --- | --- | --- | --- |
| Sign-in | The session check, the password, the mailed code, single sign-on with the password as the way around it, the messages on return, an ended session that keeps the route, the forced password change | The same screen for both shells, checked on a phone | T10 |
| Account | The user menu: the way of signing in, Users… for admins, Change or Set Password, Sign Out Everywhere, Sign Out | `⋯` → the account | T10 |
| Library | The list of models with the role; Open | `☰` | T2 |
| Library | New Empty Model, New Model From Template, Import file… with the import report and its problems, Export per model, Delete, Access…, Give Myself Access, the notices after losing a model | The library (`☰`): `+` in its bar, and a model's own `⋯` | T9, T10 |
| Library | The system status of the app-api and HealthyData | `☰`, below the list | T9 |
| Workbench | Undo and Redo with the command's name, "Saving…", the messages of refused and conflicting edits, a reader's message | `↶`, redo, the bar's indicator, short messages | T2, T3 |
| Workbench | The docked panels, their rearranging, Reset layout | None: sheets and menus instead (section 2.1); the touch shell has no layout to reset | – |
| Workbench | Several views open as tabs | One view at a time; the view picker's recent views switch between them | T2 |
| Workbench | A link to a view opens it; losing access sends back to the library; the reader's workbench | The same routes and behaviour | T2 |
| Model tree | The folders, concepts in italics when no view uses them, greyed outside the view's viewpoint | `🔍` → `Browse`, with the same marks | T5 |
| Model tree | Select, open a view, Link to Editor | Open from `Browse` or the view picker; Show in Model instead of the link | T2, T5 |
| Model tree | The search filter with its options (name, documentation, property values and keys, specializations, types, views, all folders, match case, regular expressions) | `🔍` | T5 |
| Model tree | New ▸: a folder, an ArchiMate view, a sketch view, the layer's element types and specializations | New folder in `Browse`; `New element`; `New view` in the view picker | T5, T6 |
| Model tree | Cut and Paste into a folder, a drag onto a folder, Delete with what it takes along, Duplicate, Rename, Expand and Collapse all | `Browse` and the details sheet | T5 |
| Model tree | A drag into a view, with Ctrl without the element's connections, and ARM | The picker's "In this model", and "Add without connections" in a result's menu | T3 |
| Model tree | Generate View For…, Validate Model, Find/Replace, the managers, Import ▸, Export ▸, Save As Template, Properties | The details sheet and `⋯` | T5, T8, T9 |
| Properties | Model: name, purpose, properties; ARM settings; default colours and figures per class | `⋯` → the model's properties | T5, T8 |
| Properties | Folder: name, documentation, properties, the label expression of its contents | The details sheet | T5 |
| Properties | Concept: name, documentation in Markdown, specialization with its manager, access type, directed, strength, junction type; properties; model relations and the views it is in | The details sheet | T2 (read), T5 |
| Properties | View: name, documentation, viewpoint, properties, connection router | The view's properties | T6 |
| Properties | A component's appearance (fill, gradient, opacity, border, line colour, width, opacity, and style, icon colour, text alignment and position, font, a connection's label and arrows, a junction's arrowheads), label expression, alternate figure, image (icon, source, choice, removal, position), legend settings, a note's content | `Style`, the details sheet | T6, T7 |
| Properties | The table of properties: new, new multiple, remove, manage, rename and reorder rows, sort, suggestions, links | The details sheet | T5 |
| View editor | Zoom in, out, 100 %, fit; the wheel with Ctrl or Cmd | Pinch, the wheel with Ctrl or Cmd, `⤢`, Zoom in the canvas's menu | T1, T2 |
| View editor | The palette: Select, Marquee, Format Painter; the relationship types, Junction, Magic Connector; Note, Group, Legend, Connection; specializations; the layers' elements | The picker, `⊕`, `Select`, Copy Style and Paste Style | T3, T4, T6, T7 |
| View editor | Creating by a tool with a click or a drawn size, then renaming in place; Quick Add | The picker, then renaming in place; the handles for the size | T3 |
| View editor | Selecting, adding to it with Ctrl or Shift, the primary selection, the marquee, Select All, the view itself in Properties | Tap, `Select`, Select All, a tap on an empty spot for the view's details | T2, T3 |
| View editor | Moving the selection with its children, resizing, the grid, the guides, nudging by the arrows, panning by space or the middle button | A drag of the selection, the handles, the arrows with a keyboard, the gestures of section 2.3 | T1, T3 |
| View editor | Renaming in place; a double click that opens a view reference or the properties | A double tap; `Details`; a view reference's `Open` | T3, T6 |
| View editor | Relationships by a tool, valid targets highlighted, the New Connection choice; the magic connector both ways, with Ctrl for elements first | `⊕`, the target first (section 2.4) | T4 |
| View editor | Bendpoints added, moved, removed, without snapping by Alt; reconnecting an end with the warning | Handles on a selected connection | T4 |
| View editor | ARM when nesting, for one or several children, the hidden relationships' connections | The same dialog as a sheet | T3 |
| View editor | Cut, Copy, Paste at the pressed point, Paste Special, Copy As Image | The menus | T7 |
| View editor | Delete from View, keeping the children, Delete from Model, Delete Bendpoints, Invert Connection Direction | The menus | T3, T4 |
| View editor | Select in Model Tree, Select Objects of Same Type, Generate View For… | Show in Model, the menus | T5, T7 |
| View editor | Order, Snap to Grid, Grid Visible, Snap to Alignment Guides, Align, Match, Default Size, Reset Image Aspect Ratio, Connection Router | The menus | T6, T7 |
| View editor | Export as SVG or PNG at 100 % or 200 % | Export View As Image | T6 |
| View editor | The Outline: the view in small, panning by its rectangle | Pinch and `⤢` | T2 |
| Find/Replace | Find, Find All, Replace, Replace All, the history, direction, case, whole word, folders, relations | `⋯` → Find/Replace, on the view or the model | T8 |
| Generate View | The name, the viewpoints that allow the elements, all connections | From the details sheet and the menus | T5 |
| Validator | Validate, the issues by category with their columns and sorting, the explanation, Reveal Object, the rules to check, the state of the last run | The count on the canvas, the sheet of issues, the explanation in it; both tell when the model changed since the last run, by the same rule as the classic panel (`apps/web/src/model/validation.ts`, #307) | T8 |
| Hints | The hint of the selected class or viewpoint, or of an issue | "About this type" in the details sheet; the explanation in the Validator's sheet | T8 |
| Managers | The Properties Manager: rename and delete keys, the use count | `⋯` and the details sheet | T8 |
| Managers | The Specializations Manager: new, rename, restrict to a type, delete, image | `⋯` and the details sheet | T8 |
| Images | The gallery of this model's and other models' images, an image from a file, deleting an unused image, dropping a file on the preview | The image choice of `Style` and the managers; a file chosen by the device's picker | T7, T8 |
| Exchange | The Open Exchange export with its options and metadata, the CSV export with its options | A model's `⋯` in the library (`☰`), and the open model's `⋯` | T9 |
| Exchange | Another model into the model, with its options and the status log; CSV into the model | The open model's `⋯` | T9 |
| Templates | New from a template in the gallery, from a file, Manage (add, remove, rename, describe, download), Save As Template with thumbnails | `+` in the library's bar, and the open model's `⋯` | T9 |
| Access | The grants of a model: change a role, remove one, give one to a found user; the last owner kept | A model's `⋯` in the library (`☰`), and the open model's `⋯` | T10 |
| Administration | The users with deleted ones shown on request, New User with its password choices, Clean Up Grants, Edit, Identities, End Sessions, and for every user but oneself Set Password (#561) and Delete with the takeover, the sign-in attempts to link; the current password for another address or a linked identity of one's own (#600) | `⋯` → Users, for admins | T10 |
| Live updates | Another tab's or user's edits read through the event stream, a reconnecting stream, reads on a return to the window, a view frozen while its outcome is unknown, a deleted view closed | The same, shared | T2 |
| Keyboard | The classic shell's shortcuts | The same, where the function exists, with each function's issue | T2 to T10 |
| Theme | Light and dark from the system | The same | T2 |

**The check of T11** ([#179](https://github.com/SynArch-NL/WebArchi/issues/179)). Each row above has a GUI flow in the touch projects (`tests/gui/specs/touch-shell*.spec.ts`), named here without its folder. Where a function of a row has no flow of its own, the reason is given: the touch shell's unit test that covers it (`apps/web/test/`), or the shared code that a classic flow covers.

| Row | Checked by |
| --- | --- |
| Sign-in | `touch-shell-account`: the password, the mailed code that verifies the address, and the forced change. Single sign-on, the messages on return, and an ended session that keeps the route are the same screen and code in both shells, covered by `sso.spec.ts` and `session.spec.ts`. |
| Account | `touch-shell-account`: the user's name, Users…, Change Password…, and Sign Out. The rest of the entries by `touchAccount.test.tsx`. |
| Library: the list, Open | `touch-shell`, `touch-shell-library` |
| Library: new, templates, import, export, delete, access | `touch-shell-library`, and Access… in `touch-shell-account`. Give Myself Access, the import's report, and the notices after losing a model by `touchAccount.test.tsx`, `touchLibrary.test.tsx`, and `touchShell.test.tsx`: a model without a grant and a lost grant need a second user's session. |
| Library: the system status | `touch-shell-library` |
| Workbench: undo, redo, "Saving…", messages | `touch-shell-edits` (undo and redo). "Saving…" and the messages of a refused or conflicting edit come from the shared editing state, which `quick-edits.spec.ts` covers; a reader's message by `touchMenus.test.tsx` and `touchEdits.test.tsx`. |
| Workbench: the docked panels | None: the touch shell has sheets and menus instead (section 2.1). |
| Workbench: several views | `touch-shell` (a view from the picker); the recent views by `touchShell.test.tsx`. |
| Workbench: links, lost access, a reader | Every flow opens its view by its link. A lost grant and the reader's view by `touchShell.test.tsx` and the reader cases of the touch unit tests. |
| Model tree: the folders and their marks | `touch-shell-model` (the folder view). The italics of a concept that no view shows come from the shared tree items (`tree.test.tsx`). The grey of a concept outside the open view's viewpoint, which the folder view lacked until this check, by `touchMenus.test.tsx`. |
| Model tree: select, open a view, Link to Editor | `touch-shell`, `touch-shell-menus` (Show in Model). |
| Model tree: the search | `touch-shell-model` (by documentation); the filters by `touchModel.test.tsx`. |
| Model tree: New ▸ | `touch-shell-model` (a folder, an element), `touch-shell-views` (a view with its viewpoint). |
| Model tree: move, delete, duplicate, rename | `touch-shell-model` (a drag onto a folder, Move To…, a rename), `touch-shell-views` (a view renamed and deleted). Duplicate by `touchModel.test.tsx` and `touchViews.test.tsx`. Expand and Collapse all: none, as the folder view shows one folder at a time. |
| Model tree: into a view, with ARM | `touch-shell-model` (a drag out of the folder view), `touch-shell-edits` (the picker's elements of the model, and ARM). |
| Model tree: the model's tools | `touch-shell-model` (Generate View For…), `touch-shell-tools`, `touch-shell-library`. |
| Properties: the model | `touch-shell-tools` (a default colour); the ARM settings by `touchTools.test.tsx`. |
| Properties: a folder | `touch-shell-model` (a rename in its sheet). |
| Properties: a concept | `touch-shell-model` (its properties), `touch-shell` (read). The Markdown preview by `touchModel.test.tsx`. |
| Properties: a view | `touch-shell-views` (its viewpoint); the rest by `touchViews.test.tsx`. |
| Properties: a component's appearance | `touch-shell-style` (a fill colour); the other fields by `touchStyle.test.tsx`. |
| Properties: the table of properties | `touch-shell-model` (new rows), `touch-shell-tools` (the Properties Manager); the rest of the table by `touchModel.test.tsx`. |
| View editor: zoom | `touch-shell` (a pinch), `touch-shell-menus` (Zoom…), `touch.spec.ts` (the engine's pinch); `⤢` by `touch-shell`, as the wheel with Ctrl and the moves of the view by the space bar and a scroll. |
| View editor: the palette | `touch-shell-edits`, `touch-shell-connect`, `touch-shell-views` (notes, groups, legends, references), `touch-shell-style` (Copy and Paste Style). A junction is the picker's last type, as the classic palette's (`newEntries.test.ts`). |
| View editor: creating, renaming | `touch-shell-edits` |
| View editor: selecting | `touch-shell` (a tap), `touch-shell-edits` (Select Several); Select All and the view's details by `touchEdits.test.tsx`. |
| View editor: moving, resizing, nudging | `touch-shell-edits` (a move and a resize). The arrows nudge through the engine, as in the classic shell (`views.test.tsx`); a reader's arrows by `touchMenus.test.tsx`. |
| View editor: renaming in place, opening a reference | `touch-shell-edits`, `touch-shell-views` |
| View editor: relationships | `touch-shell-connect` |
| View editor: bendpoints, reconnecting | `touch-shell-connect` (a bendpoint added, moved, and deleted); reconnecting an end by the engine's `touch.test.ts`. |
| View editor: ARM when nesting | `touch-shell-edits`; its question over an open sheet by `touch-shell-questions`. |
| View editor: the clipboard | `touch-shell-style` (Copy and Paste); Paste Special and Copy As Image by `touchStyle.test.tsx`. |
| View editor: the deletes, Invert | `touch-shell-edits` (Delete from View and from Model), `touch-shell-menus` (keeping the children), `touch-shell-connect` (Delete Bendpoints). Invert Connection Direction is the shared connection edit of `connections.spec.ts` in the connection's menu. |
| View editor: Show in Model, Same Type, Generate View | `touch-shell-menus`; Select Objects of Same Type by `touchEdits.test.tsx`. |
| View editor: arrangement and the grid | `touch-shell-style` (Align, Order, the grid, the router); Match and Default Size by `touchStyle.test.tsx`; Reset Image Aspect Ratio is the shared arrangement, which `formatting.spec.ts` covers. |
| View editor: the image of a view | `touch-shell-views` |
| View editor: the Outline | `touch-shell` (a pinch and a move of the view). |
| Find/Replace | `touch-shell-tools`; in a view by `touchMenus.test.tsx` and `touchTools.test.tsx`. |
| Generate View | `touch-shell-model`, `touch-shell-menus` |
| Validator | `touch-shell-tools` |
| Hints | `touch-shell-tools` |
| Managers: properties | `touch-shell-tools` |
| Managers: specializations | `touch-shell-tools` |
| Images | `touch-shell-tools` (the gallery, with an image from a file). The gallery of `Style` is the same shared chooser, which `images.spec.ts` covers. |
| Exchange: exports | `touch-shell-library` |
| Exchange: imports | `touch-shell-library` |
| Templates | `touch-shell-library` (Save As Template…, and a model from the template); the manager by `touchLibrary.test.tsx`. |
| Access | `touch-shell-account` |
| Administration | `touch-shell-account` (New User…, Edit…, the own address); the other actions by `touchAccount.test.tsx`, and the current password by `ownAccountConfirmed.test.tsx`. |
| Live updates | The open model's event stream is the shared one above both shells (`OpenModel`), which `live-updates.spec.ts` covers; the stream kept at a switch by `touchShell.test.tsx`. |
| Keyboard | The keys of each function in its unit tests: `touchEdits.test.tsx`, `touchStyle.test.tsx`, `touchMenus.test.tsx`, `touchTools.test.tsx`. |
| Theme | The touch shell's styles take the web app's colour variables of the light and the dark scheme; the canvas of a view is white in both shells, as the drawing of a view is Archi's, and so are the pictures of the figures to choose from and the image of an object (#655). |

### 2.8 Two shells in one web app (A1)

- **The origin:** the touch shell is served by the web's nginx on the web's origin, as part of the same build. It shares the session cookie (`HttpOnly`, `SameSite=Strict`, [ADR-0016](adr/0016-end-user-authentication-and-https.md)), so one sign-in serves both shells, no script holds a token, and the app-api's check of `Origin` holds as it does. No DNS name, certificate, port, or proxy rule is added, and the app-api's CORS setting stays empty.
- **The layout:** the touch shell is `apps/web/src/touch/`. The classic shell stays where it is. What both use is shared: the session, the access answers, the read models, the event stream, the editing state, the routes, the texts, and the downloads. Logic that the touch shell needs and that lives in a classic component moves to a shared module, or to `packages/editing` when it is framework-independent, in the issue that first needs it, without a change of behaviour.
- **The boundary:** rules of dependency-cruiser keep `src/touch/` from importing the classic shell's own screens (`workbench/`, `library/`, `admin/`) and the classic shell from importing `src/touch/`. The other folders, such as `api/`, `session/` with the sign-in and the forced password change, `dialog/`, `access/`, `exchange/`, and `templates/`, are shared, or are split into shared logic and each shell's own presentation by the issue that first needs them. Each shell loads lazily, so a browser downloads only the shell it shows; `dockview` and `headless-tree` stay with the classic shell.
- **The routes are the same** for both shells, so a link to a model or a view opens in whichever shell the browser shows.
- **A route that the touch shell does not have yet** opened in the classic shell, whichever shell the browser remembered, and the classic shell offered no switch on it: the administration until T10. Since T10 every route has both shells.
- **The switch:** `⋯` → `Classic interface` in the touch shell, and `Modern UI` in the classic shell's user menu (decision 15), which every screen of it has, the administration from T10 on. The switch keeps the route (the model and the view), the selection in the open view, the command stack of the open model (undo and redo), the read models already read, the event stream, and the session. For that, `EditingProvider` moves from the workbench to a provider per open model above both shells, and the selection is handed over on the switch. The classic shell's panel layout is kept per browser as it is now.
- **The first choice:** the shell is remembered per browser. Until T11, a browser started in the classic shell, and the switch named the touch shell as a preview; the plan had a browser whose only pointer is coarse start in the touch shell from T11 on. Since T11, the touch shell is named Modern UI in the interface (decision 15), and every browser that remembers no shell starts in it, whatever its pointer (decision 16). A switch to the classic shell is remembered from then on (`shells/shell.ts`).
- **The sign-in** comes before either shell and stays one screen for both; T10 checks it on a phone.

### 2.9 Touch in the diagram engine

The engine stays framework-independent and gets the gestures itself, so that both shells can have them:

- several pointers at once: a pinch zooms around the centre of the fingers, and two fingers move the view;
- the long press and the double tap of section 2.3, as events of the engine, beside `dblclick` for the mouse;
- large targets: handles drawn larger, and the corners only on a figure that is too small on the screen for eight handles; and by the type of pointer per gesture, on touch and pen, handles and hit areas of at least 44 CSS pixels, which reach inside an object no further than a mouse's handles do, so that a small figure can still be dragged, and a wider hit area for connections;
- the `⊕` handle of a selected element or connection, at a fixed size on the screen, with its drag and its tap as gestures of the engine;
- what a drag on an object that is not selected does, as an option of the shell: the touch shell moves the view, the classic shell keeps its behaviour.

Each is an option of the engine that a shell turns on. The touch shell turns on all of them. The classic shell turns on the pinch and the two fingers only, which take nothing away from its mouse gestures; its handles, hit areas, and the rest of its behaviour stay as they are.

### 2.10 Framework and dependencies

- **React 19, Vite, TypeScript, TanStack Query, and i18next on `packages/texts`,** as the web app has them: the shells share the data layer, the tests, and the build, which A1 needs.
- **React Aria Components** (Apache-2.0) for the touch shell's controls: its presses treat touch, mouse, pen, and keyboard alike, with a long press, and it gives accessible menus, popovers, dialogs, and the combo box of the picker, with the focus, the virtual keyboard, and scrolling handled on a phone. It is already the choice of [technology-choices.md](technology-choices.md) for accessible primitives; this is its first use. It is the only new dependency.
- **`@tanstack/react-virtual`,** already a dependency, for long lists: the picker, the search, and the folders.
- **The canvas** is `packages/diagram`, and editing goes through `packages/editing`, as in the classic shell.
- **Weighed and dropped:** Svelte 5 and SolidJS, lighter, but a second framework cannot share the data layer, so A1 and the live switch would not be possible; a native app (React Native, Capacitor), which is no web interface and not asked for.

### 2.11 Screens, keyboard, and accessibility

- The bar, the sheets, and the action bar keep out of the device's safe areas (`env(safe-area-inset-*)`), and a sheet with a field stays above the virtual keyboard (the Visual Viewport API).
- The canvas takes the browser's gestures (`touch-action: none`, `overscroll-behavior: none`), so a pinch on the view zooms the view and not the page; the rest of the page keeps the browser's zoom.
- Every control has a label and is reached by the keyboard; React Aria manages the focus of menus, sheets, and dialogs. Targets of 44 px meet WCAG 2.2's target size; the shell is built towards iteration 22's WCAG 2.2 AA.
- The texts are English ([ADR-0013](adr/0013-ui-language.md)); the touch shell's own texts go into `packages/texts` under `touch`.

### 2.12 Archi as the reference

The functions stay Archi's, as the classic shell implements them; the touch shell reuses that logic and ports nothing new. The presentation is rebuilt and improved for touch (`docs/archi-analysis.md`, §2: the workbench). Deliberate deviations from Archi, with their reasons:

- **No palette and no dockable panels:** the view gets the screen (the user's requirement); the picker, the menus, and the sheets take their functions.
- **The picker finds existing elements too,** where Archi's Quick Add (`NewElementHandler`) creates new elements only and existing ones come by a drag from the model tree: one place to add, without a tree on the screen.
- **The magic connector always asks for the target first, then for the relationship.** Archi's `MagicConnectionCreationTool` asks for the relationship first when the target is new, unless its preference puts the elements first (`MAGIC_CONNECTOR_POLARITY`) or Ctrl is held; the touch shell fixes the order with the elements first, which is the user's decision, as "what do I connect to" reads more naturally on touch, and one searchable list holds existing and new targets.
- **A double tap or double click on an empty spot opens the picker there:** a WebArchi addition, the user's requirement, with the picker as the way to create the object directly (decision 14).

### 2.13 Tests and measurements

- **Unit tests** (Vitest): the engine's gestures from sequences of pointer events (pinch, two fingers, long press, double tap, the drag rule, `⊕`); the picker's merge of existing elements and types; the switch and what it keeps; the dependency rules.
- **GUI tests** (Playwright, Chromium): the touch shell's flows in three projects, a phone, a tablet, and a PC with touch, with taps by touch and pinches and long presses through Chromium's touch input. The classic shell's suite stays as it is.
- **A WebKit run** of the touch shell's flows, as tablets and phones often run Safari.
- **A measurement** of a pinch, a move of the view, and a drag on the view of 500 objects with the CPU slowed down four times, against the budget of a frame (16 ms), after [#73](https://github.com/SynArch-NL/WebArchi/issues/73) and [#74](https://github.com/SynArch-NL/WebArchi/issues/74) of the performance plan.
- **The app-api** keeps its contracts; the integration smoke suite runs when a workset changes one (data-first, development agreements §4).
- **On real devices,** the user checks each pull request on the preview with a tablet and a phone.

## 3. Issues

One issue per step, one pull request each, in the milestone "Iteration 23"; a pull request holds one or more worksets, each a commit with its commit summary (`AGENTS.md`). Each leaves the classic shell as it is, but for what the issue names.

| # | Outcome | Contents | Issue |
| --- | --- | --- | --- |
| T1 | Touch in the diagram engine | The gestures of section 2.9 in `packages/diagram`, with unit tests from sequences of pointer events; the classic shell turns on the pinch and the two fingers; a GUI flow of a pinch in the classic shell | [#169](https://github.com/SynArch-NL/WebArchi/issues/169) |
| T2 | The touch shell views models beside the classic shell | The shared provider per open model and the hand-over of the selection; the dependency rules; the switch in both shells, with the classic shell first, and the administration kept in the classic shell; the bar, the library's list to open a model, the view picker, the canvas with the touch gestures and fit, the selection, the details sheet to read; readers, a lost grant, and the event stream as in the classic shell; React Aria Components; the GUI projects for a phone, a tablet, and a PC | [#170](https://github.com/SynArch-NL/WebArchi/issues/170) |
| T3 | Elements are added, moved, resized, renamed, and deleted | The picker of section 2.4 for elements, existing and new, with the specializations, without `⊕`; the double tap, the context menu, and Shift+A; the action bar; moving a selected object, the handles, renaming in place; Delete from View and from Model with the impact; undo and redo; nesting with ARM; selecting several, with the marquee | [#171](https://github.com/SynArch-NL/WebArchi/issues/171) |
| T4 | Relationships are drawn with `⊕` | `⊕` on elements and connections, the target first and then the relationship, the New Connection choice; the model's relationships in the picker; dragging `⊕` onto an object in the view; the connection's menu; bendpoints and reconnecting the ends by touch; the magic connector's menus and labels out of the classic component | [#172](https://github.com/SynArch-NL/WebArchi/issues/172) |
| T5 | The model is searched and edited without a view | The search of section 2.6 with the tree search's filters; `Browse` with the folders' actions; New element without a view; the details sheet editable as the classic properties panel, with the relations and the views of an element; Generate View For… | [#173](https://github.com/SynArch-NL/WebArchi/issues/173) |
| T6 | Views are created and managed | `New view` with its viewpoint, or a sketch view as the classic shell creates one, and renaming, duplicating, and deleting views from the view picker; the view's properties; Notes, Groups, Junctions, Legends, and view references, in the picker and with their own editing, and the model's views in the picker; Export View As Image | [#174](https://github.com/SynArch-NL/WebArchi/issues/174) |
| T7 | Objects are formatted, aligned, ordered, copied, and pasted | Style with every formatting section of the classic properties panel; Copy Style and Paste Style for the Format Painter; Align, Match Size, Default Size, and Order; grid and snapping; Select Objects of Same Type; Cut, Copy, Paste, and Paste Special, and Copy As Image | [#175](https://github.com/SynArch-NL/WebArchi/issues/175) |
| T8 | The model's tools | Find/Replace, the Validator with its count on the canvas, the hints as "About this type", the Properties Manager, the Specializations Manager, images, the model's properties with its appearance defaults and ARM settings | [#176](https://github.com/SynArch-NL/WebArchi/issues/176) |
| T9 | Models, exchange, and templates | The library complete: new, from a template, delete, and the import report; the imports and exports of `.archimate`, the Exchange Format, and CSV, with their options and the status log; Save As Template and the template manager | [#177](https://github.com/SynArch-NL/WebArchi/issues/177) |
| T10 | Access, the account, and the administration | Access… with the grants; the account (change the password, sign out, sign out everywhere); the administration of users, their identities and attempts, on its route in the touch shell with the switch offered there; the sign-in and the forced password change checked on a phone | [#178](https://github.com/SynArch-NL/WebArchi/issues/178) |
| T11 | Complete, and the first choice on touch | Every row of section 2.7 checked, with a GUI flow or a reason; the coarse pointer chooses the touch shell first (since decision 16: every browser that remembers no shell starts in Modern UI); the WebKit run; the measurement of section 2.13; the documents of section 7 | [#179](https://github.com/SynArch-NL/WebArchi/issues/179) |

Results:

- **T1** ([#169](https://github.com/SynArch-NL/WebArchi/issues/169)): the gestures of section 2.9 in `packages/diagram` as `TouchOptions`; the classic shell turns on the pinch (`commit-summary-iteration23-engine-touch.md`).
- **T2** ([#170](https://github.com/SynArch-NL/WebArchi/issues/170)): the open model above both shells, the switch with its handover, the touch shell's library, view picker, read-only view, and details sheet, and the three touch projects of the GUI tests (`commit-summary-iteration23-touch-viewer.md`).
- **T3** ([#171](https://github.com/SynArch-NL/WebArchi/issues/171)): the editing core of a view shared by both shells (`views/viewEdits.ts`), and on it the touch shell's picker for elements, the moves, resizes, renames, and deletes, undo and redo with the offer after an edit, ARM, the action bar and the menus, and selecting several (`commit-summary-iteration23-view-edits.md`, `commit-summary-iteration23-touch-edits.md`). `Add…` in an element's menu at a press puts a new element in it, the touch shell's way to nest one.
- **T4** ([#172](https://github.com/SynArch-NL/WebArchi/issues/172)): the connection edits of a view shared by both shells (`views/connectionEdits.ts`), and on them the touch shell's `⊕` with the target first (the picker of the targets that the rules allow, or a drag onto an object or connection), the relationship's question, Archi's New Connection question, the model's relationships in the picker, reconnecting, bendpoints, and the connection's menu (`commit-summary-iteration23-connection-edits.md`, `commit-summary-iteration23-touch-connect.md`). An element of the model that the view does not show comes with its object as one edit, which Archi's Magic Connector does not reach.
- **T5** ([#173](https://github.com/SynArch-NL/WebArchi/issues/173)): the model tree's and the properties panel's logic shared by both shells (`apps/web/src/model/`), and on it the touch shell's search over the model with the tree search's filters, `Browse` with `New` and the sheet of a folder or a view, `New Element` without a view, the sheet of an object with every field of the classic properties panel for elements, relationships, folders, and the model (from `⋯`), with its relations, views, Add to Current View, Open View, Generate View For…, Move To…, Duplicate, and Delete from Model (`commit-summary-iteration23-model-edits.md`, `commit-summary-iteration23-touch-model.md`). The managers of properties and specializations and the model's appearance defaults and ARM settings follow in T8, and a view's own properties in T6.
- **T6** ([#174](https://github.com/SynArch-NL/WebArchi/issues/174)): the views' export, properties, and component edits shared by both shells (`views/exportView.ts`, `views/componentEdits.ts`, `model/propertyEdits.ts`), and on them the touch shell's `New View` with its viewpoint, a view's sheet in the view picker that renames, duplicates, and deletes it, the view's properties (name, documentation, viewpoint, connection router, properties) in its sheet and in the details sheet, notes, groups, legends, and references to the model's views in the picker, the own fields of a note, a group, a legend, a view reference, and a plain connection, a view reference that opens its view, and Export View As Image in the menu of the empty canvas (`commit-summary-iteration23-view-logic.md`, `commit-summary-iteration23-touch-views.md`).
- **T9** ([#177](https://github.com/SynArch-NL/WebArchi/issues/177)): the library's imports, exports, and new models shared by both shells (`exchange/fileImport.ts`, `exchange/modelExports.ts`, `exchange/ImportReport.tsx`, `model/newModel.ts`), and on them the touch library's `+` (New Empty Model, New Model From Template… with the gallery and its manager, Import File… with the import report), a model's `⋯` (its exports, and Delete for an owner), and the system status below the list; the open model's `⋯` with Import Another Model…, Import CSV Data…, the exports, and Save As Template…; and a new model that opens at its first view with its name chosen in its sheet. The exchange and template dialogs are the shared ones of both shells (`commit-summary-iteration23-library-logic.md`, `commit-summary-iteration23-touch-library.md`).
- **T10** ([#178](https://github.com/SynArch-NL/WebArchi/issues/178)): the account's entries and the administration's state and dialogs shared by both shells (`session/account.tsx`, `users/`), and on them the account in `⋯` on every touch screen under the user's name (the way of signing in, Users… for an admin, the password, Sign Out Everywhere, Sign Out); Access… in a model's `⋯` in the library and in the open model's `⋯`, and Give Myself Access; the administration of users on its route in the touch shell, with the users as rows, `+` for New User…, `⋯` for the tombstones and Clean Up Grants, a user's `⋯` with its actions, and the sign-in attempts; the classic shell's switch offered on the administration too; and the sign-in's fields and buttons at touch size on a coarse pointer (`commit-summary-iteration23-account-logic.md`, `commit-summary-iteration23-touch-account.md`).
- **T11** ([#179](https://github.com/SynArch-NL/WebArchi/issues/179)), its first pull request: the check of every row of section 2.7, with the grey of a concept outside the open view's viewpoint added to the folder view; the touch shell named Modern UI in the interface, and the first shell of every browser that remembers none (decisions 15 and 16); the configuration of a WebKit run of the touch flows (`pnpm test:gui:webkit`), which waits for WebKit's libraries on the host and for a way of the flows' gestures in WebKit ([#206](https://github.com/SynArch-NL/WebArchi/issues/206)); and the documents of section 7 (`commit-summary-iteration23-touch-complete.md`). The measurement of section 2.13, which that pull request left open as it left the WebKit run itself to #206, came after [#73](https://github.com/SynArch-NL/WebArchi/issues/73), when #179 had already closed with that pull request ([#209](https://github.com/SynArch-NL/WebArchi/pull/209), 2026-11-25). It was built with [#255](https://github.com/SynArch-NL/WebArchi/issues/255) (`pnpm measure:touch`, [measurements/iteration23-touch-gestures.md](measurements/iteration23-touch-gestures.md)): with the CPU slowed down four times, the move of the view is at the edge of a frame at the 95th percentile (16.8 to 18.5 ms on the tablet in three runs, 15.5 to 15.8 ms on the phone), and the drag and the pinch are above it. The user accepted the drag and the move of the view as measured on 2026-11-30 ([#268](https://github.com/SynArch-NL/WebArchi/issues/268), closed); [#267](https://github.com/SynArch-NL/WebArchi/issues/267) took up the pinch, which since then shows its view by a transform of the drawing until the fingers rest or lift, and is within a frame at the 95th percentile (9.6 ms on the tablet, 10.9 ms on the phone). Since [#271](https://github.com/SynArch-NL/WebArchi/issues/271) it does so only in a view of 110 objects or more; a smaller view is set in every frame, within a frame and sharp. Since [#274](https://github.com/SynArch-NL/WebArchi/issues/274) the drawing catches up after a rest of 100 ms, and every 300 ms while the fingers move. Since [#276](https://github.com/SynArch-NL/WebArchi/issues/276) the drawing reaches half the screen beyond it during a pinch, so that zooming out shows no empty margin.

## 4. Order, dependencies, and what stays green

- **T1 comes first,** as every later issue needs the gestures; T2 then gives the shell, the switch, and the viewer, and the preview carries the touch shell as a preview from then on.
- **T3 to T10 follow in their order,** each usable on its own through the switch: what the touch shell does not have yet, the classic shell still does, one switch away.
- **[#74](https://github.com/SynArch-NL/WebArchi/issues/74) (one update per frame during a drag) and [#73](https://github.com/SynArch-NL/WebArchi/issues/73) (a redraw that touches only what changed)** of the performance plan run beside the iteration, #74 before T3; T11's measurement needs both.
- **T11 closes the iteration:** the list of section 2.7 complete, the first choice by the pointer, and the documents of section 7.
- Every pull request keeps the classic shell's GUI suite, the smoke suite, and `pnpm check` green, and is rolled out to the preview (`AGENTS.md`, "The preview must be current").

## 5. Decisions

| # | Decision | By |
| --- | --- | --- |
| 1 | The purpose of section 0: touch first, the view on the whole screen, actions from context menus, one picker, the model without a view, a small bar | the user, 2026-11-22 |
| 2 | On touch only a selected object moves; dragging an object that is not selected moves the view | the user, 2026-11-22 |
| 3 | A complete alternative: every function of the classic shell returns | the user, 2026-11-22 |
| 4 | Beside the classic shell, with a live switch | the user, 2026-11-22 |
| 5 | The magic connector asks for the target first, then for the relationship | the user, 2026-11-22 |
| 6 | The web's own origin, both shells in the one web app, each loaded lazily (A1) | the agent's advice, approved by the user, 2026-11-22 |
| 7 | React 19, Vite, TanStack Query, i18next on `packages/texts`, and React Aria Components; the gestures in `packages/diagram`; editing through `packages/editing` | the agent's choice, approved by the user, 2026-11-22 |
| 8 | The next iteration, numbered 23 | the user, 2026-11-22 |
| 9 | The switch keeps the route, the selection, the command stack, the read models, the event stream, and the session | the agent |
| 10 | The shell is remembered per browser, not per user; the classic shell is the first choice until T11, after it the coarse pointer decides | the agent |
| 11 | The sign-in stays one screen for both shells | the agent |
| 12 | A long press of 500 ms within 10 px, a double tap within 300 ms and 30 px, targets of 44 px | the agent |
| 13 | No new app-api contract is planned; an issue that needs one follows data-first | the agent |
| 14 | A double tap or double click on an empty spot opens the picker at that spot, as the way to create an object directly: an object needs its type, and the picker chooses it and names the object by what was typed in one step | the agent, reading the user's requirement |
| 15 | The touch shell is named "Modern UI" in the interface, also in the classic shell's switch to it; the code and the documents keep calling it the touch shell | the user, 2026-11-25 |
| 16 | Modern UI is the first shell of every browser that remembers none, whatever its pointer; it replaces the first choice by a coarse pointer (section 2.8) | the user, 2026-11-25 |
| 17 | Back stays back, also for what is under way: it first cancels a dialog, a sheet, a picker, a menu, a name being edited, or a text being typed, one per press, and only then leaves the screen (section 2.2) | the user, 2026-11-26 |
| 18 | The details sheet's button folds the sheet from expanded or full, and expands a folded sheet to expanded: full, the screen under the bar, is reached by a swipe up from expanded, as on a phone's bottom sheets, so that the button keeps its one meaning of showing and hiding the details (section 2.2, issue #229) | the agent, 2026-11-30 |
| 19 | The pickers reach the matches past one answer of the search, 5,000, by the search route's `offset`: a button at the end of the list reads the next answer, of all matches or of a name typed. Not a cursor, which a renamed or deleted match would leave without a place, nor the folders of the model tree, which a folder of more than 5,000 views would leave with the same limit. A page is of the model as it is when it is read, and an edit reads the pages read again, one after another (section 2.2, issue #183) | the agent, 2026-11-30 |
| 20 | Escape gives up what is being typed in a field of the touch shell, as back does (decision 17); in a sheet over the page it closes the sheet as well, as before. The classic panel's text fields go on ignoring it, as Archi's do. Back gives a typing up only while the screen stays: a view that opens after the user created it leaves the field, whose text applies, and a move of the app itself, as from a view that is gone, does neither (section 2.2, issue #571) | the agent, 2026-12-27; the user, 2026-12-28 |
| 21 | A text typed in a picker finds the objects whose stored name holds it, in the browser as in the app-api, and as the searches of both shells and of Archi (`SearchFilter`) do. Not their label, which is the type's name for an object without a name, such as most relationships: the app-api matches the stored name, so a label would be found in a small model and not in one of more than 5,000 matches. An object without a name is found in the list by its layer or its relations, and not by a text (section 2.4, issue #307) | the agent, 2027-01-02 |
| 22 | The relations and the views of a concept in a sheet are each read while their part is in sight, as the classic panel reads them while its Analysis tab shows (performance plan, C3); a part out of sight keeps what was read, and is read again, when it is stale, once it shows. The sheet shows the fields without waiting for them, and a part that could not be read says so in its own place. One that could not be read again holds the sheet, as its other reads do (issue #596), only while it is in sight: out of sight it is as the Analysis tab of the classic panel behind another tab. Not two tabs more, which would hide the relations behind a tap on a phone. `⊕`, which shows at every selection, reads the relationships that its rules go by as it is dragged (section 2.2, issue #307) | the agent, 2027-01-02 |
| 23 | A new view is created with the viewpoint chosen in `New View` in one operation, so that one Undo takes it back: `createView` takes an optional `viewpoint` ([ADR-0014](adr/0014-operations-api.md)). Not a compound of two operations, as the second would have to expect a version that only the app-api can compute (section 2.2, issue #307) | the agent, 2027-01-02 |

## 6. Risks

- **The size.** A complete alternative is ten pull requests after T1, and the classic shell keeps growing beside it. The live switch keeps every issue useful on its own, and T11's list holds the end state.
- **The browsers' own gestures** (the page's zoom, swiping back from the edge, pull to refresh) can take a gesture from the canvas, on Safari most of all. `touch-action` and `overscroll-behavior` cover most of it; the WebKit run and the checks on real devices show the rest.
- **Back's entries in the history** (decision 17): a browser may skip an entry that a page added without a tap, as Chrome does for its back button, and then leaves the screen with a layer open. A layer that opens by itself after a tap, such as the name of a new element, has its entry from that tap; a layer that refuses to close, such as a busy dialog, gets its entry again. The GUI flows go back through each kind of layer; the checks on real devices show the rest.
- **Large views on a phone or tablet** were slow while #73 and #74 were open. Both are built; what T11's measurement found since is in [measurements/iteration23-touch-gestures.md](measurements/iteration23-touch-gestures.md) (#255).
- **Two shells grow apart, or copy each other's code.** The shared modules and the dependency rules hold the line; logic moves out of a classic component when the touch shell needs it, not later.
- **The GUI suite takes longer** with three touch projects; the touch flows stay few and broad, and each pull request measures how long they take.
- **Multi-touch in CI** is available through Chromium only; WebKit gets taps, and the user's devices check the rest.
- **Fields on a phone** under the virtual keyboard, and sheets on a small screen, need care in every issue; the phone project of the GUI tests covers them.

## 7. Documents that change with the iteration

- `docs/development-agreements.md`: §2 and §5, the two shells and the layout of the web app (T2).
- `docs/testing.md`: the touch projects of the GUI suite, the WebKit run, and the measurement (T2, T11).
- `README.md`: the layout (T2) and the roadmap (T11).
- `docs/archi-analysis.md`: §2, the workbench as two shells (T11).
- `docs/technology-choices.md`: React Aria Components in use (T2).
- This plan: the result of each issue.

## 8. Out of scope, deliberately

- A native app, an offline mode, and an installable web app: the last needs a name and an icon, which wait for the product name ([#81](https://github.com/SynArch-NL/WebArchi/issues/81)).
- Changes to the classic shell beyond the engine's pinch and two fingers, the switch, and the moves of shared logic.
- Functions that the classic shell does not have either, such as the Visualiser and the Navigator (iteration 18) and the editing of Sketch and Canvas views (iteration 19, [#86](https://github.com/SynArch-NL/WebArchi/issues/86)); they come to both shells with their iterations.
- A second language of the interface (iteration 22).
