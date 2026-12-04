// The classes of the touch shell's styles as the components' `className` takes them: a string,
// where the module's lookup may answer nothing for a name it lacks. Several names give their
// classes together; a name left out is none. A name that the stylesheet lacks gives no class
// either, and shows nothing of it on the screen, so a test holds every name that a call writes
// against the stylesheet (apps/web/test/styles.test.ts, #328).

import styles from './Touch.module.css';

export const cls = (...names: readonly (string | undefined)[]): string =>
  names
    .flatMap((name) => (name === undefined ? [] : [styles[name] ?? '']))
    .filter((each) => each !== '')
    .join(' ');
