// The workbench of a model: Archi's familiar layout of dockable panels around the editor area
// (archi-analysis §6). A link to a view opens that view in it. Its header has Undo and Redo of the
// model's edits (EditingContext.tsx), with their keys, and the messages of edits that were not
// made. The open model around it (`OpenModel`) holds the editing and sends the user back to the
// library when the access is lost; it stays when the user switches to the touch shell, which gets
// the active view and its selection (`shell.ts`, ADR-0020).

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { DockviewReact, themeDark, themeLight, type DockviewApi } from 'dockview-react';
import 'dockview-react/dist/styles/dockview.css';
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';

import { modelQuery } from '../api/queries.ts';
import { useEditingActions, useUndoKeys } from '../editing/EditingContext.tsx';
import { Notices, UndoRedo } from '../editing/EditingControls.tsx';
import { addressable, useIdChanges } from '../model/idRepair.ts';
import { OpenModel } from '../model/OpenModel.tsx';
import { withChangedId } from '../model/selected.ts';
import { hrefOf } from '../routing.ts';
import { UserMenu } from '../session/UserMenu.tsx';
import { peekHandover, provideHandover, takeHandover } from '../shells/shell.ts';
import {
  defaultLayout,
  editorAreaPosition,
  forgetLayout,
  restorePanel,
  isPanelId,
  keepEditorArea,
  lastingTitle,
  saveLayout,
  savedLayout,
  viewInFront,
  viewPanelId,
  type PanelId,
} from './layout.ts';
import { closeFindReplace } from '../model/findReplace.ts';
import { FindReplaceDialog } from '../dialog/FindReplaceDialog.tsx';
import { ExchangeDialogs } from '../exchange/ExchangeDialogs.tsx';
import { ManagerDialogs } from '../dialog/ManagerDialogs.tsx';
import { closeManager } from '../model/managers.ts';
import { PANELS } from './panels.tsx';
import { requestValidation } from '../model/validation.ts';
import styles from './Workbench.module.css';
import {
  useWorkbench,
  WorkbenchProvider,
  type OpenView,
  type ShownPanel,
} from './WorkbenchContext.tsx';

function usePrefersDark(): boolean {
  const query = '(prefers-color-scheme: dark)';
  const [dark, setDark] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const onChange = () => {
      setDark(media.matches);
    };
    media.addEventListener('change', onChange);
    return () => {
      media.removeEventListener('change', onChange);
    };
  }, []);
  return dark;
}

export function Workbench({ modelId, viewId }: { modelId: string; viewId?: string }) {
  const { t } = useTranslation();
  // The model with the user's `access`; the open model reads it again on focus (ADR-0016).
  const model = useQuery(modelQuery(modelId));
  /** Whether the workbench opens with a selection that a switch handed over (ADR-0020). */
  const [selectionHandedOver] = useState(() => (peekHandover(modelId)?.selection.length ?? 0) > 0);
  const dark = usePrefersDark();
  const dockview = useRef<DockviewApi | undefined>(undefined);
  const [ready, setReady] = useState(false);
  /** The openings of views, so that each opening of an open view selects again. */
  const requests = useRef(0);
  /** The view panel that was activated last, which a switch hands over while it is in front. */
  const lastViewPanel = useRef<string | undefined>(undefined);
  const title = (id: PanelId) => t(`workbench.panels.${id}`);

  // A view opens as a tab in the editor area, next to the other views; an open view comes to the
  // front, and selects the concept it was opened for. In a layout without an editor area, as after
  // the user closed its placeholder tab and its last view, the view opens in an area of its own
  // where the default layout has the editor area, and not among the tabs of the active panel.
  const openView = useCallback(
    (view: OpenView) => {
      const api = dockview.current;
      if (api === undefined) {
        return;
      }
      const id = viewPanelId(view.id);
      requests.current += 1;
      const params = {
        viewId: view.id,
        modelId,
        request: requests.current,
        // Always set, so that an opening without one clears what an earlier one asked: dockview
        // merges the parameters of an open panel.
        select: view.select,
      };
      const open = api.getPanel(id);
      if (open !== undefined) {
        open.api.updateParameters(params);
        if (view.inactive !== true) {
          open.api.setActive();
        }
        return;
      }
      const editor =
        api.panels.find(
          (panel) => panel.id === api.activePanel?.id && panel.id.startsWith('view:'),
        ) ??
        api.panels.find((panel) => panel.id.startsWith('view:')) ??
        api.getPanel('welcome');
      const position =
        editor === undefined ? editorAreaPosition(api) : { referencePanel: editor.id };
      api.addPanel({
        id,
        component: 'view',
        title: view.label,
        params,
        ...(position === undefined ? {} : { position }),
        ...(view.inactive === true ? { inactive: true } : {}),
      });
    },
    [modelId],
  );

  const closeViews = useCallback((ids: readonly string[]) => {
    const api = dockview.current;
    for (const id of ids) {
      api?.getPanel(viewPanelId(id))?.api.close();
    }
  }, []);

  // A view that this client gave a new ID, or its old one again by Undo (issue #459): its tab
  // follows, in its place, in front of its area and active as it was. A tab of the new ID that is
  // open already stays, and one ID that no address names closes the tab, as its view cannot be read.
  // The figures selected in it (`selected`, the workbench's selection in it) stay selected in the
  // new tab when that is in front of its area (ADR-0007, choice 10).
  const replaceView = useCallback(
    (from: string, to: string, selected: readonly string[]) => {
      const api = dockview.current;
      const old = api?.getPanel(viewPanelId(from));
      if (api === undefined || old === undefined) {
        return;
      }
      if (!addressable(to) || api.getPanel(viewPanelId(to)) !== undefined) {
        old.api.close();
        return;
      }
      const { group } = old;
      const previous = api.activePanel;
      const active = previous?.id === old.id;
      const select = selected.length > 0 && old.api.isVisible ? selected : undefined;
      requests.current += 1;
      api.addPanel({
        id: viewPanelId(to),
        component: 'view',
        title: lastingTitle(old) ?? t('views.loading'),
        params: { viewId: to, modelId, request: requests.current, select },
        position: { referencePanel: old.id, index: group.panels.indexOf(old) },
        inactive: !active,
      });
      // Added at the old tab's place, the new tab comes to the front of its area as the old one
      // goes, when that was in front; closing it activates the area, which gives way to the panel
      // that was active.
      old.api.close();
      if (!active && previous !== undefined && api.activePanel?.id !== previous.id) {
        previous.api.setActive();
      }
    },
    // The placeholder title comes from the catalogue.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [modelId],
  );

  // A panel comes to the front; a closed one comes back where the default layout has it.
  const showPanel = useCallback((id: ShownPanel) => {
    const api = dockview.current;
    if (api === undefined) {
      return;
    }
    const open = api.getPanel(id);
    if (open !== undefined) {
      open.api.setActive();
      return;
    }
    restorePanel(api, id, title);
    // The titles come from the catalogue.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The view of a link opens once the layout is there, also when the link changes; after a switch
  // from the touch shell, with the components that were selected there.
  useEffect(() => {
    if (ready && viewId !== undefined) {
      const handover = takeHandover(modelId, viewId);
      openView({
        id: viewId,
        label: t('views.loading'),
        ...(handover === undefined ? {} : { select: handover.selection }),
      });
    }
    // The title is a placeholder until the view is read; a new language does not reopen it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, viewId, openView]);

  // The Find/Replace dialog belongs to the model's workbench: it closes when the workbench goes.
  useEffect(() => closeFindReplace, []);

  // Ctrl+Shift+8 shows the Validator (Archi's key of Show Validator, M1+M2+8). A Validator that
  // was closed opens anew and validates, as Archi's view does when it is created; an open one comes
  // to the front with its results.
  const client = useQueryClient();
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.code === 'Digit8') {
        event.preventDefault();
        if (dockview.current?.getPanel('validator') === undefined) {
          void requestValidation(client, modelId);
        }
        showPanel('validator');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [showPanel, client, modelId]);

  const resetLayout = () => {
    const api = dockview.current;
    if (api !== undefined) {
      forgetLayout();
      api.clear();
      defaultLayout(api, title);
    }
  };

  // A manager belongs to the model of the workbench.
  useEffect(() => closeManager, [modelId]);

  return (
    <OpenModel modelId={modelId}>
      <WorkbenchProvider
        modelId={modelId}
        access={model.data?.access}
        openView={openView}
        showPanel={showPanel}
        closeViews={closeViews}
        selectionHandedOver={selectionHandedOver}
      >
        <UndoKeys />
        <IdChanges replaceView={replaceView} />
        <Handover
          shownView={() => {
            // The view in front of the editor area, also while it is still read and drawn; before
            // the layout is there, the view that the route asks for. A closed view, or another
            // tab in front, hands over none.
            const api = dockview.current;
            return api === undefined ? viewId : viewInFront(api, lastViewPanel.current);
          }}
        />
        <div className={styles.workbench}>
          <header className={styles.header}>
            <a href={hrefOf({ screen: 'library' })} className={styles.back}>
              {t('workbench.allModels')}
            </a>
            <h1 className={styles.title}>
              {model.data?.name ?? (model.isError ? t('app.title') : t('workbench.loading'))}
            </h1>
            <UndoRedo />
            <button type="button" className={styles.button} onClick={resetLayout}>
              {t('workbench.resetLayout')}
            </button>
            <UserMenu />
          </header>
          <WorkbenchNotices dock={dockview} />
          {/* A later read that fails, as when the app-api does not answer for a moment, leaves the
              panels with what was typed in them, and says so above them (#580). */}
          {model.isRefetchError ? (
            <p role="alert" className={styles.notReadAgain}>
              {t('workbench.notReadAgain', { message: model.error.message })}
            </p>
          ) : null}
          {model.isLoadingError ? (
            <p role="alert" className={styles.error}>
              {t('workbench.failed', { message: model.error.message })}
            </p>
          ) : (
            <DockviewReact
              className={styles.dock ?? ''}
              theme={dark ? themeDark : themeLight}
              components={PANELS}
              onReady={({ api }) => {
                dockview.current = api;
                const saved = savedLayout();
                try {
                  if (saved === undefined) {
                    throw new Error('No saved layout');
                  }
                  api.fromJSON(saved);
                  // The views of another model stay closed, as do the tabs that the end of a
                  // session closed in the kept layout; their editor area stays.
                  const closing = api.panels.filter(
                    (panel) => !isPanelId(panel.id) && panel.params?.modelId !== modelId,
                  );
                  keepEditorArea(api, closing, title);
                  for (const panel of closing) {
                    panel.api.close();
                  }
                  for (const panel of api.panels) {
                    // The titles come from the catalogue, not from the saved layout.
                    if (isPanelId(panel.id)) {
                      panel.api.setTitle(title(panel.id));
                    }
                  }
                } catch {
                  api.clear();
                  defaultLayout(api, title);
                }
                api.onDidLayoutChange(() => {
                  saveLayout(api);
                });
                if (api.activePanel?.id.startsWith('view:') === true) {
                  lastViewPanel.current = api.activePanel.id;
                }
                api.onDidActivePanelChange(({ panel }) => {
                  if (panel?.id.startsWith('view:') === true) {
                    lastViewPanel.current = panel.id;
                  }
                });
                setReady(true);
              }}
            />
          )}
          <WorkbenchFindReplace />
          <ManagerDialogs modelId={modelId} />
          <ExchangeDialogs modelId={modelId} />
        </div>
      </WorkbenchProvider>
    </OpenModel>
  );
}

/**
 * What a switch to the touch shell hands over: the active view, and the components selected in
 * it; a selection in the model tree, or of the view itself, hands over none. A view that is not
 * drawn yet, so not the workbench's active view, is the one that `shownView` names.
 */
function Handover({ shownView }: { shownView: () => string | undefined }) {
  const { modelId, activeView, selection } = useWorkbench();
  const latest = useRef({ modelId, activeView, selection, shownView });
  latest.current = { modelId, activeView, selection, shownView };
  useEffect(
    () =>
      provideHandover(() => {
        const {
          modelId: model,
          activeView: active,
          selection: selected,
          shownView: shown,
        } = latest.current;
        // The layout tells best what is in front, also a view that is still read; the active
        // view of the workbench, set once a view is drawn, is the last resort.
        const viewId = shown() ?? active?.id;
        return {
          modelId: model,
          ...(viewId === undefined ? {} : { viewId }),
          selection:
            viewId === undefined
              ? []
              : selected.flatMap((each) =>
                  each.component?.viewId === viewId ? [each.component.id] : [],
                ),
        };
      }),
    [],
  );
  return null;
}

/**
 * Follows an ID that this client changed (issue #459): the tab of a view, and the selection, which
 * Properties and Hints show, take the new ID.
 */
function IdChanges({
  replaceView,
}: {
  replaceView: (from: string, to: string, selected: readonly string[]) => void;
}) {
  const { modelId, selection, select, ofView } = useWorkbench();
  useIdChanges(modelId, (change) => {
    if (change.kind === 'view') {
      replaceView(
        change.from,
        change.to,
        selection.flatMap(({ component }) =>
          component?.viewId === change.from ? [component.id] : [],
        ),
      );
    }
    const renamed = selection.map((each) => withChangedId(each, change));
    if (renamed.some((each, index) => each !== selection[index])) {
      select(renamed, true, ofView());
    }
  });
  return null;
}

/**
 * The messages, with the way to a view that asks something behind another tab (#573): it comes to the
 * front, with the focus in it, so that the focus is there again once the question is answered.
 */
function WorkbenchNotices({ dock }: { dock: RefObject<DockviewApi | undefined> }) {
  return (
    <Notices
      onShowView={(viewId) => {
        const panel = dock.current?.getPanel(viewPanelId(viewId));
        panel?.api.setActive();
        panel?.view.content.element
          .querySelector<HTMLElement>('[data-view]')
          ?.focus({ preventScroll: true });
      }}
    />
  );
}

/** Ctrl+Z and Ctrl+Y (or Ctrl+Shift+Z) anywhere in the workbench, outside text fields. */
function UndoKeys() {
  useUndoKeys(useEditingActions());
  return null;
}

/** The Find/Replace dialog, which replaces only for a user who may edit the model. */
function WorkbenchFindReplace() {
  const { canEdit } = useWorkbench();
  return <FindReplaceDialog canEdit={canEdit} />;
}
