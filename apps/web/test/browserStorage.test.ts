// @vitest-environment happy-dom

// What the web keeps in the browser (browserStorage.ts; #301, ADR-0016): the list of its keys,
// what stays and what goes when the browser is another user's or nobody's, what the modules forget
// from the page's memory then, a page and a storage that name different users, and a browser whose
// storage is blocked or refuses writes.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  forgetAtSessionEnd,
  keepContentOf,
  onSessionElsewhere,
  onStoredChange,
  readStored,
  readStoredJson,
  removeStored,
  STORED,
  writeStored,
  writeStoredJson,
} from '../src/browserStorage.ts';
import { csvExportOptions, setCsvExportOptions } from '../src/exchange/csv.ts';
import { exchangeExportOptions, setExchangeExportOptions } from '../src/exchange/exportExchange.ts';
import { markDeleted, markLostAccess, takeLostAccess } from '../src/model/lostAccess.ts';
import { markCreated, wasCreated } from '../src/model/newModel.ts';
import { peekHandover, provideHandover, resetShell, switchShell } from '../src/shells/shell.ts';
import { profileKey, recentTypes, rememberType, typeKey } from '../src/touch/newEntries.ts';
import { recentViews, rememberView } from '../src/touch/recentViews.ts';
import {
  copyToPaste,
  heldCopy,
  holdCopy,
  holdCopyOf,
  onCopyChange,
} from '../src/views/clipboard.ts';
import { painterSource, setPainterSource } from '../src/views/formatPainter.ts';
import { textMeasure } from '../src/views/textMeasure.ts';
import { savedLayout, viewPanelId } from '../src/workbench/layout.ts';

const USER_KEY = 'webarchi.session.user';
const ALICE = 'user-alice';
const BOB = 'user-bob';

const snapshot = {
  model: 'm1',
  viewClass: 'ArchimateDiagramModel',
  objects: [],
  connections: [],
  concepts: [],
  profiles: [],
};

/** Every key of the browser's storage, sorted. */
const keys = () =>
  Array.from({ length: window.localStorage.length }, (_, index) =>
    window.localStorage.key(index),
  ).sort();

/** A layout as dockview writes it: the tree beside two tabs of views and the welcome tab. */
const layout = () => ({
  grid: {
    root: {
      type: 'branch',
      data: [
        { type: 'leaf', data: { views: ['tree'], activeView: 'tree', id: '1' }, size: 320 },
        {
          type: 'leaf',
          data: {
            views: ['welcome', viewPanelId('4056'), viewPanelId('id-secret')],
            activeView: viewPanelId('4056'),
            id: '2',
          },
          size: 900,
        },
      ],
      size: 800,
    },
    width: 1220,
    height: 800,
    orientation: 'HORIZONTAL',
  },
  panels: {
    tree: { id: 'tree', contentComponent: 'tree', title: 'Models' },
    welcome: { id: 'welcome', contentComponent: 'welcome', title: 'Views' },
    [viewPanelId('4056')]: {
      id: viewPanelId('4056'),
      contentComponent: 'view',
      title: 'Layered View',
      params: { viewId: '4056', modelId: 'm1' },
    },
    [viewPanelId('id-secret')]: {
      id: viewPanelId('id-secret'),
      contentComponent: 'view',
      title: 'The takeover of Example Ltd',
      params: { viewId: 'id-secret', modelId: 'm1' },
    },
  },
  activeGroup: '2',
});

type StorageMethod = 'getItem' | 'setItem' | 'removeItem' | 'key';
const refusals: { mockRestore: () => void }[] = [];

/** Makes the storage refuse calls, as a browser does whose storage is blocked or full. */
function refuse(error: DOMException, ...methods: StorageMethod[]) {
  for (const method of methods) {
    refusals.push(
      vi.spyOn(window.localStorage, method).mockImplementation(() => {
        throw error;
      }),
    );
  }
}
const blocked = () => new DOMException('The operation is insecure.', 'SecurityError');
const full = () => new DOMException('The quota has been exceeded.', 'QuotaExceededError');
/** The storage takes calls again. */
function allow() {
  // Each by itself: `vi.restoreAllMocks` leaves the storage of the test DOM refusing.
  for (const refusal of refusals.splice(0)) {
    refusal.mockRestore();
  }
}

beforeEach(() => {
  window.localStorage.clear();
  keepContentOf(undefined);
});
afterEach(() => {
  allow();
  vi.restoreAllMocks();
});

describe('the list of what the browser keeps', () => {
  it('has every key under the prefix of the web, each once, as a preference or as content', () => {
    const stored = Object.values(STORED);
    expect(stored.every((each) => each.key.startsWith('webarchi.'))).toBe(true);
    expect(new Set(stored.map((each) => each.key)).size).toBe(stored.length);
    expect(
      Object.entries(STORED)
        .filter(([, each]) => each.holds === 'content')
        .map(([name]) => name)
        .sort(),
    ).toEqual(['clipboard', 'recentViews']);
    // The preferences that also hold something of a model say how to take that out.
    expect(
      Object.entries(STORED)
        .filter(([, each]) => 'withoutContent' in each)
        .map(([name]) => name)
        .sort(),
    ).toEqual(['csvExport', 'exchangeExport', 'layout', 'recentTypes']);
    // The key of the content's user is the module's own, and no key of the list.
    expect(stored.map((each): string => each.key)).not.toContain(USER_KEY);
  });

  it('reads and writes values, also per model, and tells what is no JSON from nothing kept', () => {
    expect(readStored('shell')).toBeUndefined();
    expect(writeStored('shell', 'classic')).toBe(true);
    expect(readStored('shell')).toBe('classic');
    expect(readStoredJson('shell')).toBeUndefined();
    expect(writeStoredJson('recentViews', ['v1'], 'm1')).toBe(true);
    expect(window.localStorage.getItem('webarchi.touch.recentViews.m1')).toBe('["v1"]');
    expect(readStoredJson('recentViews', 'm1')).toEqual(['v1']);
    expect(readStoredJson('recentViews', 'm2')).toBeUndefined();
    removeStored('recentViews', 'm1');
    expect(readStoredJson('recentViews', 'm1')).toBeUndefined();
  });
});

describe('the end of a session', () => {
  /** What a user leaves in the browser: content, preferences, and preferences with content. */
  function fill() {
    keepContentOf(ALICE);
    holdCopy(snapshot);
    rememberView('m1', 'v1');
    rememberView('m2', 'v2');
    rememberType(typeKey('BusinessActor'));
    rememberType(profileKey('profile-of-m1'));
    rememberType('object:legend');
    setExchangeExportOptions({
      ...exchangeExportOptions(),
      organizations: false,
      language: 'nl',
      metadata: { ...exchangeExportOptions().metadata, title: 'The takeover of Example Ltd' },
    });
    setCsvExportOptions({ ...csvExportOptions(), delimiter: 'semicolon', prefix: 'takeover-' });
    writeStoredJson('layout', layout());
    writeStored('shell', 'classic');
    writeStored('pasteSpecial', 'duplicate');
    writeStored('treeLinked', 'true');
    writeStored('markdownPreview', 'preview');
    writeStoredJson('grid', { size: 24, snap: false, visible: true, guides: true });
    writeStoredJson('findReplace', { caseSensitive: true });
    writeStoredJson('validatorRules', { off: ['junctions'] });
    writeStoredJson('generateView', { viewpoint: 'layered', allConnections: true });
    writeStoredJson('modelImport', { update: true, updateAll: true, showStatus: false });
    // A key of an earlier version, which the list no longer knows, and another application's.
    window.localStorage.setItem('webarchi.touch.lastModel', 'm1');
    window.localStorage.setItem('another-application', 'theirs');
  }

  it('removes the content of a model and keeps the preferences, without what they held of a model', () => {
    fill();
    const preferences = Object.values(STORED)
      .filter((each) => each.holds === 'preference')
      .map((each) => each.key);
    expect(keys()).toEqual(
      [
        ...preferences,
        'another-application',
        'webarchi.clipboard',
        'webarchi.touch.lastModel',
        'webarchi.touch.recentViews.m1',
        'webarchi.touch.recentViews.m2',
        USER_KEY,
      ].sort(),
    );

    keepContentOf(undefined);

    expect(keys()).toEqual([...preferences, 'another-application'].sort());
    expect(heldCopy()).toBeUndefined();
    expect(recentViews('m1')).toEqual([]);
    // The types of ArchiMate stay; the specialization of a model goes.
    expect(recentTypes()).toEqual(['object:legend', typeKey('BusinessActor')]);
    expect(exchangeExportOptions()).toMatchObject({ organizations: false, language: 'nl' });
    expect(Object.values(exchangeExportOptions().metadata).join('')).toBe('');
    expect(csvExportOptions()).toMatchObject({ delimiter: 'semicolon', prefix: '' });
    expect(readStored('shell')).toBe('classic');
    expect(readStored('pasteSpecial')).toBe('duplicate');
    expect(readStored('treeLinked')).toBe('true');
    expect(readStored('markdownPreview')).toBe('preview');
    expect(readStoredJson('grid')).toEqual({ size: 24, snap: false, visible: true, guides: true });
    expect(readStoredJson('findReplace')).toEqual({ caseSensitive: true });
    expect(readStoredJson('validatorRules')).toEqual({ off: ['junctions'] });
    expect(readStoredJson('generateView')).toEqual({ viewpoint: 'layered', allConnections: true });
    expect(readStoredJson('modelImport')).toEqual({
      update: true,
      updateAll: true,
      showStatus: false,
    });
    // Nothing that is left names the model, its views, or what was typed about it.
    const left = keys()
      .map((key) => window.localStorage.getItem(key ?? ''))
      .join('\n');
    for (const text of ['m1', 'm2', 'v1', '4056', 'id-secret', 'takeover', 'Layered', ALICE]) {
      expect(left, text).not.toContain(text);
    }
  });

  it('keeps the arrangement of the workbench, with the tabs of the views closed and unnamed', () => {
    fill();
    keepContentOf(undefined);
    const closed = [viewPanelId('closed-1'), viewPanelId('closed-2')];
    const kept = savedLayout() as unknown as ReturnType<typeof layout>;
    expect(kept.grid.root.data[0]).toEqual(layout().grid.root.data[0]);
    expect(kept.grid.root.data[1]?.data).toEqual({
      views: ['welcome', ...closed],
      activeView: closed[0],
      id: '2',
    });
    expect(kept.grid.root.data[1]?.size).toBe(900);
    expect(kept.panels).toEqual({
      tree: layout().panels.tree,
      welcome: layout().panels.welcome,
      // No model, so the workbench closes the tab when it opens, as a tab of another model.
      [closed[0] ?? '']: { id: closed[0], contentComponent: 'view', params: {} },
      [closed[1] ?? '']: { id: closed[1], contentComponent: 'view', params: {} },
    });
    expect(kept.activeGroup).toBe('2');
  });

  it('keeps everything for the same user, and removes the content for another', () => {
    fill();
    const before = keys().map((key) => [key, window.localStorage.getItem(key ?? '')]);
    keepContentOf(ALICE);
    expect(keys().map((key) => [key, window.localStorage.getItem(key ?? '')])).toEqual(before);
    expect(heldCopy()?.snapshot.model).toBe('m1');

    keepContentOf(BOB);
    expect(window.localStorage.getItem(USER_KEY)).toBe(BOB);
    expect(heldCopy()).toBeUndefined();
    expect(window.localStorage.getItem('webarchi.clipboard')).toBeNull();
    expect(recentViews('m2')).toEqual([]);
    expect(readStored('shell')).toBe('classic');
  });

  it('removes content that names no user, as a browser holds it from before this list', async () => {
    fill();
    window.localStorage.removeItem(USER_KEY);
    // The page loads in such a browser: its modules read what they hold from the storage.
    vi.resetModules();
    const page = await import('../src/browserStorage.ts');
    const clipboard = await import('../src/views/clipboard.ts');
    expect(clipboard.heldCopy()?.snapshot.model).toBe('m1');

    page.keepContentOf(ALICE);
    expect(window.localStorage.getItem('webarchi.clipboard')).toBeNull();
    expect(clipboard.heldCopy()).toBeUndefined();
    expect(window.localStorage.getItem(USER_KEY)).toBe(ALICE);
    expect(page.readStored('shell')).toBe('classic');
  });

  it('keeps what the page holds of its user when the storage has lost the name, and names the user again', () => {
    fill();
    // The storage is emptied under the page, as by the browser's own clearing of a site's data.
    window.localStorage.clear();
    keepContentOf(ALICE);
    expect(heldCopy()?.snapshot.model).toBe('m1');
    expect(window.localStorage.getItem(USER_KEY)).toBe(ALICE);
  });

  it('removes a preference with content that cannot be read, rather than keep what it may hold', () => {
    keepContentOf(ALICE);
    window.localStorage.setItem(STORED.exchangeExport.key, '{"metadata":{"title":"Takeover"');
    window.localStorage.setItem(STORED.grid.key, 'not JSON, and nothing of a model');
    keepContentOf(undefined);
    expect(window.localStorage.getItem(STORED.exchangeExport.key)).toBeNull();
    expect(window.localStorage.getItem(STORED.grid.key)).toBe('not JSON, and nothing of a model');
  });

  it('forgets what the modules hold of a model in the memory of the page', async () => {
    keepContentOf(ALICE);
    setPainterSource({
      modelId: 'm1',
      colour: '#ffffff',
      kind: 'object',
      formats: {},
    } as unknown as Parameters<typeof setPainterSource>[0]);
    markLostAccess('The takeover of Example Ltd');
    // A copy that the app-api still reads when the session ends is the user's who left.
    let answer: (value: typeof snapshot) => void = () => undefined;
    const reading = holdCopyOf(
      new Promise<typeof snapshot>((resolve) => {
        answer = resolve;
      }),
    );
    const waits = copyToPaste();
    const forgotten = vi.fn();
    forgetAtSessionEnd(forgotten);

    keepContentOf(undefined);
    answer(snapshot);
    await reading;

    // Neither the clipboard nor a paste that waited for the copy takes it.
    expect((await waits)?.held()).toBeUndefined();
    expect(forgotten).toHaveBeenCalledTimes(1);
    expect(painterSource()).toBeUndefined();
    expect(takeLostAccess()).toBeUndefined();
    expect(heldCopy()).toBeUndefined();
    expect(window.localStorage.getItem('webarchi.clipboard')).toBeNull();
  });
});

describe('what the modules forget from the memory of the page', () => {
  afterEach(() => {
    resetShell();
    window.location.hash = '';
  });

  it('forgets a handover between the shells that no shell took', () => {
    keepContentOf(ALICE);
    const stop = provideHandover(() => ({ modelId: 'm1', viewId: 'v1', selection: ['c1'] }));
    switchShell('classic');
    stop();
    expect(peekHandover('m1')).toEqual({ modelId: 'm1', viewId: 'v1', selection: ['c1'] });
    keepContentOf(undefined);
    expect(peekHandover('m1')).toBeUndefined();
  });

  it('forgets which models were deleted, and which model was just created', () => {
    keepContentOf(ALICE);
    markDeleted('m1');
    markCreated('m2');
    keepContentOf(undefined);
    // The next user who loses the access to that model is not told that it was deleted.
    markLostAccess('A model of the next user', 'm1');
    expect(takeLostAccess()).toMatchObject({ name: 'A model of the next user', deleted: false });
    expect(wasCreated('m2')).toBe(false);
  });

  it('tells who shows the copy that it is gone', () => {
    keepContentOf(ALICE);
    holdCopy(snapshot);
    const told = vi.fn();
    const stop = onCopyChange(told);
    keepContentOf(undefined);
    expect(told).toHaveBeenCalledTimes(1);
    expect(heldCopy()).toBeUndefined();
    stop();
  });

  it('forgets that a copy of the user before failed, which a paste is told until the next copy (#574)', async () => {
    keepContentOf(ALICE);
    await expect(holdCopyOf(Promise.reject(new Error('No answer')))).rejects.toThrow('No answer');
    expect(await copyToPaste()).toBeUndefined();
    keepContentOf(undefined);
    keepContentOf(BOB);
    expect(await copyToPaste()).toBeDefined();
  });

  it('forgets the texts that the views measured, which are names of the model', () => {
    // A canvas that counts what it is asked to measure; the test DOM has none.
    const asked: string[] = [];
    const context = {
      font: '',
      measureText(text: string) {
        asked.push(text);
        return { width: text.length * 7 };
      },
    };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      context as unknown as ReturnType<HTMLCanvasElement['getContext']>,
    );
    const font = { family: 'Example Sans', size: 9, bold: false, italic: false };
    const name = 'Takeover of Example Ltd';
    const askedForName = () => asked.filter((text) => text === name).length;

    keepContentOf(ALICE);
    expect(textMeasure().width(name, font)).toBe(name.length * 7);
    textMeasure().width(name, font);
    // The measure keeps what it measured, for as long as the user stays.
    keepContentOf(ALICE);
    textMeasure().width(name, font);
    expect(askedForName()).toBe(1);

    keepContentOf(undefined);
    keepContentOf(BOB);
    // The measure of the next user does not know the text: it asks the canvas again.
    textMeasure().width(name, font);
    expect(askedForName()).toBe(2);
  });
});

describe('a page and a storage that name different users', () => {
  it('forgets what the page holds of the user before, without having heard another tab', () => {
    keepContentOf(ALICE);
    holdCopy(snapshot);
    setPainterSource({ modelId: 'm1' } as unknown as Parameters<typeof setPainterSource>[0]);
    const forgotten = vi.fn();
    forgetAtSessionEnd(forgotten);
    // Another document of the browser: Alice signs out and Bob signs in and copies there. This
    // page hears no event of it.
    const copyOfBob = { snapshot: { ...snapshot, model: 'm2' }, offset: { x: 0, y: 0 }, copy: 'b' };
    window.localStorage.setItem('webarchi.clipboard', JSON.stringify(copyOfBob));
    window.localStorage.setItem('webarchi.touch.recentViews.m2', '["v2"]');
    window.localStorage.setItem(USER_KEY, BOB);

    // The page reads its session: Bob's. The storage names Bob already; the page held Alice's.
    keepContentOf(BOB);
    expect(forgotten).toHaveBeenCalledTimes(1);
    expect(painterSource()).toBeUndefined();
    // What the storage holds is Bob's and stays, for this page too.
    expect(heldCopy()?.snapshot.model).toBe('m2');
    expect(recentViews('m2')).toEqual(['v2']);
    expect(window.localStorage.getItem(USER_KEY)).toBe(BOB);
    keepContentOf(BOB);
    expect(forgotten).toHaveBeenCalledTimes(1);
  });

  it('loads knowing whose content it holds, forgets nothing for that user, and follows a sign-out elsewhere', async () => {
    // A reload, or a second tab of the same user: the storage names the user before the page
    // loads, and the page reads what it holds from there.
    window.localStorage.setItem(USER_KEY, ALICE);
    vi.resetModules();
    const fresh = await import('../src/browserStorage.ts');
    const forgotten = vi.fn();
    fresh.forgetAtSessionEnd(forgotten);
    const heard: (string | undefined)[] = [];
    const stop = fresh.onSessionElsewhere((userId) => heard.push(userId));

    fresh.keepContentOf(ALICE);
    expect(forgotten).not.toHaveBeenCalled();
    expect(heard).toEqual([]);

    // Another tab signs out.
    window.localStorage.removeItem(USER_KEY);
    window.dispatchEvent(new StorageEvent('storage', { key: USER_KEY }));
    expect(forgotten).toHaveBeenCalledTimes(1);
    expect(heard).toEqual([undefined]);
    stop();
  });
});

describe('another tab of the browser', () => {
  it('tells a sign-out and a sign-in there, once this page has forgotten what it held', () => {
    keepContentOf(ALICE);
    holdCopy(snapshot);
    setPainterSource({ modelId: 'm1' } as unknown as Parameters<typeof setPainterSource>[0]);
    const heard: (string | undefined)[] = [];
    const stop = onSessionElsewhere((userId) => {
      expect(painterSource()).toBeUndefined();
      heard.push(userId);
    });

    // The other tab signs out: it removes the content and then the user.
    window.localStorage.removeItem('webarchi.clipboard');
    window.dispatchEvent(new StorageEvent('storage', { key: 'webarchi.clipboard' }));
    window.localStorage.removeItem(USER_KEY);
    window.dispatchEvent(new StorageEvent('storage', { key: USER_KEY }));
    expect(heard).toEqual([undefined]);
    expect(heldCopy()).toBeUndefined();

    // It signs in as another user; an event that changes nothing for this page tells nothing.
    window.localStorage.setItem(USER_KEY, BOB);
    window.dispatchEvent(new StorageEvent('storage', { key: USER_KEY }));
    window.dispatchEvent(new StorageEvent('storage', { key: USER_KEY }));
    expect(heard).toEqual([undefined, BOB]);

    // A storage that was emptied as a whole has no key, and no user.
    window.localStorage.clear();
    window.dispatchEvent(new StorageEvent('storage', { key: null }));
    expect(heard).toEqual([undefined, BOB, undefined]);
    stop();
    window.localStorage.setItem(USER_KEY, ALICE);
    window.dispatchEvent(new StorageEvent('storage', { key: USER_KEY }));
    expect(heard).toHaveLength(3);
  });

  it('tells a change of a key to who listens to that key, per model too', () => {
    const changes: string[] = [];
    const stops = [
      onStoredChange('clipboard', () => changes.push('clipboard')),
      onStoredChange('recentViews', () => changes.push('recentViews')),
    ];
    window.dispatchEvent(new StorageEvent('storage', { key: 'webarchi.touch.recentViews.m1' }));
    window.dispatchEvent(new StorageEvent('storage', { key: 'webarchi.clipboard' }));
    window.dispatchEvent(new StorageEvent('storage', { key: 'webarchi.shell' }));
    window.dispatchEvent(new StorageEvent('storage', { key: 'another-application' }));
    expect(changes).toEqual(['recentViews', 'clipboard']);
    window.dispatchEvent(new StorageEvent('storage', { key: null }));
    expect(changes.sort()).toEqual(['clipboard', 'clipboard', 'recentViews', 'recentViews']);
    stops.forEach((stop) => {
      stop();
    });
  });
});

describe('a browser whose storage is blocked', () => {
  it('keeps nothing, says so, and still forgets what the page holds when the user changes', () => {
    keepContentOf(ALICE);
    refuse(blocked(), 'getItem', 'setItem', 'removeItem', 'key');

    expect(readStored('shell')).toBeUndefined();
    expect(readStoredJson('grid')).toBeUndefined();
    expect(writeStored('shell', 'classic')).toBe(false);
    expect(writeStoredJson('grid', {})).toBe(false);
    removeStored('shell');

    // The page keeps the copy, and knows its user without the storage.
    holdCopy(snapshot);
    expect(heldCopy()?.snapshot.model).toBe('m1');
    const forgotten = vi.fn();
    forgetAtSessionEnd(forgotten);
    keepContentOf(ALICE);
    expect(forgotten).not.toHaveBeenCalled();
    expect(heldCopy()?.snapshot.model).toBe('m1');
    keepContentOf(BOB);
    expect(forgotten).toHaveBeenCalledTimes(1);
    expect(heldCopy()).toBeUndefined();
    keepContentOf(BOB);
    expect(forgotten).toHaveBeenCalledTimes(1);
  });

  it('removes a preference with content that it cannot rewrite, rather than keep it as it was', () => {
    keepContentOf(ALICE);
    setExchangeExportOptions({
      ...exchangeExportOptions(),
      language: 'nl',
      metadata: { ...exchangeExportOptions().metadata, title: 'The takeover of Example Ltd' },
    });
    writeStored('shell', 'classic');
    refuse(full(), 'setItem');
    keepContentOf(undefined);
    expect(window.localStorage.getItem(STORED.exchangeExport.key)).toBeNull();
    // A preference that holds nothing of a model needs no rewriting, and stays.
    expect(window.localStorage.getItem(STORED.shell.key)).toBe('classic');
  });
});

describe('a browser whose storage answers reads and refuses writes', () => {
  const refuseWrites = () => {
    refuse(full(), 'setItem');
  };

  it('keeps what the page holds for the user who stays, at every read of the session', () => {
    refuseWrites();
    const forgotten = vi.fn();
    forgetAtSessionEnd(forgotten);
    keepContentOf(ALICE);
    expect(forgotten).toHaveBeenCalledTimes(1);
    expect(window.localStorage.getItem(USER_KEY)).toBeNull();
    // The storage does not take the copy: the page holds it.
    holdCopy(snapshot);
    setPainterSource({ modelId: 'm1' } as unknown as Parameters<typeof setPainterSource>[0]);
    expect(window.localStorage.getItem('webarchi.clipboard')).toBeNull();

    // The session is read again, as when the window regains the focus: the same user.
    keepContentOf(ALICE);
    keepContentOf(ALICE);
    expect(forgotten).toHaveBeenCalledTimes(1);
    expect(heldCopy()?.snapshot.model).toBe('m1');
    expect(painterSource()).toBeDefined();

    // Another user, or nobody: the page forgets.
    keepContentOf(BOB);
    expect(forgotten).toHaveBeenCalledTimes(2);
    expect(heldCopy()).toBeUndefined();
    expect(painterSource()).toBeUndefined();
  });

  it('names the user again once the storage takes it, and keeps no content that named nobody', () => {
    refuseWrites();
    keepContentOf(ALICE);
    expect(window.localStorage.getItem(USER_KEY)).toBeNull();
    allow();
    // Content that reached the storage while it named nobody cannot be shown to be the user's.
    window.localStorage.setItem('webarchi.touch.recentViews.m1', '["v1"]');
    keepContentOf(ALICE);
    expect(window.localStorage.getItem(USER_KEY)).toBe(ALICE);
    expect(recentViews('m1')).toEqual([]);
  });

  it('does not keep the name of the user before when the name of the next is refused', () => {
    keepContentOf(ALICE);
    expect(window.localStorage.getItem(USER_KEY)).toBe(ALICE);
    refuseWrites();
    // The session goes from Alice to Bob without an end between them.
    keepContentOf(BOB);
    expect(window.localStorage.getItem(USER_KEY)).toBeNull();
    holdCopy({ ...snapshot, model: 'm2' });
    expect(heldCopy()?.snapshot.model).toBe('m2');

    // And back to Alice: the page holds nothing of Bob.
    keepContentOf(ALICE);
    expect(heldCopy()).toBeUndefined();
  });

  it('forgets what the page holds of the user before, also where the name of that user stays', () => {
    keepContentOf(ALICE);
    refuseWrites();
    // A storage that takes neither the name of the next user nor the removal of the one before.
    refuse(blocked(), 'removeItem');
    keepContentOf(BOB);
    expect(window.localStorage.getItem(USER_KEY)).toBe(ALICE);
    holdCopy({ ...snapshot, model: 'm2' });
    expect(heldCopy()?.snapshot.model).toBe('m2');

    keepContentOf(ALICE);
    expect(heldCopy()).toBeUndefined();
  });
});
