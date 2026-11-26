// The back of Modern UI (#220): the entries that the open layers keep in the browser's history,
// over a history that the test moves through as a browser would.

import { describe, expect, it, vi } from 'vitest';

import { backLayers, layersOf, type BackLayers } from '../src/shells/backLayers.tsx';

/** A browser's history of one document: its entries, and a move through them that comes later. */
class History {
  entries: { state: unknown; address: string }[] = [{ state: null, address: '#/models/m/views/v' }];
  index = 0;
  /** The moves that the page asked for, which the browser makes after the page's task. */
  asked: number[] = [];
  get state(): unknown {
    return this.entries[this.index]?.state ?? null;
  }
  get address(): string {
    return this.entries[this.index]?.address ?? '';
  }
  pushState(state: unknown): void {
    this.entries = [...this.entries.slice(0, this.index + 1), { state, address: this.address }];
    this.index += 1;
  }
  /** A navigation to another screen, as a change of the hash. */
  navigate(address: string): void {
    this.entries = [...this.entries.slice(0, this.index + 1), { state: null, address }];
    this.index += 1;
  }
  go(delta: number): void {
    this.asked.push(delta);
  }
  /** Makes the moves that the page asked for, each with its `popstate`. */
  settle(layers: BackLayers): void {
    while (this.asked.length > 0) {
      const delta = this.asked.shift() ?? 0;
      this.index = Math.min(Math.max(this.index + delta, 0), this.entries.length - 1);
      layers.moved();
    }
  }
  /** The user's back or forward. */
  move(layers: BackLayers, delta: -1 | 1): void {
    this.index += delta;
    layers.moved();
    this.settle(layers);
  }
}

function started(history: History): BackLayers {
  const layers = backLayers(history);
  layers.start();
  return layers;
}

describe('the layers of back', () => {
  it('reads the number of layers of an entry at its own address, and none of anything else', () => {
    const at = '#/models/m';
    expect(layersOf({ webarchiLayers: 2, webarchiLayersAt: at }, at)).toBe(2);
    for (const state of [
      null,
      undefined,
      'x',
      {},
      { webarchiLayers: 0, webarchiLayersAt: at },
      { webarchiLayers: -1, webarchiLayersAt: at },
      { webarchiLayers: 1.5, webarchiLayersAt: at },
      { webarchiLayers: 2 },
    ]) {
      expect(layersOf(state, at)).toBe(0);
    }
    // A state that outlived a change of the address stands for no layers there.
    expect(layersOf({ webarchiLayers: 2, webarchiLayersAt: at }, '#/')).toBe(0);
  });

  it('gives an open layer an entry with the address of the screen, which back cancels', () => {
    const history = new History();
    const layers = started(history);
    const cancel = vi.fn(() => {
      close();
    });
    const close = layers.open(cancel);
    expect(history.entries).toHaveLength(2);
    expect(layersOf(history.state, history.address)).toBe(1);
    expect(history.address).toBe('#/models/m/views/v');

    history.move(layers, -1);
    expect(cancel).toHaveBeenCalledTimes(1);
    // The layer closed itself: the screen's entry is current, and nothing else moved.
    expect(history.index).toBe(0);
    expect(history.asked).toEqual([]);
  });

  it('takes the entry of a layer that closes otherwise away, so that the next back leaves at once', () => {
    const history = new History();
    history.navigate('#/models/m/views/v');
    const layers = started(history);
    const cancel = vi.fn();
    const close = layers.open(cancel);
    expect(history.index).toBe(2);
    close();
    expect(history.asked).toEqual([-1]);
    history.settle(layers);
    expect(history.index).toBe(1);
    expect(cancel).not.toHaveBeenCalled();
    // The next back is the screen's.
    history.move(layers, -1);
    expect(history.index).toBe(0);
    expect(cancel).not.toHaveBeenCalled();
  });

  it('cancels the topmost of several layers on each back', () => {
    const history = new History();
    const layers = started(history);
    const closes: (() => void)[] = [];
    const sheet = vi.fn(() => {
      closes[0]?.();
    });
    const dialog = vi.fn(() => {
      closes[1]?.();
    });
    closes.push(layers.open(sheet), layers.open(dialog));
    expect(layersOf(history.state, history.address)).toBe(2);

    history.move(layers, -1);
    expect(dialog).toHaveBeenCalledTimes(1);
    expect(sheet).not.toHaveBeenCalled();
    expect(layersOf(history.state, history.address)).toBe(1);

    history.move(layers, -1);
    expect(sheet).toHaveBeenCalledTimes(1);
    expect(history.index).toBe(0);
  });

  it('gives a layer that stays open on back, such as a busy dialog, its entry again', () => {
    const history = new History();
    const layers = started(history);
    const cancel = vi.fn();
    layers.open(cancel);
    history.move(layers, -1);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(layersOf(history.state, history.address)).toBe(1);
    history.move(layers, -1);
    expect(cancel).toHaveBeenCalledTimes(2);
  });

  it('opens a layer that comes while a move is under way once the move is made', () => {
    const history = new History();
    const layers = started(history);
    const first = layers.open(vi.fn());
    // A dialog's button closes the sheet and opens a question in the same tap.
    first();
    layers.open(vi.fn());
    history.settle(layers);
    expect(layersOf(history.state, history.address)).toBe(1);
    expect(
      history.entries.filter((entry) => layersOf(entry.state, entry.address) > 0),
    ).toHaveLength(1);
  });

  it('goes back past the entry of a layer that a navigation left behind', () => {
    const history = new History();
    const layers = started(history);
    const close = layers.open(vi.fn());
    // A view chosen in the picker: a new screen over the picker's entry, and the picker closed.
    history.navigate('#/models/m/views/w');
    close();
    expect(history.asked).toEqual([]);
    history.move(layers, -1);
    // The entry of the picker stands for a layer that is no longer open: one back reaches the view.
    expect(history.index).toBe(0);
    expect(history.address).toBe('#/models/m/views/v');
  });

  it('does not open again what back closed when the user goes forward', () => {
    const history = new History();
    const layers = started(history);
    const closes: (() => void)[] = [];
    const cancel = vi.fn(() => {
      closes[0]?.();
    });
    closes.push(layers.open(cancel));
    history.move(layers, -1);
    history.move(layers, 1);
    expect(history.index).toBe(0);
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it('leaves the entries of layers that a reload closed', () => {
    const history = new History();
    history.pushState({ webarchiLayers: 1, webarchiLayersAt: history.address });
    history.pushState({ webarchiLayers: 2, webarchiLayersAt: history.address });
    const layers = started(history);
    expect(history.asked).toEqual([-2]);
    history.settle(layers);
    expect(history.index).toBe(0);
  });

  it('keeps no entries before it starts and after it stops, as in the classic shell', () => {
    const history = new History();
    const layers = backLayers(history);
    const close = layers.open(vi.fn());
    expect(history.entries).toHaveLength(1);
    layers.start();
    expect(layersOf(history.state, history.address)).toBe(1);
    layers.stop();
    expect(history.asked).toEqual([-1]);
    close();
    history.settle(layers);
    expect(history.index).toBe(0);
    expect(history.asked).toEqual([]);
  });
});
