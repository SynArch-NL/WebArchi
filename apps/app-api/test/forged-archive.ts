// A zip archive that claims another unpacked size than it holds, as a hand-made upload may
// (issue #294): the readers go by what an entry declares before they unpack it.

import { strFromU8 } from 'fflate';

const CENTRAL_HEADER = 0x02014b50;

/**
 * The archive with another unpacked size declared for one entry, in the central directory, which
 * a reader of the archive goes by.
 */
export function withDeclaredSize(archive: Uint8Array, entry: string, size: number): Uint8Array {
  const forged = archive.slice();
  const view = new DataView(forged.buffer);
  for (let at = 0; at + 46 <= forged.length; at++) {
    if (view.getUint32(at, true) === CENTRAL_HEADER) {
      const name = strFromU8(forged.subarray(at + 46, at + 46 + view.getUint16(at + 28, true)));
      if (name === entry) {
        view.setUint32(at + 24, size, true);
        return forged;
      }
    }
  }
  throw new Error(`The archive has no entry ${entry}`);
}
