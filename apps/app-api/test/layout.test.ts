// The layout of a generated view (layout.ts): ELK's layered algorithm with the places on the
// grid, no two objects overlapping, whatever the objects and relationships.

import type { ChildProcess } from 'node:child_process';

import fc from 'fast-check';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  LAYOUT_BUDGET_MS,
  LAYOUT_GRID,
  LAYOUT_MEMORY_MB,
  LAYOUT_QUEUE_LENGTH,
  LAYOUT_START_MS,
  LAYOUT_WAIT_MS,
  LayoutBusy,
  LayoutOutOfMemory,
  LayoutTimeout,
  LayoutTooDeep,
  layeredLayout,
  layoutProcess,
  type LayoutLimits,
  type LayoutNode,
} from '../src/models/layout.ts';
import { slowGraph } from './slow-layout.ts';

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

  // ELK runs in a process of its own, one layout at a time, within a budget of time and of
  // memory (#294).
  describe('within its limits', { timeout: 60_000 }, () => {
    afterEach(() => {
      vi.unstubAllEnvs();
    });

    /** A layout of two objects, which takes milliseconds. */
    const small = (limits: Partial<LayoutLimits> = {}) =>
      layeredLayout(
        [
          { id: 'a', width: 120, height: 55 },
          { id: 'b', width: 120, height: 55 },
        ],
        [{ id: 'r', source: 'a', target: 'b' }],
        limits,
      );

    /** Whether a process has ended, now or within the time given. */
    const ended = (child: ChildProcess | undefined, withinMs: number) =>
      new Promise<boolean>((resolve) => {
        if (child === undefined) {
          resolve(false);
          return;
        }
        if (child.exitCode !== null || child.signalCode !== null) {
          resolve(true);
          return;
        }
        const timer = setTimeout(() => {
          resolve(false);
        }, withinMs);
        child.once('exit', () => {
          clearTimeout(timer);
          resolve(true);
        });
      });

    it('has the limits that the documents record', () => {
      // ADR-0014 and the description of generateView in the contract, which is built from them.
      expect([LAYOUT_BUDGET_MS, LAYOUT_WAIT_MS, LAYOUT_MEMORY_MB, LAYOUT_START_MS]).toEqual([
        5_000, 10_000, 512, 5_000,
      ]);
      expect(LAYOUT_QUEUE_LENGTH).toBe(8);
    });

    it('stops a layout that takes longer, while the thread of the requests goes on', async () => {
      await small();
      const running = layoutProcess();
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
        await expect(layeredLayout(nodes, edges, { budgetMs: 500 })).rejects.toBeInstanceOf(
          LayoutTimeout,
        );
      } finally {
        clearInterval(ticking);
      }
      const took = performance.now() - started;

      // Refused at the budget, long before the layout would have ended.
      expect(took).toBeGreaterThanOrEqual(499);
      expect(took).toBeLessThan(3000);
      // On this thread the layout would have held every timer for as long as it took.
      expect(longest).toBeLessThan(1000);
      // The process that had the layout is stopped: left alone it would lay out to its end, on a
      // second processor beside the next layout, and stay.
      expect(await ended(running, 2000)).toBe(true);
      expect(running?.signalCode).toBe('SIGKILL');
      // The next layout is made, by a new process.
      expect((await small()).size).toBe(2);
      expect(layoutProcess()).not.toBe(running);
    });

    it('gives a layout that waited its own budget, from when it begins', async () => {
      await small();
      const { nodes, edges } = slowGraph();
      const first = layeredLayout(nodes, edges, { budgetMs: 1500 });
      // Asked for while the first runs, with the same budget. Counted from when it was asked
      // for, that budget would end with the first's, when the first's process is stopped and a
      // new one still starts: this layout would be refused without having run.
      const second = small({ budgetMs: 1500 });

      await expect(first).rejects.toBeInstanceOf(LayoutTimeout);
      expect((await second).size).toBe(2);
    });

    it('runs one layout at a time, and refuses one that waits too long as busy', async () => {
      await small();
      const { nodes, edges } = slowGraph();
      const first = layeredLayout(nodes, edges, { budgetMs: 1500 });
      // A layout of two objects, made in milliseconds by itself, waits for its turn behind the
      // first: with less time to wait than the first still runs, it is not begun.
      const second = small({ waitMs: 300 });
      const third = small();

      await expect(second).rejects.toBeInstanceOf(LayoutBusy);
      await expect(first).rejects.toBeInstanceOf(LayoutTimeout);
      // The one behind them, with the wait of every layout, is made once the first is stopped.
      expect((await third).size).toBe(2);
    });

    it('refuses at once a layout beyond those that wait, as busy (#451)', async () => {
      await small();
      const { nodes, edges } = slowGraph();
      // A layout that still runs at its budget on any machine, and as many behind it as may wait.
      const first = layeredLayout(nodes, edges, { budgetMs: 1000 });
      const waiting = Array.from({ length: LAYOUT_QUEUE_LENGTH }, () => small());
      const started = performance.now();
      const beyond = await small().then(
        () => undefined,
        (error: unknown) => error,
      );
      // At once, not at the end of its wait of 10 s, nor behind the first.
      expect(performance.now() - started).toBeLessThan(500);
      expect(beyond).toBeInstanceOf(LayoutBusy);
      expect(beyond).toMatchObject({ waiting: LAYOUT_QUEUE_LENGTH, waitMs: undefined });
      await expect(first).rejects.toBeInstanceOf(LayoutTimeout);
      // Those that waited are made, and the next one with them.
      for (const places of await Promise.all(waiting)) {
        expect(places.size).toBe(2);
      }
      expect((await small()).size).toBe(2);
    });

    it('makes the layouts that wait in the order they were asked for', async () => {
      await small();
      const made: string[] = [];
      // The first has the turn at once; the three behind it wait, and are made one by one.
      await Promise.all(
        ['first', 'second', 'third', 'fourth'].map((name) =>
          small().then(() => {
            made.push(name);
          }),
        ),
      );

      expect(made).toEqual(['first', 'second', 'third', 'fourth']);
    });

    it('refuses the layout that has the turn as busy while its process still starts', async () => {
      // Another memory limit than the process has: a process of its own, which takes longer to
      // start than this layout may wait.
      await expect(small({ memoryMb: 96, waitMs: 1 })).rejects.toBeInstanceOf(LayoutBusy);
      // The process goes on starting, and makes the next layout.
      const starting = layoutProcess();
      expect((await small({ memoryMb: 96 })).size).toBe(2);
      expect(layoutProcess()).toBe(starting);
    });

    // A process is made to hang by a signal that stops it, which Windows does not have.
    it.skipIf(process.platform === 'win32')(
      'stops a layout process that is not ready in time, and replaces it for a layout that waits',
      async () => {
        // A process of its own, by another memory limit, stopped before it has loaded ELK.
        const layout = small({ memoryMb: 80, startMs: 1500 });
        const hung = layoutProcess();
        hung?.kill('SIGSTOP');

        // Without a bound on the start, this layout waited its 10 s and was refused as busy, and
        // so was every layout after it. With it, the process that replaces the first makes it.
        expect((await layout).size).toBe(2);
        expect(await ended(hung, 2000)).toBe(true);
        expect(layoutProcess()).not.toBe(hung);

        // The process that replaces one stopped for its budget hangs, with no layout waiting:
        // it is stopped at the bound and not replaced, so nothing starts processes in a circle.
        const { nodes, edges } = slowGraph();
        await expect(
          layeredLayout(nodes, edges, { budgetMs: 300, startMs: 1500 }),
        ).rejects.toBeInstanceOf(LayoutTimeout);
        const replacement = layoutProcess();
        replacement?.kill('SIGSTOP');
        expect(await ended(replacement, 4000)).toBe(true);
        expect(layoutProcess()).toBeUndefined();
        // The next layout starts a process.
        expect((await small()).size).toBe(2);
      },
    );

    it('refuses a graph that is too deep for the stack of its layout, and makes the next one', async () => {
      // ELK follows the edges by recursion: a chain of 20,000 objects, each related to the next,
      // is more than twice as deep as the stack of the layout process takes (some thousands,
      // measured). Before, this was a failure of ELK like any other: an error of the app-api, 500.
      const count = 20_000;
      const id = (index: number) => `n${String(index)}`;
      // A layout process runs, whichever test ran before this one, or none.
      expect((await small()).size).toBe(2);
      const running = layoutProcess();
      expect(running).toBeDefined();

      await expect(
        layeredLayout(
          Array.from({ length: count }, (_, index) => ({ id: id(index), width: 120, height: 55 })),
          Array.from({ length: count - 1 }, (_, index) => ({
            id: `e${String(index)}`,
            source: id(index),
            target: id(index + 1),
          })),
        ),
      ).rejects.toBeInstanceOf(LayoutTooDeep);

      // The engine that was stopped by its stack is not given the next graph.
      expect(await ended(running, 2000)).toBe(true);
      expect((await small()).size).toBe(2);
    });

    it('refuses a layout that takes more memory than it may, and makes the next one', async () => {
      const { nodes, edges } = slowGraph();
      // The stacks give the app-api's own process its heap in NODE_OPTIONS, which the process of the
      // layout gets too; the limit of the layout wins (#319).
      vi.stubEnv('NODE_OPTIONS', '--max-old-space-size=4096');
      // With a quarter of what the slow graph takes, and the time to take it.
      await expect(
        layeredLayout(nodes, edges, { memoryMb: 64, budgetMs: 50_000 }),
      ).rejects.toBeInstanceOf(LayoutOutOfMemory);
      // The process that serves the requests goes on, and the next layout is made.
      expect((await small({ memoryMb: 64 })).size).toBe(2);
      expect((await small()).size).toBe(2);
    });

    it('counts a layout process that is killed during a layout as out of memory', async () => {
      await small();
      const { nodes, edges } = slowGraph();
      const layout = layeredLayout(nodes, edges, { budgetMs: 50_000 });
      // As a system that is out of memory kills the process that takes the most.
      layoutProcess()?.kill('SIGKILL');

      await expect(layout).rejects.toBeInstanceOf(LayoutOutOfMemory);
      expect((await small()).size).toBe(2);
    });
  });
});
