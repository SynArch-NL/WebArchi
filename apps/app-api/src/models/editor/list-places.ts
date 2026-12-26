/**
 * The places in the lists of a stored model: which are taken, and where a list ends (ADR-0014,
 * issues #359 and #426).
 */

/**
 * The places taken in lists, by the key of the list, with a heap of the places of each list: an
 * object placed at the end of a list finds it without a walk over the list, so that placing n
 * objects in one list costs about n log n steps, never a walk per object (issues #359 and #426).
 * Exported for its test, which also counts the steps over the heaps that `newHeap` makes.
 *
 * The end is the place after the highest one taken, also after a release of that highest place:
 * each list keeps its places on a heap, highest first, from which a released place leaves only
 * when it reaches the top. Every place enters the heap once per claim and leaves it at most once,
 * so the end costs the logarithm of the list per claim, never a walk over the list.
 */
export class ListPlaces {
  readonly #taken: Map<string, Set<number>>;
  readonly #heaps = new Map<string, number[]>();
  readonly #newHeap: () => number[];

  constructor(taken = new Map<string, Set<number>>(), newHeap = (): number[] => []) {
    this.#taken = taken;
    this.#newHeap = newHeap;
  }

  /** The place that is wanted when no object has it, else the end of the list; now taken. */
  claim(key: string, wanted?: number): number {
    const used = this.#taken.get(key) ?? new Set<number>();
    this.#taken.set(key, used);
    let heap = this.#heaps.get(key);
    if (heap === undefined) {
      heap = this.#newHeap();
      for (const place of used) {
        heap.push(place);
      }
      heapify(heap);
      this.#heaps.set(key, heap);
    }
    const place = wanted !== undefined && !used.has(wanted) ? wanted : endOf(heap, used);
    used.add(place);
    pushOnHeap(heap, place);
    return place;
  }

  /** Takes the place when no object has it; whether it did. */
  claimIfFree(key: string, wanted: number): boolean {
    if (this.#taken.get(key)?.has(wanted) === true) {
      return false;
    }
    this.claim(key, wanted);
    return true;
  }

  /**
   * Frees a place, which a later claim may take. A later claim without a wanted place comes after
   * the highest place that remains, as when the list had never held the freed one.
   */
  release(key: string, place: number): void {
    this.#taken.get(key)?.delete(place);
  }
}

/** The place after the highest one taken: the places freed since are dropped from the top first. */
function endOf(heap: number[], used: ReadonlySet<number>): number {
  while (heap.length > 0 && !used.has(heap[0] ?? 0)) {
    const last = heap.pop() ?? 0;
    if (heap.length > 0) {
      heap[0] = last;
      siftDown(heap, 0);
    }
  }
  return (heap[0] ?? -1) + 1;
}

function heapify(heap: number[]): void {
  for (let index = Math.floor(heap.length / 2) - 1; index >= 0; index--) {
    siftDown(heap, index);
  }
}

function pushOnHeap(heap: number[], place: number): void {
  let index = heap.push(place) - 1;
  while (index > 0) {
    const parent = (index - 1) >> 1;
    if ((heap[parent] ?? 0) >= place) {
      break;
    }
    heap[index] = heap[parent] ?? 0;
    index = parent;
  }
  heap[index] = place;
}

function siftDown(heap: number[], from: number): void {
  const place = heap[from] ?? 0;
  let index = from;
  for (;;) {
    let child = 2 * index + 1;
    if (child >= heap.length) {
      break;
    }
    if (child + 1 < heap.length && (heap[child + 1] ?? 0) > (heap[child] ?? 0)) {
      child++;
    }
    if ((heap[child] ?? 0) <= place) {
      break;
    }
    heap[index] = heap[child] ?? 0;
    index = child;
  }
  heap[index] = place;
}
