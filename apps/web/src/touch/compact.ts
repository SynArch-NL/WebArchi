// The widths of the touch shell (touch-shell-plan §2.2): compact below 600 pixels, a phone upright,
// and expanded from 1024 pixels, a tablet on its side or a PC. The places of the action bar, the
// menus, the picker, and the details sheet follow them, and what lies at the bottom gives way to
// the expanded sheet below 1024 pixels (#186); the functions do not. The breakpoints are those of
// `Touch.module.css` too: a change goes into both.

import { useEffect, useState } from 'react';

const COMPACT = '(max-width: 599.98px)';
const EXPANDED = '(min-width: 1024px)';

const matches = (query: string) =>
  typeof window.matchMedia === 'function' && window.matchMedia(query).matches;

/** Whether the window matches a media query, as it changes. */
function useMedia(query: string): boolean {
  const [now, setNow] = useState(() => matches(query));
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') {
      return;
    }
    const media = window.matchMedia(query);
    const changed = () => {
      setNow(media.matches);
    };
    changed();
    media.addEventListener('change', changed);
    return () => {
      media.removeEventListener('change', changed);
    };
  }, [query]);
  return now;
}

/** Whether the screen is compact: below 600 pixels wide. */
export function useCompact(): boolean {
  return useMedia(COMPACT);
}

/**
 * Whether the screen is expanded: from 1024 pixels wide, where the details sheet is a panel at the
 * right rather than a sheet from the bottom edge.
 */
export function useExpanded(): boolean {
  return useMedia(EXPANDED);
}
