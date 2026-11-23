// The touch shell (ADR-0020, docs/touch-shell-plan.md): the view on the whole screen, one bar,
// and sheets and menus where the classic shell has panels, built for touch on a phone, a tablet,
// and a PC. It shows the library and an open model; the administration stays in the classic shell
// until T10. The app loads it only when the browser shows it, and the open model around it
// (`OpenModel`) stays when the user switches to the classic shell.
//
// T2 (#170) gives the library's list, the view picker, the canvas with the touch gestures of the
// engine, the selection by a tap, and the details sheet to read; the edits follow from T3 on.

import type { Route } from '../routing.ts';
import { TouchLibrary } from './TouchLibrary.tsx';
import { TouchModel } from './TouchModel.tsx';

export function TouchShell({ route }: { route: Exclude<Route, { readonly screen: 'admin' }> }) {
  return route.screen === 'workbench' ? (
    <TouchModel
      key={route.modelId}
      modelId={route.modelId}
      {...(route.viewId === undefined ? {} : { viewId: route.viewId })}
    />
  ) : (
    <TouchLibrary />
  );
}
