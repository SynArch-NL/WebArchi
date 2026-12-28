// The screens of the web app as hash routes: the model library (`#/`), the workbench of a model
// (`#/models/<id>`), optionally with a view to open (`#/models/<id>/views/<viewId>`), a link to a
// view to share, and the administration of users (`#/admin/users`, ADR-0016). A hash keeps the
// static nginx configuration as it is.

import { isDotSegment } from '@webarchi/app-api-client';
import { useEffect, useState } from 'react';

import { userWentOn } from './model/wentOn.ts';
import { openWithinPage } from './shells/backLayers.tsx';

export type Route =
  | { readonly screen: 'library' }
  | { readonly screen: 'admin' }
  | { readonly screen: 'workbench'; readonly modelId: string; readonly viewId?: string };

export function routeOf(hash: string): Route {
  if (/^#\/admin\/users\/?$/.test(hash)) {
    return { screen: 'admin' };
  }
  const match = /^#\/models\/([^/]+)(?:\/views\/([^/]+))?\/?$/.exec(hash);
  if (match?.[1] === undefined) {
    return { screen: 'library' };
  }
  const modelId = decoded(match[1]);
  const viewId = match[2] === undefined ? undefined : decoded(match[2]);
  // A link with a broken escape, such as `#/models/%`, names no model or view: it shows the
  // library, as every other hash that is no route does (#328). Nor does a model ID `.` or `..`,
  // which the app-api never gives (ADR-0007) and no address of the app-api can name (#489); a
  // view with such an ID is the view's to say that it cannot be read.
  if (
    modelId === undefined ||
    isDotSegment(modelId) ||
    (match[2] !== undefined && viewId === undefined)
  ) {
    return { screen: 'library' };
  }
  return viewId === undefined
    ? { screen: 'workbench', modelId }
    : { screen: 'workbench', modelId, viewId };
}

/** A part of a hash as it was written, or nothing for one whose escapes are no text. */
function decoded(part: string): string | undefined {
  try {
    return decodeURIComponent(part);
  } catch {
    return undefined;
  }
}

export function hrefOf(route: Route): string {
  if (route.screen === 'library') {
    return '#/';
  }
  if (route.screen === 'admin') {
    return '#/admin/users';
  }
  const model = `#/models/${encodeURIComponent(route.modelId)}`;
  return route.viewId === undefined ? model : `${model}/views/${encodeURIComponent(route.viewId)}`;
}

/** Where the app went by itself last, until the route follows. */
let ownMove: string | undefined;

/** Whether the page is where the app went by itself just now (`navigate`), and not the user. */
export const wentByItself = (): boolean => window.location.hash === ownMove;

/** The route, and how many times the user went to another: a move of the app itself is none. */
export function useRoute(): { readonly route: Route; readonly moves: number } {
  const [now, setNow] = useState(() => ({ route: routeOf(window.location.hash), moves: 0 }));
  useEffect(() => {
    const onChange = () => {
      const made = wentByItself() ? 0 : 1;
      ownMove = undefined;
      if (made === 1) {
        userWentOn();
      }
      setNow(({ moves }) => ({ route: routeOf(window.location.hash), moves: moves + made }));
    };
    window.addEventListener('hashchange', onChange);
    return () => {
      window.removeEventListener('hashchange', onChange);
    };
  }, []);
  return now;
}

/**
 * Opens a screen. In the touch shell, from the entry of its layers of back (#220), such as a picker
 * that chose the screen, the screen takes that entry's place (`openWithinPage`). `byItself` when the
 * user did not go: the view is gone, or has a new ID, or the model may no longer be read.
 */
export function navigate(route: Route, byItself = false): void {
  const address = hrefOf(route);
  ownMove = byItself && window.location.hash !== address ? address : undefined;
  openWithinPage(address);
}
