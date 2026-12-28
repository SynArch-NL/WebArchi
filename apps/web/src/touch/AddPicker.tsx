// The picker of the touch shell for elements (touch-shell-plan §2.4, #171): one field that finds
// the model's elements and names a new one.
// - "In this model": the model's elements, found by the search of the model tree (`modelSearch.ts`),
//   the best matches of the name first; a mark shows those that the view holds already. Choosing
//   one adds it where the picker was opened, as a drop from the tree does, with its connections to
//   what the view shows; "Add without connections" in its menu is the drop with Ctrl.
// - "New": the element types of the view's viewpoint and the model's specializations of them
//   (`newEntries.ts`), the types used last first with an empty field. Choosing one creates the
//   element with the typed text as its name in one step.
// - The choice of layer beside the field narrows both lists to a layer, from a list of every layer
//   in its colour (#227); `Relations` lists the model's relationships instead, which bring their
//   ends, as a drop from the tree does (#172); `Views` lists the model's other views, which become
//   view references, as a view dropped from the tree does (#174).
// - "New" also offers the view's own objects of Quick Add with all layers: a note, a group, and a
//   legend (#174), which take no typed name; a note and a group are named in place.
// - From `⊕` (#172), the picker asks for the target of a connection: only the elements of the model
//   and the types of new ones that the rules allow from the source, before the relationship.
// - From `New Element` of the search over the model (#173), it finds or creates an element without
//   a view: choosing one of the model shows its sheet, and a new one is created in its folder.
// - A new element chosen while the folders of the model are still being read is created once they
//   are, and the picker stays open until then (`createWhenRead.ts`, #598). Meanwhile it takes no
//   other choice and no other name: closing it gives the creation up. What it says about the wait
//   has a place above the list from the opening on, so that no row moves under a second tap. When the
//   list could not be read again meanwhile, the creation waits for that too (`KeptContent.tsx`, #596).
// With an empty field, "New" comes first; with a text, the matches in the model do, with a few
// types to create below them and the rest a tap away. Beyond the matches of one answer of the
// search, a row at their end reads the next ones (#183). The lists are virtual, so that a model of
// thousands of elements scrolls on a phone. On a phone the picker covers the screen; on a wide
// screen it is a panel at the point where it was opened.

import { useVirtualizer } from '@tanstack/react-virtual';
import type { SearchNode } from '@webarchi/app-api-client';
import { defaultName } from '@webarchi/core';
import { TYPE_MENUS } from '@webarchi/editing';
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  Button,
  Dialog,
  Heading,
  Input,
  ListBox,
  ListBoxItem,
  Menu,
  MenuItem,
  MenuTrigger,
  Modal,
  ModalOverlay,
  Popover,
  SearchField,
  Select,
  SelectValue,
} from 'react-aria-components';
import { useTranslation } from 'react-i18next';

import { ClassIcon, IMAGE_ICON, MenuIcon } from '../icons.tsx';
import { NotReadAgain } from '../KeptContent.tsx';
import { focusIsFree, focusNow } from '../focusMoves.ts';
import { useRowKeys } from '../model/rowKeys.ts';
import { BackLayer } from './BackLayer.tsx';
import { useModelSearch } from './modelSearch.ts';
import {
  newEntries,
  recentTypes,
  rememberType,
  type NewEntry,
  type NewProfile,
} from './newEntries.ts';
import { cls } from './classes.ts';
import { useCreateWhenRead } from './createWhenRead.ts';

/** The layers of the choice: those of the search's type menus, without the relations. */
const LAYERS = TYPE_MENUS.filter((menu) => menu.id !== 'relations').map((menu) => ({
  id: menu.id,
  types: menu.groups.flat(),
}));
const ELEMENT_TYPES = LAYERS.flatMap((layer) => layer.types);
const ELEMENT_KINDS = ['element'] as const;
/** The choice of the model's relationships, and their types. */
const RELATIONS = 'relations';
const RELATIONSHIP_TYPES = TYPE_MENUS.filter((menu) => menu.id === RELATIONS).flatMap((menu) =>
  menu.groups.flat(),
);
const RELATIONSHIP_KINDS = ['relationship'] as const;
/** The choice of the model's views, which a view refers to. */
const VIEWS = 'views';
const VIEW_KINDS = ['view'] as const;
const VIEW_BASE = { views: true };

/** The key of the choice of every layer, which has no layer of its own. */
const ALL_LAYERS = 'all';

/** How many of each list show with a text before the rest is asked for. */
const FIRST_MATCHES = 8;
const FIRST_TYPES = 3;
/** The size of the panel on a wide screen, to keep it on the screen at the point. */
const PANEL_WIDTH = 400;
const PANEL_HEIGHT = 560;
const MARGIN = 8;

/** How well a label matches a folded text: exactly, at its start, or inside it. */
const rankOf = (label: string, wanted: string) => {
  const folded = label.toLowerCase();
  return folded === wanted ? 0 : folded.startsWith(wanted) ? 1 : 2;
};

type Row =
  | { readonly kind: 'heading'; readonly key: string; readonly text: string }
  | { readonly kind: 'note'; readonly key: string; readonly text: string }
  | { readonly kind: 'existing'; readonly key: string; readonly match: SearchNode }
  | { readonly kind: 'new'; readonly key: string; readonly entry: NewEntry }
  | {
      readonly kind: 'more';
      readonly key: string;
      readonly text: string;
      readonly open: () => void;
      /** Whether what it opens is being read, so that it waits. */
      readonly busy?: boolean;
    };

const rowKeyOf = (row: Row) => row.key;

/** The picker of `⊕`: the targets that the rules allow from its source. */
export interface ConnectMode {
  /** The source's name, for the title. */
  readonly from: string;
  /** Whether an element of the model may be the target. */
  readonly allows: (element: { readonly id: string; readonly type: string }) => boolean;
  /** The types that a new target may have. */
  readonly newTypes: ReadonlySet<string>;
}

export interface AddPickerProps {
  readonly modelId: string;
  readonly open: boolean;
  /** Where the picker was opened, in the window, for its place on a wide screen. */
  readonly client: { readonly x: number; readonly y: number } | undefined;
  /** The view's viewpoint, which limits the types. */
  readonly viewpoint: string | undefined;
  readonly profiles: readonly NewProfile[];
  /** Whether the model's folders are read, into which `onCreate` puts a new element. */
  readonly foldersRead: boolean;
  /** The elements that the view shows. */
  readonly inView: ReadonlySet<string>;
  readonly onClose: () => void;
  /** Asks for the target of a connection from `⊕`, instead of what to add. */
  readonly connect?: ConnectMode | undefined;
  /**
   * Finds or creates an element without a view (#173): the picker's title, and no menu to add an
   * element without its connections.
   */
  readonly withoutView?: { readonly title: string } | undefined;
  /**
   * Adds an element or relationship of the model, with or without the connections of an element
   * to what the view shows; from `⊕`, it is the target.
   */
  readonly onAdd: (
    item: { id: string; type: string; kind: 'element' | 'relationship' | 'view'; name: string },
    withConnections: boolean,
  ) => void;
  /** The view that the picker adds to, which it does not offer to refer to. */
  readonly viewId?: string | undefined;
  /**
   * Creates an element of an entry, with a name, or the default name for an empty one; answers
   * whether the creation was asked for.
   */
  readonly onCreate: (entry: NewEntry, name: string) => boolean;
}

export function AddPicker(props: AddPickerProps) {
  const { open, client, onClose } = props;
  // The panel's place on a wide screen: at the point, kept on the screen.
  const place = useMemo<CSSProperties | undefined>(() => {
    if (client === undefined) {
      return undefined;
    }
    const x = Math.max(MARGIN, Math.min(client.x, window.innerWidth - PANEL_WIDTH - MARGIN));
    const y = Math.max(MARGIN, Math.min(client.y, window.innerHeight - PANEL_HEIGHT - MARGIN));
    return { '--picker-x': `${String(x)}px`, '--picker-y': `${String(y)}px` } as CSSProperties;
  }, [client]);
  return (
    <ModalOverlay
      className={cls('overlay')}
      isOpen={open}
      isDismissable
      onOpenChange={(isOpen) => {
        if (!isOpen) {
          onClose();
        }
      }}
    >
      <Modal
        className={cls('picker', place === undefined ? undefined : 'pickerAt')}
        {...(place === undefined ? {} : { style: place })}
      >
        <BackLayer />
        <Dialog className={cls('pickerDialog')}>
          {({ close }) => <PickerContent {...props} close={close} />}
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}

function PickerContent({
  modelId,
  open,
  viewpoint,
  profiles,
  foldersRead,
  inView,
  connect,
  withoutView,
  viewId,
  onAdd,
  onCreate,
  close,
}: AddPickerProps & { close: () => void }) {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const [layer, setLayer] = useState<string | undefined>(undefined);
  /** Whether a creation may have to wait in this opening, whose messages then keep their place. */
  const [mayWait] = useState(!foldersRead);
  /** The search field, which takes the keys again after a layer chosen with a mouse. */
  const searchField = useRef<HTMLInputElement>(null);
  /**
   * How the user last pointed or typed: a finger or a pen, a mouse, or the keyboard. A device may
   * have both a mouse and a touch screen, so the input that made a choice decides, not the device.
   */
  const lastInput = useRef<'touch' | 'mouse' | 'keyboard'>('mouse');
  useEffect(() => {
    const pointed = (event: PointerEvent) => {
      lastInput.current = event.pointerType === 'mouse' ? 'mouse' : 'touch';
    };
    const typed = () => {
      lastInput.current = 'keyboard';
    };
    window.addEventListener('pointerdown', pointed, { capture: true });
    window.addEventListener('keydown', typed, { capture: true });
    return () => {
      window.removeEventListener('pointerdown', pointed, { capture: true });
      window.removeEventListener('keydown', typed, { capture: true });
    };
  }, []);
  /** The entries of the choice of layer, with their names: as the picker adds, connects, or creates. */
  const layerEntries = useMemo(
    () =>
      [
        undefined,
        ...LAYERS.map((each) => each.id),
        // The model's relationships are added, not connected to; its views are referred to.
        ...(connect === undefined ? [RELATIONS] : []),
        ...(connect === undefined && withoutView === undefined ? [VIEWS] : []),
      ].map((id) => ({
        key: id ?? ALL_LAYERS,
        id,
        label:
          id === undefined
            ? t('touch.add.allLayers')
            : id === VIEWS
              ? t('touch.add.views')
              : t(`workbench.search.menus.${id}` as 'workbench.search.menus.strategy'),
      })),
    [connect, withoutView, t],
  );
  const [allMatches, setAllMatches] = useState(false);
  const [allTypes, setAllTypes] = useState(false);
  const relations = layer === RELATIONS;
  const views = layer === VIEWS;
  const types = relations
    ? RELATIONSHIP_TYPES
    : (LAYERS.find((each) => each.id === layer)?.types ?? ELEMENT_TYPES);
  const base = useMemo(() => (views ? VIEW_BASE : { types: [...types] }), [types, views]);
  const list = useModelSearch(
    modelId,
    base,
    views ? VIEW_KINDS : relations ? RELATIONSHIP_KINDS : ELEMENT_KINDS,
    text,
    open,
  );
  const { search, reads, shown, limited, more, next, readingMore, busy, moreFailed, wanted } = list;
  const typed = text.trim();
  // The recent types are read once per opening.
  const [recent] = useState(recentTypes);
  const entries = useMemo(
    () =>
      newEntries(viewpoint, profiles, recent).filter((entry) =>
        entry.object !== undefined
          ? // The view's own objects with all layers, in a picker that adds to a view.
            layer === undefined && connect === undefined && withoutView === undefined
          : types.some((type) => type === entry.elementType) &&
            (connect === undefined || connect.newTypes.has(entry.elementType)),
      ),
    [viewpoint, profiles, recent, types, connect, layer, withoutView],
  );
  const matches = useMemo(() => {
    const allowed =
      connect !== undefined
        ? shown.filter((match) => connect.allows(match))
        : shown.filter((match) => match.id !== viewId);
    return wanted === ''
      ? allowed
      : allowed
          .map((match, index) => ({ match, index, rank: rankOf(match.label, wanted) }))
          .sort((a, b) => a.rank - b.rank || a.index - b.index)
          .map(({ match }) => match);
  }, [shown, wanted, connect, viewId]);

  const rows: Row[] = [];
  const existingRows = (): Row[] => {
    const heading: Row = { kind: 'heading', key: 'h:model', text: t('touch.add.inModel') };
    if (search.isPending) {
      return [heading, { kind: 'note', key: 'n:loading', text: t('touch.add.loading') }];
    }
    if (reads.failed !== undefined) {
      return [
        heading,
        {
          kind: 'note',
          key: 'n:failed',
          text: t('touch.add.failed', { message: reads.failed.message }),
        },
      ];
    }
    const limit = typed === '' || allMatches ? matches.length : FIRST_MATCHES;
    return [
      heading,
      ...(limited === undefined
        ? []
        : [
            {
              kind: 'note' as const,
              key: 'n:limited',
              text: t('touch.add.limited', {
                shown: limited.shown.toLocaleString('en'),
                total: limited.total.toLocaleString('en'),
              }),
            },
          ]),
      ...(matches.length === 0
        ? // While more can be read, the note above says so instead.
          more === undefined
          ? [{ kind: 'note' as const, key: 'n:none', text: t('touch.add.none') }]
          : []
        : matches
            .slice(0, limit)
            .map((match): Row => ({ kind: 'existing', key: `e:${match.id}`, match }))),
      ...(matches.length > limit
        ? [
            {
              kind: 'more' as const,
              key: 'm:matches',
              text: t('touch.add.allMatches', { number: matches.length.toLocaleString('en') }),
              open: () => {
                setAllMatches(true);
              },
            },
          ]
        : []),
      // The next matches of the search, once those read are all shown (#183).
      ...(moreFailed === undefined || matches.length > limit
        ? []
        : [
            {
              kind: 'note' as const,
              key: 'n:moreFailed',
              text: t('touch.add.moreFailed', { message: moreFailed.message }),
            },
          ]),
      ...(more === undefined || matches.length > limit
        ? []
        : [
            {
              kind: 'more' as const,
              key: 'm:next',
              text: readingMore
                ? t('touch.add.readingMore')
                : t('touch.add.more', { number: next.toLocaleString('en') }),
              // The next matches join those shown, all of them, as they are ranked together.
              open: () => {
                setAllMatches(true);
                more();
              },
              busy,
            },
          ]),
    ];
  };
  const newRows = (): Row[] => {
    const limit = typed === '' || allTypes ? entries.length : FIRST_TYPES;
    // A name typed is for an element: the view's own objects, which take none, come last.
    const offered =
      typed === ''
        ? entries
        : [
            ...entries.filter((entry) => entry.object === undefined),
            ...entries.filter((entry) => entry.object !== undefined),
          ];
    return [
      { kind: 'heading', key: 'h:new', text: t('touch.add.new') },
      ...offered
        .slice(0, limit)
        .map((entry): Row => ({ kind: 'new', key: `t:${entry.key}`, entry })),
      ...(offered.length > limit
        ? [
            {
              kind: 'more' as const,
              key: 'm:types',
              text: t('touch.add.allTypes'),
              open: () => {
                setAllTypes(true);
              },
            },
          ]
        : []),
    ];
  };
  if (relations || views) {
    // Relationships are created from `⊕`, and views in the view picker; here they come from the
    // model.
    rows.push(...existingRows());
  } else if (typed === '') {
    rows.push(...newRows(), ...existingRows());
  } else {
    rows.push(...existingRows(), ...newRows());
  }

  const body = useRef<HTMLDivElement>(null);
  const getItemKey = useRowKeys(rows, rowKeyOf);
  const virtual = useVirtualizer({
    count: rows.length,
    getScrollElement: () => body.current,
    estimateSize: (index) => (rows[index]?.kind === 'heading' ? 36 : 48),
    getItemKey,
    overscan: 10,
  });

  /** The icon of an entry: its specialization's image, or the icon of its type. */
  const iconOf = (entry: NewEntry) => {
    const image = profiles.find((each) => each.id === entry.profile?.id)?.imageUrl;
    return image === undefined ? entry.elementType : `${IMAGE_ICON}${image}`;
  };
  /** The name of a new entry: with the name typed, unless it takes none. */
  const nameOfNew = (entry: NewEntry, name: string) =>
    name === '' || entry.object !== undefined
      ? entry.label
      : t('touch.add.named', { name, type: entry.label });
  const create = ({ entry, name }: { readonly entry: NewEntry; readonly name: string }) => {
    close();
    // Only a type that made an element is one used last.
    if (onCreate(entry, name)) {
      rememberType(entry.key);
    }
    return undefined;
  };
  const kept = list.later.length > 0;
  const { ask, waiting, refused } = useCreateWhenRead({
    modelId,
    ready: foldersRead && !kept,
    open,
    // `⊕` may take over a picker that is open, and gives it back when its gesture is dropped.
    use: connect,
    create,
    notRead: (message) => t('touch.add.notCreated', { message }),
  });
  // Nothing is added while the list could not be read again (#596), nor while something waits.
  const waits = waiting !== undefined || kept;
  const add = (match: SearchNode, withConnections: boolean) => {
    if (waits) {
      return;
    }
    close();
    onAdd(
      {
        id: match.id,
        type: match.type,
        kind:
          match.kind === 'relationship'
            ? 'relationship'
            : match.kind === 'view'
              ? 'view'
              : 'element',
        name: match.label,
      },
      withConnections,
    );
  };

  const rowOf = (row: Row) => {
    switch (row.kind) {
      case 'heading':
        return <h3 className={cls('sectionHeading')}>{row.text}</h3>;
      case 'note':
        return <p className={cls('muted', 'pickerNote')}>{row.text}</p>;
      case 'more':
        return (
          <button
            type="button"
            className={cls('row', 'moreRow')}
            disabled={row.busy === true}
            onClick={row.open}
          >
            <span className={cls('rowText')}>{row.text}</span>
            <span aria-hidden="true">⌄</span>
          </button>
        );
      case 'existing': {
        const { match } = row;
        const shownHere = inView.has(match.id);
        // A relationship names its ends too, as the model tree shows it.
        const name = match.kind === 'relationship' ? match.text : match.label;
        // Only an element of a picker that adds has connections to leave out.
        const options =
          connect === undefined && withoutView === undefined && match.kind === 'element';
        return (
          <div className={cls('pickRow')}>
            <button
              type="button"
              className={cls('row')}
              // Not disabled, which would take the focus, and Escape with it, from the picker.
              aria-disabled={waits}
              aria-label={t(shownHere ? 'touch.add.existingInView' : 'touch.add.existing', {
                name,
                type: match.specialization?.name ?? defaultName(match.type),
              })}
              onClick={() => {
                add(match, true);
              }}
            >
              <ClassIcon type={match.type} className={cls('listIcon')} />
              <span className={cls('rowText')}>{name}</span>
              <span className={cls('rowAside')}>
                {match.specialization?.name ?? defaultName(match.type)}
              </span>
              {shownHere ? (
                <span className={cls('inView')} aria-hidden="true">
                  ✓
                </span>
              ) : null}
            </button>
            {options ? (
              <MenuTrigger>
                <Button
                  className={cls('barButton')}
                  isDisabled={waits}
                  aria-label={t('touch.add.options', { name: match.label })}
                >
                  <span aria-hidden="true">⋯</span>
                </Button>
                <Popover className={cls('popover')} placement="bottom end">
                  <BackLayer />
                  <Menu
                    className={cls('menu')}
                    aria-label={t('touch.add.options', { name: match.label })}
                    onAction={(key) => {
                      add(match, key !== 'withoutConnections');
                    }}
                  >
                    <MenuItem id="add" className={cls('menuItem')} isDisabled={waits}>
                      {t('touch.add.add')}
                    </MenuItem>
                    <MenuItem
                      id="withoutConnections"
                      className={cls('menuItem')}
                      isDisabled={waits}
                    >
                      {t('touch.add.withoutConnections')}
                    </MenuItem>
                  </Menu>
                </Popover>
              </MenuTrigger>
            ) : null}
          </div>
        );
      }
      case 'new': {
        const { entry } = row;
        return (
          <button
            type="button"
            className={cls('row')}
            aria-disabled={waits}
            onClick={() => {
              if (!waits) {
                // The view's own objects go into no folder.
                (entry.object === undefined ? ask : create)({ entry, name: typed });
              }
            }}
          >
            <span aria-hidden="true" className={cls('plus')}>
              +
            </span>
            <MenuIcon icon={iconOf(entry)} className={cls('listIcon')} />
            <span className={cls('rowText')}>{nameOfNew(entry, typed)}</span>
          </button>
        );
      }
    }
  };

  return (
    <>
      <div className={cls('pickerHead')}>
        <Heading slot="title" className={cls('pickerTitle')}>
          {connect !== undefined
            ? t('touch.connect.pick', { name: connect.from })
            : (withoutView?.title ?? t('touch.add.title'))}
        </Heading>
        <button
          type="button"
          className={cls('barButton')}
          aria-label={t('touch.add.close')}
          onClick={close}
        >
          <span aria-hidden="true">✕</span>
        </button>
      </div>
      <div className={cls('searchRow')}>
        <SearchField
          className={cls('searchField')}
          aria-label={connect === undefined ? t('touch.add.search') : t('touch.connect.search')}
          value={text}
          // The name that was asked for is the one that is made.
          isReadOnly={waiting !== undefined}
          onChange={(value) => {
            setText(value);
            setAllMatches(false);
            setAllTypes(false);
          }}
          autoFocus
        >
          <Input
            ref={searchField}
            className={cls('searchInput')}
            placeholder={connect === undefined ? t('touch.add.search') : t('touch.connect.search')}
          />
        </SearchField>
        {/* The layer chosen, beside the field: one tap opens every layer in its colour (#227). */}
        <Select
          className={cls('layerChoice')}
          aria-label={t('touch.add.layers')}
          value={layer ?? ALL_LAYERS}
          onChange={(key) => {
            setLayer(key === ALL_LAYERS || key === null ? undefined : String(key));
            setAllMatches(false);
            setAllTypes(false);
            // After a choice by a mouse or the keyboard, the keys go to the search again, where they
            // type: on the choice, they would choose another layer by its first letters. A choice by
            // a finger or a pen keeps the list in view, without the screen's keyboard over it.
            if (lastInput.current !== 'touch') {
              const from = focusNow();
              window.setTimeout(() => {
                // Unless a field took the focus meanwhile (#262).
                if (focusIsFree(from)) {
                  searchField.current?.focus();
                }
              }, 0);
            }
          }}
        >
          <Button className={cls('layerButton')}>
            <SelectValue className={cls('layerValue')} />
            <span aria-hidden="true">▾</span>
          </Button>
          <Popover className={cls('popover')} placement="bottom end">
            <BackLayer />
            <ListBox className={cls('menu')}>
              {layerEntries.map(({ key, id, label }) => (
                <ListBoxItem key={key} id={key} className={cls('menuItem')} textValue={label}>
                  <span
                    className={cls('layerMark', id === undefined ? undefined : `layer-${id}`)}
                    aria-hidden="true"
                  />
                  {label}
                </ListBoxItem>
              ))}
            </ListBox>
          </Popover>
        </Select>
      </div>
      {mayWait ? (
        <div className={cls('waitPlace')}>
          {waiting === undefined ? null : (
            <p role="status" className={cls('muted')}>
              {t('touch.add.waiting', { what: nameOfNew(waiting.entry, waiting.name) })}
            </p>
          )}
          {refused === undefined ? null : (
            <p role="alert" className={cls('error')}>
              {refused}
            </p>
          )}
        </div>
      ) : null}
      <div ref={body} className={cls('pickerBody')}>
        <div className={cls('virtualRows')} style={{ height: virtual.getTotalSize() }}>
          {virtual.getVirtualItems().map((item) => {
            const row = rows[item.index];
            return row === undefined ? null : (
              <div
                key={item.key}
                data-index={item.index}
                ref={virtual.measureElement}
                className={cls('virtualRow')}
                style={{ transform: `translateY(${String(item.start)}px)` }}
              >
                {rowOf(row)}
              </div>
            );
          })}
        </div>
        <NotReadAgain unanswered={reads.unanswered} />
      </div>
    </>
  );
}
