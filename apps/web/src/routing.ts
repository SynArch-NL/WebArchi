// The screens of the web app as hash routes: the model library (`#/`), the workbench of a model
// (`#/models/<id>`), optionally with a view to open (`#/models/<id>/views/<viewId>`), a link to a
// view to share, and the administration of users (`#/admin/users`, ADR-0016). A hash keeps the
// static nginx configuration as it is.

import { useEffect, useState } from 'react';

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
  const modelId = decodeURIComponent(match[1]);
  return match[2] === undefined
    ? { screen: 'workbench', modelId }
    : { screen: 'workbench', modelId, viewId: decodeURIComponent(match[2]) };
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

export function useRoute(): Route {
  const [route, setRoute] = useState(() => routeOf(window.location.hash));
  useEffect(() => {
    const onChange = () => {
      setRoute(routeOf(window.location.hash));
    };
    window.addEventListener('hashchange', onChange);
    return () => {
      window.removeEventListener('hashchange', onChange);
    };
  }, []);
  return route;
}

export function navigate(route: Route): void {
  window.location.hash = hrefOf(route);
}
