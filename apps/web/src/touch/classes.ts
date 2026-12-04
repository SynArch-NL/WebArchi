// The classes of the touch shell's styles as the components' `className` takes them: a string,
// where the module's lookup may answer nothing for a name it lacks. Several names give their
// classes together; a name left out is none. A name that the stylesheet lacks gives no class
// either, and shows nothing of it on the screen, so a test holds every name that a call writes
// against the stylesheet (apps/web/test/styles.test.ts, #328). For that, a call writes its names
// where it stands: a text, a text built from a value, `undefined`, or a choice between those; the
// test refuses a name that comes from a constant or a call, which it could not check.

import styles from './Touch.module.css';

export const cls = (...names: readonly (string | undefined)[]): string =>
  names
    .flatMap((name) => (name === undefined ? [] : [styles[name] ?? '']))
    .filter((each) => each !== '')
    .join(' ');
