// The back of Modern UI (#220): a phone's back button or gesture, and a browser's back, first
// cancel what is under way on the screen, and only then leave it. What is under way is a layer: a
// dialog, a sheet, a picker, a menu, a name being edited, or a text being typed.
//
// While layers are open, the browser's history has one entry for them, above the entry of the
// screen and with its address, so that back from it changes no route. Back then cancels the topmost
// layer, as Escape does, and the entry comes again while other layers stay open, so that each back
// cancels one. When the last layer closes otherwise, the entry goes again, so that the next back
// leaves the screen at once. The layers keep the entry (`layersOf`) whenever a layer opens or
// closes and after each move through the history.
//
// A screen opened from the layers' entry takes that entry's place, both by `navigate` in
// `routing.ts` and by a link within the page, so that no entry of layers stays behind between two
// screens, where forward would meet it. One asked while the layers take their entry away waits
// until that move is made, which would otherwise undo it. An entry of layers that no layer is open
// for, such as one that another change of the address left, is passed at once.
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
 * Whether an entry of the history, with its `state` at `address`, is the entry of open layers: 1 if
 * so, 0 for the entry of a screen. An entry is one only at the address it was made at, should a state
 * outlive a change of the address.
 */
export function layersOf(state: unknown, address: string): number {
  if (typeof state !== 'object' || state === null || !(KEY in state)) {
    return 0;
  }
  const { [KEY]: count, [AT]: at } = state as Record<string, unknown>;
  return typeof count === 'number' && Number.isInteger(count) && count > 0 && at === address
    ? 1
    : 0;
}

/** The part of the browser's history that the layers use, with the address of its entry. */
export interface LayerHistory {
  readonly state: unknown;
  readonly address: string;
  pushState(data: unknown, unused: string): void;
  go(delta: number): void;
  /** Opens another place of the page in a new entry. */
  assign(address: string): void;
  /** Opens another place of the page in the current entry's place. */
  replace(address: string): void;
}

/** The open layers of a page, with their entries in its history. */
export interface BackLayers {
  /** Opens a layer, which `cancel` closes on back; answers the function that closes it. */
  open(cancel: () => void): () => void;
  /** Takes in a move through the history (`popstate`): back cancels the layers above the entry. */
  moved(): void;
  /**
   * Opens another place of the page: in the layers' entry's place when it is current, and once a
   * move of the layers is made when one is under way, which would otherwise undo it.
   */
  navigate(address: string): void;
  /** Whether a navigation within the page has to go through `navigate`. */
  holdsEntry(): boolean;
  /** Starts keeping the entries, which `stop` takes away again. */
  start(): void;
  /**
   * Stops; answers a navigation that still waits for a move of the layers under way, which the
   * caller opens once that move is made.
   */
  stop(): string | undefined;
}

/**
 * The layers of a page over its `history`. `run` runs a layer's cancel, which the provider makes
 * synchronous, so that the layer has closed when it returns. `defer` runs the keeping of the entry
 * after the layers that open and close together, such as the sheets that one change closes.
 */
export function backLayers(
  history: LayerHistory,
  run: (cancel: () => void) => void = (cancel) => {
    cancel();
  },
  defer: (task: () => void) => void = queueMicrotask,
): BackLayers {
  const layers: { readonly cancel: () => void }[] = [];
  /** The moves through the history asked here, whose `popstate` is still to come. */
  let moving = 0;
  let cancelling = false;
  let started = false;
  /** Gives open layers their entry, and takes it away when none is open. */
  let deferred = false;
  /** A navigation asked while a move of the layers was under way. */
  let waiting: string | undefined;
  const open = (address: string) => {
    if (layersOf(history.state, history.address) > 0) {
      history.replace(address);
    } else {
      history.assign(address);
    }
  };
  const sync = () => {
    if (!started || moving > 0 || cancelling) {
      return;
    }
    const shown = layersOf(history.state, history.address);
    const wanted = layers.length > 0 ? 1 : 0;
    if (wanted > shown) {
      history.pushState({ [KEY]: 1, [AT]: history.address }, '');
    } else if (wanted < shown) {
      moving += 1;
      history.go(-1);
    }
  };
  /** Keeps the entry once the layers that open or close together have done so. */
  const later = () => {
    if (!deferred) {
      deferred = true;
      defer(() => {
        deferred = false;
        sync();
      });
    }
  };
  return {
    open(cancel) {
      const layer = { cancel };
      layers.push(layer);
      later();
      return () => {
        const index = layers.indexOf(layer);
        if (index >= 0) {
          layers.splice(index, 1);
          later();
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
        if (moving === 0 && waiting !== undefined) {
          const address = waiting;
          waiting = undefined;
          open(address);
        }
        return;
      }
      // Back past the layers' entry cancels the topmost layer. The entry comes again for the layers
      // that stay open: those under it, or one that refused, such as a dialog that is busy.
      const topmost = layers.at(-1);
      if (topmost !== undefined && layersOf(history.state, history.address) === 0) {
        cancelling = true;
        try {
          run(topmost.cancel);
        } finally {
          cancelling = false;
        }
      }
      sync();
    },
    navigate(address) {
      if (started && moving > 0) {
        waiting = address;
      } else {
        open(address);
      }
    },
    holdsEntry() {
      return started && (moving > 0 || layersOf(history.state, history.address) > 0);
    },
    start() {
      started = true;
      moving = 0;
      sync();
    },
    stop() {
      // The layers' entry goes with the shell, unless a move back past it is under way.
      const leave = started && moving === 0 && layersOf(history.state, history.address) > 0;
      started = false;
      if (leave) {
        history.go(-1);
      }
      // A navigation still waiting for a move under way goes to the caller, to open after it.
      const after = waiting;
      waiting = undefined;
      return after;
    },
  };
}

const BackLayersContext = createContext<BackLayers | undefined>(undefined);

/** The layers of the shell that provides them, which a navigation of the page goes through. */
let current: BackLayers | undefined;

/**
 * Opens another place of the page, such as a screen (`navigate` in `routing.ts`): through the layers
 * where a shell provides them (`BackLayers.navigate`), and in a new entry otherwise.
 */
export function openWithinPage(address: string): void {
  if (current === undefined) {
    window.location.hash = address;
  } else {
    current.navigate(address);
  }
}

/**
 * The address that a click follows to another place of this page, such as a link to another screen:
 * a plain click on a link of this page with another hash, not one that a handler prevented or that
 * opens elsewhere.
 */
export function linkWithinPage(event: MouseEvent): string | undefined {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey ||
    !(event.target instanceof Element)
  ) {
    return undefined;
  }
  const link = event.target.closest('a[href]');
  if (
    !(link instanceof HTMLAnchorElement) ||
    (link.target !== '' && link.target !== '_self') ||
    link.hasAttribute('download')
  ) {
    return undefined;
  }
  const to = new URL(link.href);
  const here = new URL(window.location.href);
  return to.origin === here.origin &&
    to.pathname === here.pathname &&
    to.search === here.search &&
    to.hash !== here.hash
    ? link.href
    : undefined;
}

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
        assign: (address) => {
          window.location.assign(address);
        },
        replace: (address) => {
          window.location.replace(address);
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
    // A link within the page, followed from the layers' entry, takes that entry's place, as
    // `navigate` does, once the page's own handlers have let it be followed.
    const clicked = (event: MouseEvent) => {
      const address = linkWithinPage(event);
      if (address !== undefined && layers.holdsEntry()) {
        event.preventDefault();
        layers.navigate(address);
      }
    };
    window.addEventListener('popstate', moved);
    window.addEventListener('click', clicked);
    layers.start();
    current = layers;
    return () => {
      window.removeEventListener('popstate', moved);
      window.removeEventListener('click', clicked);
      if (current === layers) {
        current = undefined;
      }
      const after = layers.stop();
      if (after !== undefined) {
        window.addEventListener(
          'popstate',
          () => {
            window.location.assign(after);
          },
          { once: true },
        );
      }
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
