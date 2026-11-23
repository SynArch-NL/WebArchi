// The classes of the touch shell's styles as the components' `className` takes them: a string,
// where the module's lookup may answer nothing for a name it lacks.

import styles from './Touch.module.css';

export const cls = (name: string): string => styles[name] ?? '';
