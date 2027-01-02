// Where the matches of Find All lie (#307), for the number that each folder of the folder view tells. The
// answer of the search gives their folders as they were then. A match can be moved or deleted after it, here
// or by someone else, or a folder above it, so the folder view corrects the places by every folder that it
// shows, without a read of its own: no folder that was shown counts a match that it does not hold.

import type { FindMatch } from '../model/modelFind.ts';

/** The folders above each match, from the top down, as far as they are known, by the ID of the match. */
export type FoundPlaces = ReadonlyMap<string, readonly string[]>;

export const placesOf = (matches: readonly FindMatch[]): FoundPlaces =>
  new Map(matches.map(({ id, path }) => [id, path]));

/**
 * The places after a look into a folder (`folders`, from the top down to it; none for the model), which
 * holds `items`. What is in or below one of them lies there. What should be there and is not went elsewhere:
 * of its folders only those below this one are still known, until it is seen again.
 */
export function seenIn(
  places: FoundPlaces,
  folders: readonly string[],
  items: readonly { readonly id: string }[],
): FoundPlaces {
  const inFolder = new Set(items.map(({ id }) => id));
  const folder = folders.at(-1);
  return new Map(
    [...places].map(([id, path]) => {
      const line = [...path, id];
      const seen = line.findIndex((each) => inFolder.has(each));
      if (seen !== -1) {
        return [id, [...folders, ...path.slice(seen)]];
      }
      return [id, folder === undefined ? path : path.slice(path.indexOf(folder) + 1)];
    }),
  );
}

/** How many matches lie below each folder, by its ID. */
export function countInside(places: FoundPlaces): ReadonlyMap<string, number> {
  const inside = new Map<string, number>();
  for (const folder of [...places.values()].flat()) {
    inside.set(folder, (inside.get(folder) ?? 0) + 1);
  }
  return inside;
}
