// The view picker of the touch shell (touch-shell-plan §2.2): the views of the model, found by the
// search of the model tree with only views (the `search` route), as many as the route answers at
// most, with a field that finds them by name as one types, and the views opened last in this
// browser first. When the model has more views than that, the list says so, and the field asks
// the app-api for the views with the name typed, as many again at most: a view is found by a name
// that narrows the views to that many, which every model within the capacity budget allows
// (ADR-0010). On a phone it covers the screen; on a wide screen it is a panel. Creating, renaming, duplicating, and deleting
// views follow in T6.

import { useQuery } from '@tanstack/react-query';
import { searchParams, NO_FILTER } from '@webarchi/editing';
import { useMemo, useState } from 'react';
import { Dialog, Heading, Input, Modal, ModalOverlay, SearchField } from 'react-aria-components';
import { useTranslation } from 'react-i18next';

import { searchQuery } from '../api/queries.ts';
import { ClassIcon } from '../icons.tsx';
import { recentViews } from './recentViews.ts';
import { cls } from './classes.ts';

/** The most matches that the search answers (the app-api's MAX_SEARCH_LIMIT). */
const MOST_VIEWS = 5000;

/** The search for the views of the model whose names hold a text, or all of them. */
const viewsNamed = (text: string) =>
  `${searchParams({ ...NO_FILTER, text, views: true })}&limit=${String(MOST_VIEWS)}`;

interface ViewItem {
  readonly id: string;
  readonly label: string;
  readonly type: string;
}

export function ViewPicker({
  modelId,
  open,
  onClose,
  onChoose,
}: {
  modelId: string;
  open: boolean;
  onClose: () => void;
  onChoose: (viewId: string) => void;
}) {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const all = useQuery({ ...searchQuery(modelId, viewsNamed('')), enabled: open });
  const complete = all.data !== undefined && all.data.total <= all.data.matches.length;
  const typed = text.trim();
  // A complete list is filtered here as one types; otherwise the app-api finds the names.
  const asked = !complete && typed !== '';
  const named = useQuery({
    ...searchQuery(modelId, viewsNamed(typed)),
    enabled: open && asked,
  });
  const search = asked ? named : all;
  const views = useMemo<readonly ViewItem[]>(
    () =>
      (all.data?.matches ?? [])
        .filter((match) => match.kind === 'view')
        .map((match) => ({ id: match.id, label: match.label, type: match.type })),
    [all.data],
  );
  // Case folded as the app-api folds it, the same in every locale of the browser.
  const wanted = typed.toLowerCase();
  const shown = asked
    ? (named.data?.matches ?? [])
        .filter((match) => match.kind === 'view')
        .map((match) => ({ id: match.id, label: match.label, type: match.type }))
    : wanted === ''
      ? views
      : views.filter((view) => view.label.toLowerCase().includes(wanted));
  const limited =
    search.data !== undefined && search.data.total > search.data.matches.length
      ? { shown: search.data.matches.length, total: search.data.total }
      : undefined;
  const recent =
    wanted === ''
      ? recentViews(modelId).flatMap((id) => views.filter((view) => view.id === id))
      : [];

  const row = (view: ViewItem) => (
    <li key={view.id}>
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
              <div className={cls('pickerBody')}>
                {search.isPending ? (
                  <p role="status" className={cls('muted')}>
                    {t('touch.views.loading')}
                  </p>
                ) : search.isError ? (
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
                        <p className={cls('muted')}>{t('touch.views.none')}</p>
                      ) : (
                        <ul className={cls('rows')} aria-label={t('touch.views.all')}>
                          {shown.map(row)}
                        </ul>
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
