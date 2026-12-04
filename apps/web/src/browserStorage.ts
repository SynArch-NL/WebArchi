// What the web keeps in the browser (#301; ADR-0016, "What the browser keeps"): this module alone
// reads and writes `localStorage`, and the lint rule of the web refuses it, `sessionStorage`, and
// the `storage` event anywhere else. `STORED` is the list of every key, each marked as a preference
// or as content of a model; the web keeps nothing in `sessionStorage`.
//
// - A preference is the browser's, for whoever uses it, as Archi keeps its preferences for an
//   installation: it says how the web shows and asks, and nothing of a model. None is kept per
//   user: that would leave a record per user in a shared browser, and a preference that should
//   follow a user belongs with the user, at the app-api.
// - Content is the signed-in user's and goes with the session: what was copied, which views were
//   opened, what was typed about a model. A preference that also holds something of a model names
//   how to take that out (`withoutContent`), so that the rest stays.
//
// The browser's content is of one user, whose ID is under `USER_KEY` while it is there. The session
// (session/session.ts) says whose the browser is with `keepContentOf`, whenever a session begins,
// ends, or is read: for nobody, or for another user than the content is of, every key under
// `webarchi.` that is not a preference of the list goes, also one that this version does not know,
// and the modules forget what they hold of a model in the page's memory (`forgetAtSessionEnd`).
// Another tab of the browser hears of it by the `storage` event (`onSessionElsewhere`).
//
// A browser whose storage is blocked or full keeps nothing or less: reading answers nothing and
// writing answers false, and each module falls back to its defaults.

/** A key of the browser's storage. */
interface Stored {
  readonly key: string;
  /** A preference of the browser, which stays, or content of a model, which goes with the session. */
  readonly holds: 'preference' | 'content';
  /** One value per model: the key ends with the model's ID. */
  readonly perModel?: true;
  /** For a preference that also holds something of a model: its value without that. */
  readonly withoutContent?: (value: unknown) => unknown;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** An object without one of its members. */
const without = (member: string) => (value: unknown) =>
  isRecord(value)
    ? Object.fromEntries(Object.entries(value).filter(([name]) => name !== member))
    : value;

/** The ID of a view's tab in the workbench's layout (`viewPanelId` of workbench/layout.ts). */
const VIEW_TAB = 'view:';
/** The key of a specialization among the entries of "New" (`profileKey` of touch/newEntries.ts). */
const PROFILE_ENTRY = 'profile:';

/**
 * The workbench's layout with every tab of a view replaced by a tab of no view, without its name,
 * its view, and its model: the workbench closes such a tab when it opens, as it closes the tabs of
 * another model, so that the arrangement of the panels stays and nothing of a model does. The
 * layout is dockview's own format, so the IDs are replaced wherever it names them.
 */
function withViewsClosed(layout: unknown): unknown {
  if (!isRecord(layout) || !isRecord(layout.panels)) {
    return layout;
  }
  const closed = new Map(
    Object.keys(layout.panels)
      .filter((id) => id.startsWith(VIEW_TAB))
      .map((id, index) => [id, `${VIEW_TAB}closed-${String(index + 1)}`]),
  );
  if (closed.size === 0) {
    return layout;
  }
  const renamed = (value: unknown): unknown => {
    if (typeof value === 'string') {
      return closed.get(value) ?? value;
    }
    if (Array.isArray(value)) {
      return value.map(renamed);
    }
    if (isRecord(value)) {
      return Object.fromEntries(
        Object.entries(value).map(([name, member]) => [closed.get(name) ?? name, renamed(member)]),
      );
    }
    return value;
  };
  const whole = renamed(layout) as Record<string, unknown>;
  const panels = whole.panels as Record<string, unknown>;
  for (const tab of closed.values()) {
    const panel = panels[tab];
    panels[tab] = {
      id: tab,
      ...(isRecord(panel) && typeof panel.contentComponent === 'string'
        ? { contentComponent: panel.contentComponent }
        : {}),
      params: {},
    };
  }
  return whole;
}

/**
 * Every key that the web keeps in the browser. A key under `webarchi.` that is not listed here is
 * removed with the content when a session ends.
 */
export const STORED = {
  /** The shell that the browser shows, classic or touch (shells/shell.ts). */
  shell: { key: 'webarchi.shell', holds: 'preference' },
  /** The grid and snapping of the views (views/grid.ts). */
  grid: { key: 'webarchi.diagram.grid.v1', holds: 'preference' },
  /** The answer that Paste Special chose last (views/pasteSpecial.ts). */
  pasteSpecial: { key: 'webarchi.pasteSpecial', holds: 'preference' },
  /**
   * The arrangement of the workbench's panels (workbench/layout.ts). It also holds the tabs of the
   * views that were open, with their names: those are closed when a session ends.
   */
  layout: {
    key: 'webarchi.workbench.layout.v1',
    holds: 'preference',
    withoutContent: withViewsClosed,
  },
  /** Whether the model tree follows the view's selection (workbench/WorkbenchContext.tsx). */
  treeLinked: { key: 'webarchi.tree.linked', holds: 'preference' },
  /**
   * The options of Find/Replace (dialog/FindReplaceDialog.tsx). The texts searched for and replaced
   * with are never stored: the dialog forgets its histories when a session ends.
   */
  findReplace: { key: 'webarchi.findReplace', holds: 'preference' },
  /** The Validator's rules that are off (model/validatorRules.ts). */
  validatorRules: { key: 'webarchi.validator.rules', holds: 'preference' },
  /** Whether documentation shows as its Markdown preview (model/markdownPreview.ts). */
  markdownPreview: { key: 'webarchi.properties.markdown', holds: 'preference' },
  /** The viewpoint, one of ArchiMate's, and the option of Generate View (views/generateView.tsx). */
  generateView: { key: 'webarchi.generateView', holds: 'preference' },
  /** The options of the import into the open model (exchange/importModel.ts). */
  modelImport: { key: 'webarchi.modelImport', holds: 'preference' },
  /**
   * The options of the exchange export (exchange/exportExchange.ts). The Dublin Core metadata that
   * the user typed for a model goes when a session ends.
   */
  exchangeExport: {
    key: 'webarchi.exchangeExport',
    holds: 'preference',
    withoutContent: without('metadata'),
  },
  /**
   * The options of the CSV export (exchange/csv.ts). The prefix of the file names, which the user
   * typed for a model, goes when a session ends.
   */
  csvExport: { key: 'webarchi.csvExport', holds: 'preference', withoutContent: without('prefix') },
  /**
   * The entries of the touch shell's "New" used last (touch/newEntries.ts). The specializations
   * among them are a model's and go when a session ends; the types of ArchiMate stay.
   */
  recentTypes: {
    key: 'webarchi.touch.recentTypes',
    holds: 'preference',
    withoutContent: (value) =>
      Array.isArray(value)
        ? value.filter((entry) => !(typeof entry === 'string' && entry.startsWith(PROFILE_ENTRY)))
        : value,
  },
  /** The views of a model opened last in the touch shell, by their IDs (touch/recentViews.ts). */
  recentViews: { key: 'webarchi.touch.recentViews.', holds: 'content', perModel: true },
  /** The copy of components of a view, as the app-api answered it (views/clipboard.ts). */
  clipboard: { key: 'webarchi.clipboard', holds: 'content' },
} as const satisfies Record<string, Stored>;

export type StoredName = keyof typeof STORED;
type PerModel = {
  [Name in StoredName]: (typeof STORED)[Name] extends { readonly perModel: true } ? Name : never;
}[StoredName];
/** The model of a key that is kept per model; nothing for any other key. */
type Of<Name extends StoredName> = Name extends PerModel ? [modelId: string] : [];

/** Everything the web keeps is under this prefix. */
const PREFIX = 'webarchi.';
/** The user whose content the browser holds, by ID; absent when it holds nobody's. */
const USER_KEY = 'webarchi.session.user';

const keyOf = (name: StoredName, of: readonly string[]) => STORED[name].key + (of[0] ?? '');

/** The value under a key, when the browser has one and lets it be read. */
export function readStored<Name extends StoredName>(
  name: Name,
  ...of: Of<Name>
): string | undefined {
  try {
    return window.localStorage.getItem(keyOf(name, of)) ?? undefined;
  } catch {
    return undefined;
  }
}

/** The value under a key as the JSON it is; nothing when there is none or it is no JSON. */
export function readStoredJson<Name extends StoredName>(name: Name, ...of: Of<Name>): unknown {
  const value = readStored(name, ...of);
  if (value === undefined) {
    return undefined;
  }
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return undefined;
  }
}

/** Keeps a value; answers whether the browser took it. */
export function writeStored<Name extends StoredName>(
  name: Name,
  value: string,
  ...of: Of<Name>
): boolean {
  try {
    window.localStorage.setItem(keyOf(name, of), value);
    return true;
  } catch {
    return false;
  }
}

/** Keeps a value as JSON; answers whether the browser took it. */
export function writeStoredJson<Name extends StoredName>(
  name: Name,
  value: unknown,
  ...of: Of<Name>
): boolean {
  try {
    return writeStored(name, JSON.stringify(value), ...of);
  } catch {
    return false;
  }
}

/** Removes what is kept under a key. */
export function removeStored<Name extends StoredName>(name: Name, ...of: Of<Name>): void {
  try {
    window.localStorage.removeItem(keyOf(name, of));
  } catch {
    // Blocked storage holds nothing.
  }
}

const changeListeners = new Map<StoredName, Set<() => void>>();

/** Calls `listener` whenever another tab of the browser changed what is kept under a key. */
export function onStoredChange(name: StoredName, listener: () => void): () => void {
  const listeners = changeListeners.get(name) ?? new Set();
  changeListeners.set(name, listeners);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The user of the content, for a browser whose storage cannot be read. */
let userHere: string | undefined;

function contentUser(): string | undefined {
  try {
    return window.localStorage.getItem(USER_KEY) ?? undefined;
  } catch {
    return userHere;
  }
}

const forgetters = new Set<() => void>();

/**
 * Registers what a module forgets when a session ends: what it holds of a model in the page's
 * memory, outside the components, which go with the screens.
 */
export function forgetAtSessionEnd(forget: () => void): void {
  forgetters.add(forget);
}

function forgetHere(): void {
  for (const forget of forgetters) {
    forget();
  }
}

const preferences = new Map<string, Stored>(
  Object.values<Stored>(STORED)
    .filter((stored) => stored.holds === 'preference')
    .map((stored) => [stored.key, stored]),
);

/** Removes the content of a model from the browser's storage: every key that is no preference. */
function removeContent(): void {
  let keys: string[];
  try {
    const storage = window.localStorage;
    keys = Array.from({ length: storage.length }, (_, index) => storage.key(index)).filter(
      (key): key is string => key?.startsWith(PREFIX) === true && key !== USER_KEY,
    );
  } catch {
    return;
  }
  for (const key of keys) {
    try {
      const preference = preferences.get(key);
      if (preference === undefined) {
        window.localStorage.removeItem(key);
      } else if (preference.withoutContent !== undefined) {
        const value = window.localStorage.getItem(key);
        if (value !== null) {
          let rest: string | undefined;
          try {
            rest = JSON.stringify(preference.withoutContent(JSON.parse(value)));
          } catch {
            // A value that cannot be read cannot be shown to hold nothing of a model.
          }
          if (rest === undefined) {
            window.localStorage.removeItem(key);
          } else if (rest !== value) {
            window.localStorage.setItem(key, rest);
          }
        }
      }
    } catch {
      // What cannot be rewritten must not stay as it was.
      try {
        window.localStorage.removeItem(key);
      } catch {
        // Blocked storage holds nothing.
      }
    }
  }
}

/**
 * Says whose the browser is from here on: the user of the session, or nobody. Unless the content
 * that the browser holds is that user's already, the content goes, from the storage and from the
 * page's memory; the preferences stay.
 */
export function keepContentOf(userId: string | undefined): void {
  if (userId !== undefined && contentUser() === userId) {
    return;
  }
  removeContent();
  forgetHere();
  userHere = userId;
  try {
    if (userId === undefined) {
      window.localStorage.removeItem(USER_KEY);
    } else {
      window.localStorage.setItem(USER_KEY, userId);
    }
  } catch {
    // Blocked storage holds no content either.
  }
}

const sessionListeners = new Set<(userId: string | undefined) => void>();

/**
 * Calls `listener` when another tab of the browser said whose the browser is: after a sign-out or
 * a sign-in there, with the user it named, or nobody. This page has forgotten what it held of a
 * model by then.
 */
export function onSessionElsewhere(listener: (userId: string | undefined) => void): () => void {
  sessionListeners.add(listener);
  return () => {
    sessionListeners.delete(listener);
  };
}

function nameOfKey(key: string): StoredName | undefined {
  return (Object.keys(STORED) as StoredName[]).find((name) => {
    const stored: Stored = STORED[name];
    return stored.perModel === true ? key.startsWith(stored.key) : key === stored.key;
  });
}

if (typeof window !== 'undefined') {
  // The one listener to what other tabs write. A storage that was emptied as a whole has no key.
  window.addEventListener('storage', (event) => {
    const { key } = event;
    if (key === null || key === USER_KEY) {
      const user = contentUser();
      if (key === null || user !== userHere) {
        userHere = user;
        forgetHere();
        for (const listener of sessionListeners) {
          listener(user);
        }
      }
    }
    const names =
      key === null
        ? [...changeListeners.keys()]
        : [nameOfKey(key)].filter((name) => name !== undefined);
    for (const name of names) {
      for (const listener of changeListeners.get(name) ?? []) {
        listener();
      }
    }
  });
  userHere = contentUser();
}
