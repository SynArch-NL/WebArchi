// @vitest-environment happy-dom

// The back of Modern UI (#220): the entry that the open layers keep in the browser's history, over
// a history that the test moves through as a browser would, and the links that take its place.

import { describe, expect, it, vi } from 'vitest';

import {
  backLayers,
  layersOf,
  linkWithinPage,
  type BackLayers,
} from '../src/shells/backLayers.tsx';

/** A browser's history of one document: its entries, and a move through them that comes later. */
class History {
  entries: { state: unknown; address: string }[] = [{ state: null, address: '#/models/m/views/v' }];
  index = 0;
  /** The moves that the page asked for, which the browser makes after the page's task. */
  asked: number[] = [];
  /** The page's work deferred to the end of its task. */
  tasks: (() => void)[] = [];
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
  /** A screen that takes the place of the current entry. */
  replace(address: string): void {
    this.entries[this.index] = { state: null, address };
  }
  /** A screen in a new entry, as a change of the hash or a link that the page lets the browser follow. */
  assign(address: string): void {
    this.entries = [...this.entries.slice(0, this.index + 1), { state: null, address }];
    this.index += 1;
  }
  go(delta: number): void {
    this.asked.push(delta);
  }
  /** Ends the page's task: its deferred work. */
  end(): void {
    while (this.tasks.length > 0) {
      this.tasks.shift()?.();
    }
  }
  /** Ends the page's task and makes the moves that it asked for, each with its `popstate`. */
  settle(layers: BackLayers): void {
    this.end();
    while (this.asked.length > 0) {
      const delta = this.asked.shift() ?? 0;
      this.index = Math.min(Math.max(this.index + delta, 0), this.entries.length - 1);
      layers.moved();
      this.end();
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
  const layers = backLayers(history, undefined, (task) => {
    history.tasks.push(task);
  });
  layers.start();
  return layers;
}

describe('the layers of back', () => {
  it('knows the entry of layers at its own address, and nothing else', () => {
    const at = '#/models/m';
    expect(layersOf({ webarchiLayers: 1, webarchiLayersAt: at }, at)).toBe(1);
    expect(layersOf({ webarchiLayers: 2, webarchiLayersAt: at }, at)).toBe(1);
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
    history.end();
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
    history.assign('#/models/m/views/v');
    const layers = started(history);
    const cancel = vi.fn();
    const close = layers.open(cancel);
    history.end();
    expect(history.index).toBe(2);
    close();
    history.end();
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
    history.end();
    // One entry for both.
    expect(history.entries).toHaveLength(2);
    expect(layersOf(history.state, history.address)).toBe(1);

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
    history.end();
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
    history.end();
    // A dialog's button closes the sheet and opens a question in the same tap.
    first();
    history.end();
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
    history.end();
    // A link followed past the page's handlers: a new screen over the layer's entry, and the layer
    // closed.
    history.assign('#/models/m/views/w');
    close();
    history.end();
    expect(history.asked).toEqual([]);
    history.move(layers, -1);
    // The entry of the picker stands for a layer that is no longer open: one back reaches the view.
    expect(history.index).toBe(0);
    expect(history.address).toBe('#/models/m/views/v');
  });

  it("leaves no entry between two screens when a screen takes the place of the layers' entry", () => {
    const history = new History();
    const layers = started(history);
    const closes = [layers.open(vi.fn()), layers.open(vi.fn())];
    history.end();
    // A view opened from a sheet over the view picker: the view takes the entry's place, and both
    // layers close.
    history.replace('#/models/m/views/w');
    closes.forEach((close) => {
      close();
    });
    history.end();
    expect(history.asked).toEqual([]);
    expect(history.entries).toHaveLength(2);
    history.move(layers, -1);
    expect(history.address).toBe('#/models/m/views/v');
    // Forward reaches the later screen again.
    history.move(layers, 1);
    expect(history.address).toBe('#/models/m/views/w');
    expect(history.asked).toEqual([]);
  });

  it("opens a screen from the layers' entry in its place, and otherwise in a new entry", () => {
    const history = new History();
    const layers = started(history);
    expect(layers.holdsEntry()).toBe(false);
    layers.navigate('#/models/m/views/w');
    expect(history.entries.map((entry) => entry.address)).toEqual([
      '#/models/m/views/v',
      '#/models/m/views/w',
    ]);
    const close = layers.open(vi.fn());
    history.end();
    expect(layers.holdsEntry()).toBe(true);
    layers.navigate('#/models/m/views/x');
    close();
    history.settle(layers);
    expect(history.entries.map((entry) => entry.address)).toEqual([
      '#/models/m/views/v',
      '#/models/m/views/w',
      '#/models/m/views/x',
    ]);
  });

  it('opens a screen asked while the layers take their entry away once that is done', () => {
    const history = new History();
    const layers = started(history);
    const close = layers.open(vi.fn());
    history.end();
    // A link tapped while a name is edited: the blur closes the editor, whose entry goes, and the
    // link is followed before that move is made.
    close();
    history.end();
    expect(history.asked).toEqual([-1]);
    expect(layers.holdsEntry()).toBe(true);
    layers.navigate('#/');
    expect(history.address).toBe('#/models/m/views/v');
    history.settle(layers);
    expect(history.entries.map((entry) => entry.address)).toEqual(['#/models/m/views/v', '#/']);
    expect(history.index).toBe(1);
    // Back returns to the view, and forward to the library.
    history.move(layers, -1);
    expect(history.address).toBe('#/models/m/views/v');
    history.move(layers, 1);
    expect(history.address).toBe('#/');
  });

  it('hands a navigation that waits for a move to the shell that stops', () => {
    const history = new History();
    const layers = started(history);
    const close = layers.open(vi.fn());
    history.end();
    close();
    history.end();
    layers.navigate('#/');
    expect(layers.stop()).toBe('#/');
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
    history.end();
    history.move(layers, -1);
    history.move(layers, 1);
    expect(history.index).toBe(0);
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it('leaves the entries of layers that a reload closed', () => {
    const history = new History();
    history.pushState({ webarchiLayers: 1, webarchiLayersAt: history.address });
    history.pushState({ webarchiLayers: 1, webarchiLayersAt: history.address });
    const layers = started(history);
    history.settle(layers);
    expect(history.index).toBe(0);
  });

  it('keeps no entries before it starts and after it stops, as in the classic shell', () => {
    const history = new History();
    const layers = backLayers(history, undefined, (task) => {
      history.tasks.push(task);
    });
    const close = layers.open(vi.fn());
    history.end();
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

describe('a link within the page', () => {
  /** The address that a click on a link follows within the page, if any. */
  function follows(attributes: Record<string, string>, init: MouseEventInit = {}) {
    const link = document.createElement('a');
    for (const [name, value] of Object.entries(attributes)) {
      link.setAttribute(name, value);
    }
    const text = document.createElement('span');
    link.append(text);
    document.body.append(link);
    let address: string | undefined;
    link.addEventListener('click', (event) => {
      address = linkWithinPage(event);
      event.preventDefault();
    });
    text.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...init }));
    link.remove();
    return address;
  }

  it('is a plain click on a link to another hash of this page', () => {
    window.location.hash = '#/models/m';
    expect(follows({ href: '#/' })).toBe(new URL('#/', window.location.href).href);
  });

  it('is not a click that opens elsewhere, the same place, or another page', () => {
    window.location.hash = '#/models/m';
    expect(follows({ href: '#/' }, { ctrlKey: true })).toBeUndefined();
    expect(follows({ href: '#/' }, { button: 1 })).toBeUndefined();
    expect(follows({ href: '#/', target: '_blank' })).toBeUndefined();
    expect(follows({ href: '#/', download: '' })).toBeUndefined();
    expect(follows({ href: '#/models/m' })).toBeUndefined();
    expect(follows({ href: 'https://example.org/#/' })).toBeUndefined();
    expect(follows({ href: '/other#/' })).toBeUndefined();
  });
});
