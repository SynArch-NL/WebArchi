// The back of Modern UI (#220): a phone's back button or gesture, and a browser's back, first
// cancel what is under way on the screen, and only then leave it. What is under way is a layer: a
// dialog, a sheet, a picker, a menu, a name being edited, or a text being typed.
//
// Each open layer has an entry of its own in the browser's history, above the entry of the screen
// and with its address, so that back from it changes no route. Back then cancels the topmost layer,
// as Escape does, and a layer that closes otherwise takes its entry away again, so that the next
// back leaves the screen at once. An entry tells how many layers it stands for (`layersOf`), and
// the layers keep that number equal to the number of open layers whenever a layer opens or closes
// and after each move through the history.
//
// A screen opened from a layer's entry takes that entry's place (`navigate` in `routing.ts`). A
// change of the address that adds an entry over it, such as a link, leaves the layer's entry below
// it; back passes such an entry at once, as it stands for layers no longer open.
//
// The touch shell provides the layers (`BackLayersProvider`), and its react-aria overlays take part
// through `touch/BackLayer.tsx`, which keeps react-aria out of what the classic shell loads. Without
// the provider, as in the classic shell, a layer has no entry, and back navigates as it always did.

import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { flushSync } from 'react-dom';

const KEY = 'webarchiLayers';
const AT = 'webarchiLayersAt';

/**
 * How many layers an entry of the history stands for, with its `state` at `address`: none for the
 * entry of a screen. An entry stands for layers only at the address it was made at, should a state
 * outlive a change of the address.
 */
export function layersOf(state: unknown, address: string): number {
  if (typeof state !== 'object' || state === null || !(KEY in state)) {
    return 0;
  }
  const { [KEY]: count, [AT]: at } = state as Record<string, unknown>;
  return typeof count === 'number' && Number.isInteger(count) && count > 0 && at === address
    ? count
    : 0;
}

/** The part of the browser's history that the layers use, with the address of its entry. */
export interface LayerHistory {
  readonly state: unknown;
  readonly address: string;
  pushState(data: unknown, unused: string): void;
  go(delta: number): void;
}

/** The open layers of a page, with their entries in its history. */
export interface BackLayers {
  /** Opens a layer, which `cancel` closes on back; answers the function that closes it. */
  open(cancel: () => void): () => void;
  /** Takes in a move through the history (`popstate`): back cancels the layers above the entry. */
  moved(): void;
  /** Starts keeping the entries, which `stop` takes away again. */
  start(): void;
  stop(): void;
}

/**
 * The layers of a page over its `history`. `run` runs a layer's cancel, which the provider makes
 * synchronous, so that the layer has closed when it returns.
 */
export function backLayers(
  history: LayerHistory,
  run: (cancel: () => void) => void = (cancel) => {
    cancel();
  },
): BackLayers {
  const layers: { readonly cancel: () => void }[] = [];
  /** The moves through the history asked here, whose `popstate` is still to come. */
  let moving = 0;
  let cancelling = false;
  let started = false;
  /** Gives the entry as many layers as are open: an entry for each new one, back past each closed one. */
  const sync = () => {
    if (!started || moving > 0 || cancelling) {
      return;
    }
    const shown = layersOf(history.state, history.address);
    if (layers.length > shown) {
      for (let count = shown + 1; count <= layers.length; count += 1) {
        history.pushState({ [KEY]: count, [AT]: history.address }, '');
      }
    } else if (layers.length < shown) {
      moving += 1;
      history.go(layers.length - shown);
    }
  };
  return {
    open(cancel) {
      const layer = { cancel };
      layers.push(layer);
      sync();
      return () => {
        const index = layers.indexOf(layer);
        if (index >= 0) {
          layers.splice(index, 1);
          sync();
        }
      };
    },
    moved() {
      if (!started) {
        return;
      }
      if (moving > 0) {
        moving -= 1;
        sync();
        return;
      }
      // Back past the entries of layers cancels them, the topmost first. A layer that stays open,
      // such as a dialog that is busy, gets its entry again.
      const above = layers.slice(layersOf(history.state, history.address)).reverse();
      cancelling = true;
      try {
        for (const layer of above) {
          run(layer.cancel);
        }
      } finally {
        cancelling = false;
      }
      sync();
    },
    start() {
      started = true;
      moving = 0;
      sync();
    },
    stop() {
      // The entries of the layers go with the shell, unless a move back past them is under way.
      const shown = layersOf(history.state, history.address);
      const leave = started && moving === 0 && shown > 0;
      started = false;
      if (leave) {
        history.go(-shown);
      }
    },
  };
}

const BackLayersContext = createContext<BackLayers | undefined>(undefined);

/** Gives the layers of the screens within it their entries in the browser's history. */
export function BackLayersProvider({ children }: { children: ReactNode }) {
  const [layers] = useState(() =>
    backLayers(
      {
        get state(): unknown {
          return window.history.state as unknown;
        },
        get address() {
          return window.location.href;
        },
        pushState: (data, unused) => {
          window.history.pushState(data, unused);
        },
        go: (delta) => {
          window.history.go(delta);
        },
      },
      (cancel) => {
        flushSync(cancel);
      },
    ),
  );
  useEffect(() => {
    const moved = () => {
      layers.moved();
    };
    window.addEventListener('popstate', moved);
    layers.start();
    return () => {
      window.removeEventListener('popstate', moved);
      layers.stop();
    };
  }, [layers]);
  return <BackLayersContext.Provider value={layers}>{children}</BackLayersContext.Provider>;
}

/** A layer that is open while `active`, and that back cancels by `cancel`. */
export function useBackLayer(active: boolean, cancel: () => void): void {
  const layers = useContext(BackLayersContext);
  const latest = useRef(cancel);
  useLayoutEffect(() => {
    latest.current = cancel;
  });
  useLayoutEffect(() => {
    if (!active || layers === undefined) {
      return undefined;
    }
    return layers.open(() => {
      latest.current();
    });
  }, [active, layers]);
}

/**
 * The layer of a modal `<dialog>`: back cancels it as Escape does, by its `cancel` event, and closes
 * it when that event is not prevented.
 */
export function useDialogBackLayer(dialog: RefObject<HTMLDialogElement | null>): void {
  useBackLayer(true, () => {
    const element = dialog.current;
    if (
      element?.open === true &&
      element.dispatchEvent(new Event('cancel', { cancelable: true }))
    ) {
      element.close();
    }
  });
}
