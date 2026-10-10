// The two screens of the web app as hash routes: the model library (`#/`) and the workbench of a
// model (`#/models/<id>`). A hash keeps the static nginx configuration as it is.

import { useEffect, useState } from 'react';

export type Route =
  { readonly screen: 'library' } | { readonly screen: 'workbench'; readonly modelId: string };

export function routeOf(hash: string): Route {
  const match = /^#\/models\/([^/]+)\/?$/.exec(hash);
  return match?.[1] === undefined
    ? { screen: 'library' }
    : { screen: 'workbench', modelId: decodeURIComponent(match[1]) };
}

export function hrefOf(route: Route): string {
  return route.screen === 'library' ? '#/' : `#/models/${encodeURIComponent(route.modelId)}`;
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
