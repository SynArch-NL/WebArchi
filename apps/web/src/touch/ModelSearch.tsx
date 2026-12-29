// The search over the model of the touch shell (touch-shell-plan §2.6, #173): `🔍` opens it. It
// has the filters of the classic shell's tree search (Archi's SearchWidget), which both shells take
// from `model/searchFilter.ts`: the name, the documentation, and the property values to find the
// text in; property keys; specializations; concept types by layer; views; all folders; match case;
// and regular expressions, with Archi's reset. The `search` route applies them, as for the classic
// tree (`searchParams` of `@webarchi/editing`). The text applies once typing rests, or at once with
// Enter. A match opens its details; a view opens. A sheet that a match opens comes
// over the search, which stays as it was beneath it. The folder view and `New Element` have buttons
// of their own in the bar (#191).
//
// On a phone it covers the screen; on a wider screen it is a panel.

import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { useVirtualizer, type Virtualizer } from '@tanstack/react-virtual';
import type { SearchNode, SearchResponse, TreeNode } from '@webarchi/app-api-client';
import { isFiltering, NO_FILTER, searchParams, type TreeFilter } from '@webarchi/editing';
import { useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Dialog, Heading, Input, Modal, ModalOverlay, SearchField } from 'react-aria-components';
import { useTranslation } from 'react-i18next';

import { panelReads } from '../api/panelReads.ts';
import { searchQuery } from '../api/queries.ts';
import { ClassIcon } from '../icons.tsx';
import { NotReadAgain } from '../KeptContent.tsx';
import { useRowKeys } from '../model/rowKeys.ts';
import {
  filterOptions,
  filtersChosen,
  usePropertyKeyOptions,
  useRestedText,
  useSpecializationOptions,
  type FilterOption,
  type FilterProps,
  type ReadOptions,
} from '../model/searchFilter.ts';
import { BackLayer } from './BackLayer.tsx';
import { cls } from './classes.ts';
import { Check } from './ObjectFields.tsx';

const NO_MATCHES: readonly SearchNode[] = [];
const idOf = (match: SearchNode) => match.id;

/** What the search hands to the shell. */
interface SearchActions {
  readonly modelId: string;
  /** A match chosen: a concept, a folder, or a view. */
  readonly onChoose: (match: TreeNode) => void;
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
        <BackLayer />
        <Dialog className={cls('pickerDialog')}>
          {({ close }) => <SearchContent {...actions} close={close} />}
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}

function SearchContent({
  modelId,
  close,
  onChoose,
}: SearchActions & { readonly close: () => void }) {
  const { t } = useTranslation();
  const [filter, setFilter] = useState<TreeFilter>(NO_FILTER);
  // The text applies once typing rests; Enter applies it at once.
  const { text, apply } = useRestedText(filter.text);
  const [showFilters, setShowFilters] = useState(false);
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
  const getItemKey = useRowKeys(matches, idOf);
  const virtual = useVirtualizer({
    count: matches.length,
    getScrollElement: () => body.current,
    estimateSize: () => 56,
    getItemKey,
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
      <SearchPane
        modelId={modelId}
        filter={filter}
        setFilter={setFilter}
        onApply={apply}
        showFilters={showFilters}
        setShowFilters={setShowFilters}
        chosen={chosen}
        body={body}
        search={search}
        filtering={filtering}
        matches={matches}
        folders={folders}
        virtual={virtual}
        onChoose={onChoose}
      />
    </>
  );
}

/** The search's field, its filters, and its matches. */
function SearchPane({
  modelId,
  filter,
  setFilter,
  onApply,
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
  /** Applies the text at once. */
  onApply: (text: string) => void;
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
  const { failed, unanswered } = panelReads(search);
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
          onApply(filter.text);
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
        ) : failed !== undefined ? (
          <p role="alert" className={cls('error', 'pickerNote')}>
            {t('workbench.search.failed', { message: failed.message })}
          </p>
        ) : search.data === undefined ? (
          <p role="status" className={cls('muted', 'pickerNote')}>
            {t('workbench.search.searching')}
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
        <NotReadAgain unanswered={unanswered} />
      </div>
    </>
  );
}

/** The options of the filter, in the order of the classic shell's menu, as rows for a finger. */
function FilterOptions({ modelId, ...props }: FilterProps & { modelId: string }) {
  const { t } = useTranslation();
  const options = filterOptions(props, t);
  return (
    <div className={cls('filters')} role="group" aria-label={t('workbench.search.options')}>
      <Group title={t('touch.search.in')} open>
        <Checks options={options.fields} />
      </Group>
      <PropertyKeys modelId={modelId} {...props} />
      <Specializations modelId={modelId} {...props} />
      {options.types.map((menu) => (
        <Group key={menu.id} title={menu.title}>
          <Checks options={menu.groups.flat()} />
        </Group>
      ))}
      <Group title={t('touch.search.more')} open>
        <Checks options={[options.views, ...options.ways]} />
      </Group>
      <button type="button" className={cls('row', 'moreRow')} onClick={options.reset}>
        <span className={cls('rowText')}>{t('workbench.search.reset')}</span>
      </button>
    </div>
  );
}

/** Options of the filter as rows, each with its check box and icon. */
function Checks({ options }: { options: readonly FilterOption[] }) {
  return options.map(({ id, ...option }) => <Check key={id} {...option} />);
}

/** "Properties...": the keys of the model's properties, read when the group opens. */
function PropertyKeys({ modelId, ...props }: FilterProps & { modelId: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const { options, error } = usePropertyKeyOptions(modelId, props, open);
  return (
    <Group title={t('workbench.search.properties')} onToggle={setOpen}>
      <OfModel options={options} error={error} none={t('workbench.search.noProperties')} />
    </Group>
  );
}

/** The model's specializations. */
function Specializations({ modelId, ...props }: FilterProps & { modelId: string }) {
  const { t } = useTranslation();
  const { options, error } = useSpecializationOptions(modelId, props);
  return (
    <Group title={t('workbench.search.specializations')}>
      <OfModel options={options} error={error} none={t('workbench.search.noSpecializations')} />
    </Group>
  );
}

/** What the model has as options, why they could not be read, that it has none, or that it is read. */
function OfModel({ options, error, none }: ReadOptions & { none: string }) {
  const { t } = useTranslation();
  return (
    <>
      {error === undefined ? null : (
        <p role="alert" className={cls('error', 'pickerNote')}>
          {error}
        </p>
      )}
      {options !== undefined && options.length > 0 ? (
        <Checks options={options} />
      ) : error === undefined ? (
        <p className={cls('muted', 'pickerNote')}>
          {options === undefined ? t('workbench.search.searching') : none}
        </p>
      ) : null}
    </>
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
    <section>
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
