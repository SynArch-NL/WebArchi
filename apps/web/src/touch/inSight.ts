// Whether a part of a sheet of the touch shell is on the screen, for what is read only while it shows
// (#307), as a tab of the classic shell's Properties panel reads only while it shows (performance plan, C3).
// A part is out of sight while the user has not scrolled to it, or away from it, and in a folded sheet.

import { useCallback, useState, type RefCallback } from 'react';

/** The ref of a part, and whether any of it is in sight; not before the browser has looked. */
export function useInSight(): readonly [RefCallback<Element>, boolean] {
  const [inSight, setInSight] = useState(false);
  const part = useCallback((element: Element | null) => {
    if (element === null) {
      return undefined;
    }
    // Without a root it looks through every box that scrolls around the part.
    const observer = new IntersectionObserver((seen) => {
      setInSight(seen.at(-1)?.isIntersecting === true);
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      setInSight(false);
    };
  }, []);
  return [part, inSight];
}
