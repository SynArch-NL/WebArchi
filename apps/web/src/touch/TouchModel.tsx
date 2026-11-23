// An open model in the touch shell (touch-shell-plan §2.2): the bar with the way back to the
// models and the view picker under the names of the model and the view, the view on the rest of
// the screen, and the details sheet of what is selected. The view comes from the route, so that a
// link, a reload, and a switch of the shell show it; a switch from the classic shell hands over its
// active view and the components selected there, and a switch back hands over this view and its
// selection (`shell.ts`). Without a view, the picker opens.

import { useQuery } from '@tanstack/react-query';
import { defaultName } from '@webarchi/core';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { modelQuery, viewQuery } from '../api/queries.ts';
import { useEditing, useUndoKeys } from '../editing/EditingContext.tsx';
import { Notices } from '../editing/EditingControls.tsx';
import { canEditWith } from '../model/access.ts';
import { hrefOf, navigate } from '../routing.ts';
import { clearHandover, peekHandover, provideHandover } from '../shells/shell.ts';
import { useCompact, useExpanded } from './compact.ts';
import { rememberView } from './recentViews.ts';
import { TouchBar } from './TouchBar.tsx';
import { HistoryButtons, UndoOffer } from './TouchHistory.tsx';
import { TouchView } from './TouchView.tsx';
import { ViewPicker } from './ViewPicker.tsx';
import styles from './Touch.module.css';

export function TouchModel({ modelId, viewId }: { modelId: string; viewId?: string }) {
  const { t } = useTranslation();
  const model = useQuery(modelQuery(modelId));
  const content = useQuery({ ...viewQuery(modelId, viewId ?? ''), enabled: viewId !== undefined });
  /**
   * What a switch from the classic shell handed over: read while rendering, which React may do
   * more than once, and taken when its view shows, which the route may bring after the first
   * render.
   */
  const [handover] = useState(() => peekHandover(modelId));
  const applied = useRef(false);
  const [selection, setSelection] = useState<readonly string[]>([]);
  const [picking, setPicking] = useState(false);
  /**
   * Whether the view's details sheet is expanded, kept here with the one message after an edit,
   * which outlives a change of the view within its time and gives way to the sheet that covers the
   * bottom below 1024 pixels, or keeps beside its panel from them (#186).
   */
  const [detailsOpen, setDetailsOpen] = useState(false);
  // Another view starts with the sheet folded, as it did when the view kept it.
  useEffect(() => {
    setDetailsOpen(false);
  }, [viewId]);
  const expanded = useExpanded();
  const sheetShown = detailsOpen && viewId !== undefined && content.data !== undefined;
  const editing = useEditing();
  // Ctrl+Z and Ctrl+Y (Cmd on a Mac), as in the classic shell.
  useUndoKeys(editing);
  const compact = useCompact();
  const canEdit = canEditWith(model.data?.access);

  // The selection belongs to the view: another view starts without one, and the view that a
  // switch handed over starts with what was selected in it.
  useEffect(() => {
    if (handover !== undefined && !applied.current && handover.viewId === viewId) {
      applied.current = true;
      clearHandover(handover);
      setSelection(handover.selection);
    } else {
      if (handover !== undefined && !applied.current && viewId !== undefined) {
        // Another view came first: what was handed over is no longer asked for.
        applied.current = true;
        clearHandover(handover);
      }
      setSelection([]);
    }
    if (viewId !== undefined) {
      rememberView(modelId, viewId);
    }
  }, [modelId, viewId, handover]);
  // Without a view, and without one still coming from a switch, the picker opens: at the start,
  // and when the view left the model.
  useEffect(() => {
    if (viewId === undefined && (handover?.viewId === undefined || applied.current)) {
      setPicking(true);
    }
  }, [viewId, handover]);

  // What a switch to the classic shell hands over: this view and its selection.
  const latest = useRef({ modelId, viewId, selection });
  latest.current = { modelId, viewId, selection };
  useEffect(
    () =>
      provideHandover(() => {
        const { modelId: model, viewId: view, selection: selected } = latest.current;
        return {
          modelId: model,
          ...(view === undefined ? {} : { viewId: view }),
          selection: view === undefined ? [] : selected,
        };
      }),
    [],
  );

  const modelName = model.data?.name ?? t('touch.view.opening');
  const read = content.data?.view;
  // A view without a name has the default name of its class, as the details sheet names it.
  const viewName =
    viewId === undefined
      ? t('touch.views.choose')
      : read !== undefined
        ? typeof read.name === 'string' && read.name !== ''
          ? read.name
          : defaultName(read.eClass)
        : content.isError
          ? t('touch.views.choose')
          : t('touch.view.loading');
  return (
    <div className={styles.shell}>
      <TouchBar
        start={
          <a
            className={styles.barButton}
            href={hrefOf({ screen: 'library' })}
            aria-label={t('touch.models')}
          >
            <span aria-hidden="true">☰</span>
          </a>
        }
        title={
          <button
            type="button"
            className={styles.barTitleButton}
            aria-haspopup="dialog"
            aria-label={t('touch.views.current', { model: modelName, view: viewName })}
            onClick={() => {
              setPicking(true);
            }}
          >
            <span className={styles.barModel}>{modelName}</span>
            <span aria-hidden="true">›</span>
            <span className={styles.barView}>{viewName}</span>
            <span aria-hidden="true">▾</span>
          </button>
        }
        end={<HistoryButtons redo={!compact} />}
        // On a phone, redo is in `⋯` (§2.2).
        more={
          compact
            ? [
                {
                  id: 'redo',
                  label:
                    editing.state.redo === undefined
                      ? t('editing.redo')
                      : t('editing.redoLabel', { label: editing.state.redo }),
                  disabled: editing.state.redo === undefined,
                },
              ]
            : []
        }
        onMore={(id) => {
          if (id === 'redo') {
            void editing.redo();
          }
        }}
      />
      <Notices />
      <main className={styles.stage}>
        {model.isError ? (
          <p role="alert" className={styles.error}>
            {t('touch.view.modelFailed', { message: model.error.message })}
          </p>
        ) : viewId === undefined ? (
          <div className={styles.emptyStage}>
            <button
              type="button"
              className={styles.primary}
              onClick={() => {
                setPicking(true);
              }}
            >
              {t('touch.views.choose')}
            </button>
          </div>
        ) : (
          <TouchView
            // A change of the user's access mounts the view again, read-only or editable.
            key={`${viewId}:${String(canEdit)}`}
            modelId={modelId}
            viewId={viewId}
            canEdit={canEdit}
            detailsOpen={detailsOpen}
            onDetailsOpenChange={setDetailsOpen}
            selection={selection}
            onSelect={setSelection}
          />
        )}
      </main>
      <UndoOffer hidden={sheetShown && !expanded} beside={sheetShown && expanded} />
      <ViewPicker
        modelId={modelId}
        open={picking}
        onClose={() => {
          setPicking(false);
        }}
        onChoose={(chosen) => {
          setPicking(false);
          navigate({ screen: 'workbench', modelId, viewId: chosen });
        }}
      />
    </div>
  );
}
