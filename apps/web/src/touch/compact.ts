// Whether the screen is compact (touch-shell-plan §2.2): below 600 pixels wide, a phone upright.
// The places of the action bar, the menus, and the picker follow it; the functions do not.

import { useEffect, useState } from 'react';

const COMPACT = '(max-width: 599.98px)';

const matches = () => typeof window.matchMedia === 'function' && window.matchMedia(COMPACT).matches;

export function useCompact(): boolean {
  const [compact, setCompact] = useState(matches);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') {
      return;
    }
    const media = window.matchMedia(COMPACT);
    const changed = () => {
      setCompact(media.matches);
    };
    changed();
    media.addEventListener('change', changed);
    return () => {
      media.removeEventListener('change', changed);
    };
  }, []);
  return compact;
}
