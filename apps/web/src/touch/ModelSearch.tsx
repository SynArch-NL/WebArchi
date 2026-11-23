// The search over the model of the touch shell (touch-shell-plan §2.6, #173): `🔍` opens it. It
// has the filters of the classic shell's tree search (Archi's SearchWidget, as
// `workbench/tree/SearchBar.tsx` shows them): the name, the documentation, and the property values
// to find the text in; property keys; specializations; concept types by layer; views; all folders;
// match case; and regular expressions, with Archi's reset. The `search` route applies them, as for
// the classic tree (`searchParams` of `@webarchi/editing`). The text applies once typing rests, or
// at once with Enter. A match opens its details; a view opens. `Browse`, beside it, shows the
// model tree's folders (`Browse.tsx`), and `New Element` creates an element without a view. A sheet
// that a match opens comes over the search, which stays as it was beneath it.
//
// On a phone it covers the screen; on a wider screen it is a panel.

import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { useVirtualizer, type Virtualizer } from '@tanstack/react-virtual';
import type { SearchNode, SearchResponse, TreeNode } from '@webarchi/app-api-client';
import { compareLabels, isRelationshipType } from '@webarchi/core';
import {
  isFiltering,
  NO_FILTER,
  searchParams,
  toggled,
  TYPE_MENUS,
  typeName,
  type TreeFilter,
} from '@webarchi/editing';
import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Dialog, Heading, Input, Modal, ModalOverlay, SearchField } from 'react-aria-components';
import { useTranslation } from 'react-i18next';

import { propertyKeysQuery, searchQuery, useModel } from '../api/queries.ts';
import { ClassIcon } from '../icons.tsx';
import type { NewId } from '../model/treeActions.ts';
import type { CreateIn } from '../model/treeCreate.ts';
import { Browse } from './Browse.tsx';
import { cls } from './classes.ts';
import { Check } from './ObjectFields.tsx';

const NO_MATCHES: readonly SearchNode[] = [];

/** How long typing rests before the text applies, as the classic tree search waits. */
export const TEXT_DELAY_MS = 600;

/** The options that are switched on or off. */
type FlagKey =
  'name' | 'documentation' | 'propertyValues' | 'views' | 'allFolders' | 'matchCase' | 'regex';

/** Archi's reset: the name only, and no keys, types, specializations, or views. */
export function resetFilter(filter: TreeFilter): TreeFilter {
  return {
    ...filter,
    name: true,
    documentation: false,
    propertyValues: false,
    propertyKeys: [],
    types: [],
    specializations: [],
    views: false,
  };
}

/** How many choices of the filter narrow the search beyond the text in the name. */
export function filtersChosen(filter: TreeFilter): number {
  return (
    (filter.name ? 0 : 1) +
    (filter.documentation ? 1 : 0) +
    (filter.propertyValues ? 1 : 0) +
    filter.propertyKeys.length +
    filter.types.length +
    filter.specializations.length +
    (filter.views ? 1 : 0) +
    (filter.allFolders ? 1 : 0) +
    (filter.matchCase ? 1 : 0) +
    (filter.regex ? 1 : 0)
  );
}

/** What the search and Browse hand to the shell. */
interface SearchActions {
  readonly modelId: string;
  readonly canEdit: boolean;
  /** A match chosen: a concept, a folder, or a view; `details` asks for the sheet of a view. */
  readonly onChoose: (match: TreeNode, details: boolean) => void;
  /** Creates in a folder of Browse. */
  readonly onNew: (what: NewId, folder: CreateIn, label: string) => void;
  /** Asks for the type and name of a new element without a view. */
  readonly onNewElement: () => void;
}

export function ModelSearch({
  open,
  onClose,
  ...actions
}: SearchActions & {
  readonly open: boolean;
  readonly onClose: () => void;
}) {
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
      <Modal className={cls('picker')}>
        <Dialog className={cls('pickerDialog')}>
          {({ close }) => <SearchContent {...actions} close={close} />}
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}

function SearchContent({
  modelId,
  canEdit,
  close,
  onChoose,
  onNew,
  onNewElement,
}: SearchActions & { readonly close: () => void }) {
  const { t } = useTranslation();
  const [browsing, setBrowsing] = useState(false);
  const [filter, setFilter] = useState<TreeFilter>(NO_FILTER);
  const [text, setText] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  // The text applies once typing rests; Enter applies it at once.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setText(filter.text);
    }, TEXT_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [filter.text]);
  const applied = useMemo(() => ({ ...filter, text }), [filter, text]);
  const filtering = isFiltering(applied);
  const search = useQuery({
    ...searchQuery(modelId, searchParams(applied)),
    enabled: filtering,
  });
  const folders = useMemo(
    () => new Map((search.data?.folders ?? []).map((folder) => [folder.id, folder.label])),
    [search.data],
  );
  // A folder whose name matches is a match too, with its sheet, as the classic tree shows it.
  const matches = search.data?.matches ?? NO_MATCHES;
  const chosen = filtersChosen(filter);

  const body = useRef<HTMLDivElement>(null);
  const virtual = useVirtualizer({
    count: matches.length,
    getScrollElement: () => body.current,
    estimateSize: () => 56,
    getItemKey: (index) => matches[index]?.id ?? index,
    overscan: 10,
  });

  return (
    <>
      <div className={cls('pickerHead')}>
        <Heading slot="title" className={cls('pickerTitle')}>
          {t('touch.search.title')}
        </Heading>
        <button
          type="button"
          className={cls('barButton')}
          aria-label={t('touch.search.close')}
          onClick={close}
        >
          <span aria-hidden="true">✕</span>
        </button>
      </div>
      <div className={cls('segments')} role="group" aria-label={t('touch.search.title')}>
        <button
          type="button"
          className={cls('segment')}
          aria-pressed={!browsing}
          onClick={() => {
            setBrowsing(false);
          }}
        >
          {t('touch.search.search')}
        </button>
        <button
          type="button"
          className={cls('segment')}
          aria-pressed={browsing}
          onClick={() => {
            setBrowsing(true);
          }}
        >
          {t('touch.browse.title')}
        </button>
        {canEdit ? (
          <button type="button" className={cls('action', 'segmentAside')} onClick={onNewElement}>
            {t('touch.search.newElement')}
          </button>
        ) : null}
      </div>
      {browsing ? (
        <div className={cls('pickerBody')}>
          <Browse modelId={modelId} canEdit={canEdit} onChoose={onChoose} onNew={onNew} />
        </div>
      ) : (
        <SearchPane
          modelId={modelId}
          filter={filter}
          setFilter={setFilter}
          setText={setText}
          showFilters={showFilters}
          setShowFilters={setShowFilters}
          chosen={chosen}
          body={body}
          search={search}
          filtering={filtering}
          matches={matches}
          folders={folders}
          virtual={virtual}
          onChoose={(match) => {
            onChoose(match, false);
          }}
        />
      )}
    </>
  );
}

/** The search's field, its filters, and its matches. */
function SearchPane({
  modelId,
  filter,
  setFilter,
  setText,
  showFilters,
  setShowFilters,
  chosen,
  body,
  search,
  filtering,
  matches,
  folders,
  virtual,
  onChoose,
}: {
  modelId: string;
  filter: TreeFilter;
  setFilter: (filter: TreeFilter) => void;
  setText: (text: string) => void;
  showFilters: boolean;
  setShowFilters: (show: boolean) => void;
  chosen: number;
  body: RefObject<HTMLDivElement | null>;
  search: UseQueryResult<SearchResponse>;
  filtering: boolean;
  matches: readonly SearchNode[];
  folders: ReadonlyMap<string, string>;
  virtual: Virtualizer<HTMLDivElement, Element>;
  onChoose: (match: SearchNode) => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      <SearchField
        className={cls('searchField')}
        aria-label={t('touch.search.field')}
        value={filter.text}
        onChange={(value) => {
          setFilter({ ...filter, text: value });
        }}
        onSubmit={() => {
          setText(filter.text);
        }}
        autoFocus
      >
        <Input className={cls('searchInput')} placeholder={t('touch.search.field')} />
      </SearchField>
      <button
        type="button"
        className={cls('row', 'moreRow')}
        aria-expanded={showFilters}
        onClick={() => {
          setShowFilters(!showFilters);
        }}
      >
        <span className={cls('rowText')}>
          {chosen === 0
            ? t('touch.search.filters')
            : t('touch.search.filtersChosen', { count: chosen })}
        </span>
        <span aria-hidden="true">{showFilters ? '⌃' : '⌄'}</span>
      </button>
      {showFilters ? (
        <FilterOptions modelId={modelId} filter={filter} onChange={setFilter} />
      ) : null}
      <div ref={body} className={cls('pickerBody')}>
        {!filtering ? (
          <p className={cls('muted', 'pickerNote')}>{t('touch.search.hint')}</p>
        ) : search.isPending ? (
          <p role="status" className={cls('muted', 'pickerNote')}>
            {t('workbench.search.searching')}
          </p>
        ) : search.isError ? (
          <p role="alert" className={cls('error', 'pickerNote')}>
            {t('workbench.search.failed', { message: search.error.message })}
          </p>
        ) : matches.length === 0 ? (
          <p className={cls('muted', 'pickerNote')}>{t('workbench.search.none')}</p>
        ) : (
          <>
            {search.data.total > search.data.matches.length ? (
              <p role="status" className={cls('muted', 'pickerNote')}>
                {t('workbench.search.limited', {
                  shown: search.data.matches.length.toLocaleString('en'),
                  total: search.data.total.toLocaleString('en'),
                })}
              </p>
            ) : null}
            <ul
              className={cls('rows', 'virtualRows')}
              aria-label={t('touch.search.results')}
              style={{ height: virtual.getTotalSize() }}
            >
              {virtual.getVirtualItems().map((item) => {
                const match = matches[item.index];
                if (match === undefined) {
                  return null;
                }
                const folder = match.path.at(-1);
                return (
                  <li
                    key={item.key}
                    data-index={item.index}
                    ref={virtual.measureElement}
                    className={cls('virtualRow')}
                    style={{ transform: `translateY(${String(item.start)}px)` }}
                  >
                    <button
                      type="button"
                      className={cls('row')}
                      onClick={() => {
                        onChoose(match);
                      }}
                    >
                      <ClassIcon type={match.type} className={cls('listIcon')} />
                      <span className={cls('rowText')}>{match.text}</span>
                      <span className={cls('rowAside')}>
                        {match.specialization?.name ??
                          // A top-level folder is in the model itself.
                          (folder === undefined ? t('touch.browse.model') : folders.get(folder))}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </>
  );
}

/** The options of the filter, in the order of the classic shell's menu, as rows for a finger. */
function FilterOptions({
  modelId,
  filter,
  onChange,
}: {
  modelId: string;
  filter: TreeFilter;
  onChange: (filter: TreeFilter) => void;
}) {
  const { t } = useTranslation();
  const set = (change: Partial<TreeFilter>) => {
    onChange({ ...filter, ...change });
  };
  const check = (label: string, key: FlagKey) => (
    <Check
      label={label}
      checked={filter[key]}
      onChange={(checked) => {
        set({ [key]: checked });
      }}
    />
  );
  return (
    <div className={cls('filters')} role="group" aria-label={t('workbench.search.options')}>
      <Group title={t('touch.search.in')} open>
        {check(t('workbench.search.name'), 'name')}
        {check(t('workbench.search.documentation'), 'documentation')}
        {check(t('workbench.search.propertyValues'), 'propertyValues')}
      </Group>
      <PropertyKeys modelId={modelId} filter={filter} onChange={onChange} />
      <Specializations modelId={modelId} filter={filter} onChange={onChange} />
      {TYPE_MENUS.map((menu) => (
        <Group
          key={menu.id}
          title={t(`workbench.search.menus.${menu.id}` as 'workbench.search.menus.strategy')}
        >
          {menu.groups.flat().map((type) => (
            <Check
              key={type}
              label={typeName(type)}
              icon={type}
              checked={filter.types.includes(type)}
              onChange={() => {
                set({ types: toggled(filter.types, type) });
              }}
            />
          ))}
        </Group>
      ))}
      <Group title={t('touch.search.more')} open>
        {check(t('workbench.search.views'), 'views')}
        {check(t('workbench.search.allFolders'), 'allFolders')}
        {check(t('workbench.search.matchCase'), 'matchCase')}
        {check(t('workbench.search.regex'), 'regex')}
      </Group>
      <button
        type="button"
        className={cls('row', 'moreRow')}
        onClick={() => {
          onChange(resetFilter(filter));
        }}
      >
        <span className={cls('rowText')}>{t('workbench.search.reset')}</span>
      </button>
    </div>
  );
}

/** "Properties...": the keys of the model's properties, read when the group opens. */
function PropertyKeys({
  modelId,
  filter,
  onChange,
}: {
  modelId: string;
  filter: TreeFilter;
  onChange: (filter: TreeFilter) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const keys = useQuery({ ...propertyKeysQuery(modelId), enabled: open });
  return (
    <Group title={t('workbench.search.properties')} onToggle={setOpen}>
      {keys.data === undefined ? (
        <p className={cls('muted', 'pickerNote')}>{t('workbench.search.searching')}</p>
      ) : keys.data.keys.length === 0 ? (
        <p className={cls('muted', 'pickerNote')}>{t('workbench.search.noProperties')}</p>
      ) : (
        keys.data.keys.map((key) => (
          <Check
            key={key}
            label={key}
            checked={filter.propertyKeys.includes(key)}
            onChange={() => {
              onChange({ ...filter, propertyKeys: toggled(filter.propertyKeys, key) });
            }}
          />
        ))
      )}
    </Group>
  );
}

/** The model's specializations: those of elements first, then of relationships, each by name. */
function Specializations({
  modelId,
  filter,
  onChange,
}: {
  modelId: string;
  filter: TreeFilter;
  onChange: (filter: TreeFilter) => void;
}) {
  const { t } = useTranslation();
  const model = useModel(modelId);
  const profiles = [...(model.data?.profiles ?? [])].sort(
    (a, b) =>
      Number(isRelationshipType(a.conceptType)) - Number(isRelationshipType(b.conceptType)) ||
      compareLabels(a.name, b.name),
  );
  return (
    <Group title={t('workbench.search.specializations')}>
      {profiles.length === 0 ? (
        <p className={cls('muted', 'pickerNote')}>{t('workbench.search.noSpecializations')}</p>
      ) : (
        profiles.map((profile) => (
          <Check
            key={profile.id}
            label={profile.name}
            icon={profile.conceptType}
            checked={filter.specializations.includes(profile.id)}
            onChange={() => {
              onChange({
                ...filter,
                specializations: toggled(filter.specializations, profile.id),
              });
            }}
          />
        ))
      )}
    </Group>
  );
}

/** A group of options that opens in place, as the classic shell's submenus do. */
function Group({
  title,
  open: initially = false,
  onToggle,
  children,
}: {
  title: string;
  open?: boolean;
  onToggle?: (open: boolean) => void;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(initially);
  return (
    <section className={cls('filterGroup')}>
      <button
        type="button"
        className={cls('row', 'groupRow')}
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
          onToggle?.(!open);
        }}
      >
        <span className={cls('rowText')}>{title}</span>
        <span aria-hidden="true">{open ? '⌃' : '⌄'}</span>
      </button>
      {open ? <div className={cls('groupBody')}>{children}</div> : null}
    </section>
  );
}
