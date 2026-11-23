// The view picker of the touch shell (touch-shell-plan §2.2): the views of the model, found by the
// search of the model tree with only views (the `search` route), with a field that filters them
// by name as one types, and the views opened last in this browser first. On a phone it covers the
// screen; on a wide screen it is a panel. Creating, renaming, duplicating, and deleting views
// follow in T6.

import { useQuery } from '@tanstack/react-query';
import { searchParams, NO_FILTER } from '@webarchi/editing';
import { useMemo, useState } from 'react';
import { Dialog, Heading, Input, Modal, ModalOverlay, SearchField } from 'react-aria-components';
import { useTranslation } from 'react-i18next';

import { searchQuery } from '../api/queries.ts';
import { ClassIcon } from '../icons.tsx';
import { recentViews } from './recentViews.ts';
import { cls } from './classes.ts';

/** The search that answers every view of the model, with the folders above them. */
const VIEWS_ONLY = searchParams({ ...NO_FILTER, views: true });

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
  const search = useQuery({ ...searchQuery(modelId, VIEWS_ONLY), enabled: open });
  const views = useMemo<readonly ViewItem[]>(
    () =>
      (search.data?.matches ?? [])
        .filter((match) => match.kind === 'view')
        .map((match) => ({ id: match.id, label: match.label, type: match.type })),
    [search.data],
  );
  const wanted = text.trim().toLocaleLowerCase();
  const shown =
    wanted === '' ? views : views.filter((view) => view.label.toLocaleLowerCase().includes(wanted));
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
