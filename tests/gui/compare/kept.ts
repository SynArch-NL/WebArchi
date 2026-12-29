// The images that the comparison with Archi's images keeps: of a view outside its tolerance three,
// ours, Archi's, and Archi's in grey with the differing pixels in red. It keeps nothing of the others,
// so that a run of CI that fails can keep the whole folder (.github/workflows/ci.yml).

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { failureOf, type NamedComparison, type Tolerances } from './tolerances.ts';

/** The folder in the repository: `<model>/<view ID>.<ours, archi, or diff>.png`. */
export const KEPT_IN = 'test-results/archi-images/';
/** The name under which a run of CI keeps the folder. */
export const KEPT_AS = 'archi-comparison';
/** Where to look, for a developer and for the reader of a failed run of CI. */
export const WHERE_THE_IMAGES_ARE = `The images of the views named (ours, Archi's, and the difference in red) are in ${KEPT_IN}, which a run of CI keeps as its artifact "${KEPT_AS}"`;

/** Writes the images of a view, PNG files in base64, into the folder when the view fails. */
export function keepImages(
  folder: string,
  comparison: Pick<NamedComparison, 'key' | 'name' | 'differing'>,
  tolerances: Tolerances,
  images: Readonly<Record<'ours' | 'archi' | 'diff', string>>,
): void {
  if (failureOf(comparison, tolerances) === undefined) {
    return;
  }
  for (const [kind, png] of Object.entries(images)) {
    const file = join(folder, `${comparison.key}.${kind}.png`);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, png, 'base64');
  }
}
