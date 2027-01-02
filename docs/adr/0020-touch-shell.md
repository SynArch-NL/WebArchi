# 0020. A touch shell beside the classic one, in the same web app

- Status: Accepted
- Date: 2026-11-22

## Context

On 2026-10-28 the user decided that a second shell on the app-api was possible, after HealthyData's security worksets and end-user authentication, and had the client side of editing moved into `packages/editing` for it (the ADR index, "A second shell"). Both conditions have been met since iteration 20. Issue #83 asked for the shell's purpose, framework, origin, and place in the plan.

The user's purpose (2026-11-22): a shell in which the view takes as much of the screen as possible, with actions from context menus and one popup that searches existing objects and creates new ones, built for touch on a phone, a tablet, and a PC; a complete alternative to the current web interface, beside it, with a live switch between the two.

Earlier decisions frame it:

- `AGENTS.md`, "Architecture boundaries": the web holds no truth of its own about rules, validation, or deletion impact, and never writes triples; every edit is an operation ([ADR-0014](0014-operations-api.md)).
- [ADR-0012](0012-diagram-engine.md): the diagram engine is an own SVG engine, framework-independent.
- [ADR-0013](0013-ui-language.md): the interface is English, with its texts in `packages/texts`.
- [ADR-0016](0016-end-user-authentication-and-https.md): the web's session is an `HttpOnly` cookie on the web's origin; a shell on another origin signs in with a bearer token, and the app-api's CORS setting lets it in.
- [ADR-0019](0019-model-event-streams.md): an event stream per open model.

## Options

1. **The origin:**
   - (a) the web's own origin, both shells in the one web app;
   - (b) the web's own origin, the touch shell as a separate app under its own path;
   - (c) an origin of its own, with the bearer token and CORS.
2. **The framework:**
   - (a) React, as the web app;
   - (b) Svelte 5 or SolidJS;
   - (c) a native app.
3. **The place in the plan:** the next iteration, or after iterations 18 to 22.

## Decision

1. **(a): the web's own origin, both shells in the one web app,** each loaded lazily (the agent's advice, approved by the user on 2026-11-22).
   - One sign-in serves both shells through the session cookie; no script holds a token, and no DNS name, certificate, port, proxy rule, or CORS origin is added.
   - The switch keeps the route, the selection, the command stack of the open model, the read models, the event stream, and the session, as both shells share the web app's data layer and editing state.
   - (b) reloads the page on a switch and loses the undo history, and needs the data layer in a package first. (c) needs a second sign-in, or a way to hand a session over that does not exist, keeps the token where a script can read it, and adds a name, a certificate, and a proxy rule to every installation.
2. **(a): React 19, Vite, TanStack Query, and i18next on `packages/texts`,** as the web app, with **React Aria Components** for the touch shell's controls (the agent's choice, approved by the user on 2026-11-22). The touch gestures go into `packages/diagram`, so both shells have them, and editing goes through `packages/editing`.
   - React Aria treats touch, mouse, pen, and keyboard alike, has a long press, and gives accessible menus, popovers, dialogs, and combo boxes; [technology-choices.md](../technology-choices.md) already names it for accessible primitives.
   - (b) is lighter, but cannot share the data layer, so the live switch of 1 is not possible. (c) is no web interface and was not asked for.
3. **The next iteration,** numbered 23 (the user, 2026-11-22). Its issues, T1 to T11, are in the milestone "Iteration 23".

With these, the user's answers of 2026-11-22:

- the touch shell is a complete alternative: every function of the classic shell returns in it;
- on touch, only a selected object moves, and a drag on an object that is not selected moves the view;
- the magic connector asks for the target first, then for the relationship.

The design, the issues, the agent's further choices, and the risks are in [touch-shell-plan.md](../touch-shell-plan.md).

## Consequences

- `apps/web` holds two shells: the classic one as it is, and `src/touch/`. Rules of dependency-cruiser keep them from importing each other's components; what both need is shared, and logic that the touch shell needs moves out of a classic component when it is first needed. So is the rule of a control, such as what a number field takes, which value it shows around an edit, when a colour picker applies its choice, what becomes of a text that is being typed when its field goes (issue #571), or which options a filter has (issue #305, 2026-12-25): it is a shared module, which each shell draws with its own markup, so that a fix reaches both.
- The editing state of an open model moves from the classic workbench to a provider above both shells.
- The engine gets the pinch, two fingers, the long press, the double tap, hit areas by the type of pointer, and the `⊕` handle; the classic shell turns on the pinch and the two fingers and keeps the rest of its behaviour.
- React Aria Components is a new dependency of the web app.
- No change of the app-api's contracts was planned for the shell, and an issue that needs one follows data-first (`docs/touch-shell-plan.md`, decision 13), as the `offset` of the search and the `viewpoint` of `createView` did (decisions 19 and 23). The bearer session and the CORS setting stay for other clients.
- The GUI suite gets touch projects for a phone, a tablet, and a PC, and a WebKit run of the touch shell's flows.
- Deviations from Archi's presentation (no palette or dockable panels, a picker that finds existing elements too, the magic connector's order, the double tap on an empty spot) are recorded in the plan, section 2.12.
