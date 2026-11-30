// The view picker of the touch shell (touch-shell-plan §2.2): the views of the model, found by the
// search of the model tree with only views (the `search` route), as many as the route answers at
// most, with a field that finds them by name as one types, and the views opened last in this
// browser first. When the model has more views than that, the list says so, the field asks the
// app-api for the views with the name typed, as many again at most, and a button at the end of
// the list reads the next views of either, as many again each time (#183). `New View` creates a view
// (`NewView.tsx`), and a view's `⋯` shows its sheet, which renames, duplicates, deletes, and edits
// its properties (`ObjectSheet.tsx`, #174). On a phone it covers the screen; on a wide screen it
// is a panel.

import { useMemo, useState } from 'react';
import { Dialog, Heading, Input, Modal, ModalOverlay, SearchField } from 'react-aria-components';
import { useTranslation } from 'react-i18next';

import { ClassIcon } from '../icons.tsx';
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

export function ViewPicker({
  modelId,
  open,
  canEdit,
  onClose,
  onChoose,
  onDetails,
  onNew,
  overView,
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
}) {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const { search, all, shown, limited, more, next, readingMore, busy, moreFailed, wanted } =
    useModelSearch(modelId, VIEWS, VIEW_KINDS, text, open);
  const views = useMemo<readonly ViewItem[]>(
    () => all.map((match) => ({ id: match.id, label: match.label, type: match.type })),
    [all],
  );
  const recent =
    wanted === ''
      ? recentViews(modelId).flatMap((id) => views.filter((view) => view.id === id))
      : [];

  const row = (view: ViewItem) => (
    <li key={view.id} className={cls('pickRow')}>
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
    </li>
  );

  return (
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
                  <button type="button" className={cls('action', 'segmentAside')} onClick={onNew}>
                    {t('touch.views.new')}
                  </button>
                </div>
              ) : null}
              <div className={cls('pickerBody')}>
                {search.isPending ? (
                  <p role="status" className={cls('muted')}>
                    {t('touch.views.loading')}
                  </p>
                ) : search.isError && moreFailed === undefined ? (
                  <p role="alert" className={cls('error')}>
                    {t('touch.views.failed', { message: search.error.message })}
                  </p>
                ) : (
                  <>
                    {recent.length === 0 ? null : (
                      <section>
                        <h3 className={cls('sectionHeading')}>{t('touch.views.recent')}</h3>
                        <ul className={cls('rows')} aria-label={t('touch.views.recent')}>
                          {recent.map(row)}
                        </ul>
                      </section>
                    )}
                    <section>
                      <h3 className={cls('sectionHeading')}>{t('touch.views.all')}</h3>
                      {limited === undefined ? null : (
                        <p role="status" className={cls('muted')}>
                          {t('touch.views.limited', {
                            shown: limited.shown.toLocaleString('en'),
                            total: limited.total.toLocaleString('en'),
                          })}
                        </p>
                      )}
                      {shown.length === 0 ? (
                        // While more can be read, the note above says so instead.
                        more === undefined ? (
                          <p className={cls('muted')}>{t('touch.views.none')}</p>
                        ) : null
                      ) : (
                        <ul className={cls('rows')} aria-label={t('touch.views.all')}>
                          {shown.map(row)}
                        </ul>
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
                    </section>
                  </>
                )}
              </div>
            </>
          )}
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}
