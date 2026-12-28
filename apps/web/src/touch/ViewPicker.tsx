// The view picker of the touch shell (touch-shell-plan §2.2): the views of the model, found by the
// search of the model tree with only views (the `search` route), as many as the route answers at
// most, with a field that finds them by name as one types, and the views opened last in this
// browser first. When the model has more views than that, the list says so, the field asks the
// app-api for the views with the name typed, as many again at most, and a button at the end of
// the list reads the next views of either, as many again each time (#183). `New View` creates a view
// (`NewView.tsx`), and a view's `⋯` shows its sheet, which renames, duplicates, deletes, and edits
// its properties (`ObjectSheet.tsx`, #174). On a phone it covers the screen; on a wide screen it
// is a panel. The list of all views is virtual (#280): only the rows in sight, and a few beside
// them, are in the page, so that thousands of views scroll and filter on a phone.

import { defaultRangeExtractor, useVirtualizer, type Range } from '@tanstack/react-virtual';
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Dialog, Heading, Input, Modal, ModalOverlay, SearchField } from 'react-aria-components';
import { useTranslation } from 'react-i18next';

import { ClassIcon } from '../icons.tsx';
import { KeptControls, NotReadAgain } from '../KeptContent.tsx';
import { useRowKeys } from '../model/rowKeys.ts';
import { BackLayer } from './BackLayer.tsx';
import { useModelSearch } from './modelSearch.ts';
import { recentViews } from './recentViews.ts';
import { cls } from './classes.ts';

interface ViewItem {
  readonly id: string;
  readonly label: string;
  readonly type: string;
}

const VIEWS = { views: true };
const VIEW_KINDS = ['view'] as const;
/** The height of a row before it is measured: a target of 44 px and its border. */
const ROW_HEIGHT = 48;
const estimateRow = () => ROW_HEIGHT;
const idOf = (view: ViewItem) => view.id;

/**
 * The rows of all views, as a list of which only the rows in sight of `scroller` and a few beside
 * them are in the page (#280). The list lies below `head`, the recent views and the notes in the
 * same scroller, whose height the virtualiser takes as its margin: it is measured whenever `head`
 * changes size, also as an element in it comes or goes. A row that holds the focus stays in the
 * page while it scrolls out of sight, so that the focus stays on it.
 */
function AllViewRows({
  views,
  scroller,
  head,
  label,
  rowOf,
}: {
  views: readonly ViewItem[];
  scroller: HTMLElement | null;
  head: HTMLElement | null;
  label: string;
  rowOf: (view: ViewItem) => ReactNode;
}) {
  const list = useRef<HTMLUListElement>(null);
  const [margin, setMargin] = useState(0);
  useLayoutEffect(() => {
    const element = list.current;
    if (
      scroller === null ||
      head === null ||
      element === null ||
      typeof ResizeObserver === 'undefined'
    ) {
      return undefined;
    }
    const observer = new ResizeObserver(() => {
      const top =
        element.getBoundingClientRect().top -
        scroller.getBoundingClientRect().top -
        scroller.clientTop +
        scroller.scrollTop;
      setMargin((current) => (Math.abs(current - top) < 1 ? current : top));
    });
    // A new observation reports the size at once, so the margin is measured now too.
    observer.observe(head, { box: 'border-box' });
    return () => {
      observer.disconnect();
    };
  }, [scroller, head]);
  const places = useMemo(() => new Map(views.map((view, index) => [view.id, index])), [views]);
  const [focused, setFocused] = useState<string | undefined>(undefined);
  const rangeExtractor = useCallback(
    (range: Range) => {
      const indexes = defaultRangeExtractor(range);
      const place = focused === undefined ? undefined : places.get(focused);
      return place === undefined || indexes.includes(place)
        ? indexes
        : [...indexes, place].sort((a, b) => a - b);
    },
    [focused, places],
  );
  const getItemKey = useRowKeys(views, idOf);
  const virtual = useVirtualizer({
    count: views.length,
    getScrollElement: () => scroller,
    estimateSize: estimateRow,
    getItemKey,
    rangeExtractor,
    overscan: 10,
    scrollMargin: margin,
  });
  return (
    <ul
      ref={list}
      className={cls('rows', 'virtualRows')}
      aria-label={label}
      style={{ height: virtual.getTotalSize() }}
      onFocus={(event) => {
        const row = event.target.closest('li');
        setFocused(views[Number(row?.dataset.index)]?.id);
      }}
      onBlur={(event) => {
        if (
          !(event.relatedTarget instanceof Node) ||
          !event.currentTarget.contains(event.relatedTarget)
        ) {
          setFocused(undefined);
        }
      }}
    >
      {virtual.getVirtualItems().map((item) => {
        const view = views[item.index];
        return view === undefined ? null : (
          <li
            key={item.key}
            data-index={item.index}
            ref={virtual.measureElement}
            className={cls('pickRow', 'virtualRow')}
            // The list's size and the row's place in it, as most of its rows are not in the page.
            aria-setsize={views.length}
            aria-posinset={item.index + 1}
            style={{ transform: `translateY(${String(item.start - margin)}px)` }}
          >
            {rowOf(view)}
          </li>
        );
      })}
    </ul>
  );
}

export function ViewPicker({
  modelId,
  open,
  canEdit,
  onClose,
  onChoose,
  onDetails,
  onNew,
  overView,
  children,
}: {
  modelId: string;
  open: boolean;
  /**
   * Whether the picker lies over a view, as a layer that back closes (#220). Without a view, it is
   * the model's screen, the overview of its views, which back leaves as it leaves any screen.
   */
  overView: boolean;
  canEdit: boolean;
  onClose: () => void;
  onChoose: (viewId: string) => void;
  /** Shows the sheet of a view, over the picker. */
  onDetails: (view: { readonly id: string; readonly label: string; readonly type: string }) => void;
  /** Asks for a new view. */
  onNew: () => void;
  /** The sheet that `onNew` opens over the picker, which waits with the picker's list (#596). */
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const list = useModelSearch(modelId, VIEWS, VIEW_KINDS, text, open);
  const { search, reads, later, all, shown, limited, more, next, readingMore, busy } = list;
  const { moreFailed, wanted } = list;
  const views = useMemo<readonly ViewItem[]>(
    () => all.map((match) => ({ id: match.id, label: match.label, type: match.type })),
    [all],
  );
  const byId = useMemo(() => new Map(views.map((view) => [view.id, view])), [views]);
  // The views opened last in this browser, read again at each opening of the picker.
  const recent = useMemo(
    () =>
      open && wanted === ''
        ? recentViews(modelId).flatMap((id) => {
            const view = byId.get(id);
            return view === undefined ? [] : [view];
          })
        : [],
    [open, wanted, modelId, byId],
  );

  // The element whose scrolling shows the rows, and what lies above the list of all views in it,
  // once they are in the page.
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  const [head, setHead] = useState<HTMLDivElement | null>(null);

  const rowOf = (view: ViewItem) => (
    <>
      <button
        type="button"
        className={cls('row')}
        onClick={() => {
          setText('');
          onChoose(view.id);
        }}
      >
        <ClassIcon type={view.type} className={cls('listIcon')} />
        <span className={cls('rowText')}>{view.label}</span>
      </button>
      <button
        type="button"
        className={cls('barButton')}
        aria-label={t('touch.views.details', { name: view.label })}
        onClick={() => {
          onDetails(view);
        }}
      >
        <span aria-hidden="true">⋯</span>
      </button>
    </>
  );

  const picker = (
    <ModalOverlay
      className={cls('overlay')}
      isOpen={open}
      isDismissable
      onOpenChange={(isOpen) => {
        if (!isOpen) {
          setText('');
          onClose();
        }
      }}
    >
      <Modal className={cls('picker')}>
        {overView ? <BackLayer /> : null}
        <Dialog className={cls('pickerDialog')}>
          {({ close }) => (
            <>
              <div className={cls('pickerHead')}>
                <Heading slot="title" className={cls('pickerTitle')}>
                  {t('touch.views.title')}
                </Heading>
                <button
                  type="button"
                  className={cls('barButton')}
                  aria-label={t('touch.views.close')}
                  onClick={close}
                >
                  <span aria-hidden="true">✕</span>
                </button>
              </div>
              <SearchField
                className={cls('searchField')}
                aria-label={t('touch.views.search')}
                value={text}
                onChange={setText}
              >
                <Input className={cls('searchInput')} placeholder={t('touch.views.search')} />
              </SearchField>
              {canEdit ? (
                <div className={cls('objectActions')}>
                  <button
                    type="button"
                    className={cls('action', 'segmentAside')}
                    disabled={later.length > 0}
                    onClick={onNew}
                  >
                    {t('touch.views.new')}
                  </button>
                </div>
              ) : null}
              <div ref={setScroller} className={cls('pickerBody')}>
                {search.isPending ? (
                  <p role="status" className={cls('muted')}>
                    {t('touch.views.loading')}
                  </p>
                ) : reads.failed !== undefined ? (
                  <p role="alert" className={cls('error')}>
                    {t('touch.views.failed', { message: reads.failed.message })}
                  </p>
                ) : (
                  <>
                    {/* What lies above the list of all views, whose height places the list. */}
                    <div ref={setHead}>
                      {recent.length === 0 ? null : (
                        <section>
                          <h3 className={cls('sectionHeading')}>{t('touch.views.recent')}</h3>
                          <ul className={cls('rows')} aria-label={t('touch.views.recent')}>
                            {recent.map((view) => (
                              <li key={view.id} className={cls('pickRow')}>
                                {rowOf(view)}
                              </li>
                            ))}
                          </ul>
                        </section>
                      )}
                      <h3 className={cls('sectionHeading')}>{t('touch.views.all')}</h3>
                      {limited === undefined ? null : (
                        <p role="status" className={cls('muted')}>
                          {t('touch.views.limited', {
                            shown: limited.shown.toLocaleString('en'),
                            total: limited.total.toLocaleString('en'),
                          })}
                        </p>
                      )}
                    </div>
                    {shown.length === 0 ? (
                      // While more can be read, the note above says so instead.
                      more === undefined ? (
                        <p className={cls('muted')}>{t('touch.views.none')}</p>
                      ) : null
                    ) : (
                      <AllViewRows
                        views={shown}
                        scroller={scroller}
                        head={head}
                        label={t('touch.views.all')}
                        rowOf={rowOf}
                      />
                    )}
                    {moreFailed === undefined ? null : (
                      <p role="alert" className={cls('error')}>
                        {t('touch.views.moreFailed', { message: moreFailed.message })}
                      </p>
                    )}
                    {more === undefined ? null : (
                      <div className={cls('objectActions')}>
                        <button
                          type="button"
                          className={cls('action', 'segmentAside')}
                          disabled={busy}
                          onClick={more}
                        >
                          {readingMore
                            ? t('touch.views.readingMore')
                            : t('touch.views.more', { number: next.toLocaleString('en') })}
                        </button>
                      </div>
                    )}
                    <NotReadAgain unanswered={reads.unanswered} />
                  </>
                )}
              </div>
            </>
          )}
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
  return (
    <>
      {picker}
      <KeptControls unanswered={open ? later : []}>{children}</KeptControls>
    </>
  );
}
