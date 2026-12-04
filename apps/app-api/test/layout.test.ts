// The layout of a generated view (layout.ts): ELK's layered algorithm with the places on the
// grid, no two objects overlapping, whatever the objects and relationships.

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  LAYOUT_GRID,
  LayoutTimeout,
  layeredLayout,
  type LayoutEdge,
  type LayoutNode,
} from '../src/models/layout.ts';

const overlaps = (
  a: LayoutNode & { x: number; y: number },
  b: LayoutNode & { x: number; y: number },
) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

describe('the layout of a generated view', () => {
  it('places the source of a relationship left of its target, on the grid', async () => {
    const places = await layeredLayout(
      [
        { id: 'a', width: 120, height: 55 },
        { id: 'b', width: 120, height: 55 },
      ],
      [{ id: 'r', source: 'a', target: 'b' }],
    );
    const a = places.get('a');
    const b = places.get('b');
    expect(a).toBeDefined();
    expect(b).toBeDefined();
    expect((a?.x ?? 0) + 120).toBeLessThan(b?.x ?? 0);
    for (const place of places.values()) {
      expect(place.x % LAYOUT_GRID).toBe(0);
      expect(place.y % LAYOUT_GRID).toBe(0);
    }
  });

  it('gives the same places for the same input', async () => {
    const nodes = [
      { id: 'a', width: 120, height: 55 },
      { id: 'b', width: 400, height: 140 },
      { id: 'c', width: 15, height: 15 },
    ];
    const edges = [
      { id: 'r1', source: 'a', target: 'b' },
      { id: 'r2', source: 'c', target: 'a' },
    ];
    expect(await layeredLayout(nodes, edges)).toEqual(await layeredLayout(nodes, edges));
  });

  it('leaves out an edge to an object that is not laid out, and lays out a loop', async () => {
    const places = await layeredLayout(
      [{ id: 'a', width: 120, height: 55 }],
      [
        { id: 'r1', source: 'a', target: 'elsewhere' },
        { id: 'r2', source: 'a', target: 'a' },
      ],
    );
    expect([...places.keys()]).toEqual(['a']);
  });

  // Sixty layouts by ELK, which take seconds under the load of the full check.
  it('never lets two objects overlap', { timeout: 30_000 }, async () => {
    const size = fc.constantFrom(
      { width: 120, height: 55 },
      { width: 55, height: 55 },
      { width: 15, height: 15 },
      { width: 400, height: 140 },
    );
    await fc.assert(
      fc.asyncProperty(
        fc.array(size, { minLength: 1, maxLength: 30 }),
        fc.array(fc.tuple(fc.nat(), fc.nat()), { maxLength: 60 }),
        async (sizes, pairs) => {
          const nodes = sizes.map((each, index) => ({ id: `n${String(index)}`, ...each }));
          const edges = pairs.map(([from, to], index) => ({
            id: `e${String(index)}`,
            source: `n${String(from % nodes.length)}`,
            target: `n${String(to % nodes.length)}`,
          }));
          const places = await layeredLayout(nodes, edges);
          const laid = nodes.map((node) => ({
            ...node,
            ...(places.get(node.id) ?? { x: 0, y: 0 }),
          }));
          for (const [index, a] of laid.entries()) {
            for (const b of laid.slice(index + 1)) {
              expect(overlaps(a, b), `${a.id} and ${b.id}`).toBe(false);
            }
          }
        },
      ),
      { numRuns: 60 },
    );
  });

  // ELK runs in a worker thread, within a budget of time (#294).
  describe('within its budget', { timeout: 60_000 }, () => {
    /**
     * A graph that ELK takes seconds for: a chain of 200 objects with 200 more relationships that
     * reach far along it, each crossing most of the layers (6 s and more measured).
     */
    function slowGraph(): { nodes: LayoutNode[]; edges: LayoutEdge[] } {
      const count = 200;
      const nodes = Array.from({ length: count }, (_, index) => ({
        id: `n${String(index)}`,
        width: 120,
        height: 55,
      }));
      const edges = Array.from({ length: 2 * count }, (_, index) =>
        index < count - 1
          ? {
              id: `e${String(index)}`,
              source: `n${String(index)}`,
              target: `n${String(index + 1)}`,
            }
          : {
              id: `e${String(index)}`,
              source: `n${String((index * 7) % (count / 4))}`,
              target: `n${String(count - 1 - ((index * 11) % (count / 4)))}`,
            },
      );
      return { nodes, edges };
    }
    const small = () =>
      layeredLayout(
        [
          { id: 'a', width: 120, height: 55 },
          { id: 'b', width: 120, height: 55 },
        ],
        [{ id: 'r', source: 'a', target: 'b' }],
      );

    it('stops a layout that takes longer, while the thread of the requests goes on', async () => {
      await small();
      const { nodes, edges } = slowGraph();
      // The longest that this thread did not come round to a timer of 10 ms.
      let last = performance.now();
      let longest = 0;
      const ticking = setInterval(() => {
        const now = performance.now();
        longest = Math.max(longest, now - last);
        last = now;
      }, 10);
      const started = performance.now();
      try {
        await expect(layeredLayout(nodes, edges, 500)).rejects.toBeInstanceOf(LayoutTimeout);
      } finally {
        clearInterval(ticking);
      }
      const took = performance.now() - started;

      // Refused at the budget, long before the layout would have ended.
      expect(took).toBeGreaterThanOrEqual(499);
      expect(took).toBeLessThan(3000);
      // On this thread the layout would have held every timer for as long as it took.
      expect(longest).toBeLessThan(1000);
      // The next layout is made, by a new worker.
      expect((await small()).size).toBe(2);
    });

    it('refuses a layout whose time passes while it waits for the one before it', async () => {
      await small();
      const { nodes, edges } = slowGraph();
      const first = layeredLayout(nodes, edges, 1500);
      // Asked for while the first runs, with less time than the first still takes.
      const second = layeredLayout(nodes, edges, 300);
      const third = small();

      await expect(second).rejects.toBeInstanceOf(LayoutTimeout);
      await expect(first).rejects.toBeInstanceOf(LayoutTimeout);
      // The one behind them, with the budget of every layout, is made once the first is stopped.
      expect((await third).size).toBe(2);
    });
  });
});
