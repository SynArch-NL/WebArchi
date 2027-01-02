// An open model in the touch shell (touch-shell-plan §2.2): the bar with the way back to the
// models and the view picker under the names of the model and the view, the view on the rest of
// the screen, and the details sheet of what is selected. The view comes from the route, so that a
// link, a reload, and a switch of the shell show it; a switch from the classic shell hands over its
// active view and the components selected there, and a switch back hands over this view and its
// selection (`shell.ts`). Without a view, the picker opens. Beside it in the bar, `🔍` searches the
// model (#173), `+` creates an element without a view, and the folder button opens the folder view
// (#191), whose `New` creates in a folder: what they find or create shows its sheet over them; `⋯`
// shows the model's own sheet.

import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { TreeNode } from '@webarchi/app-api-client';
import { defaultFolderType, defaultName, isElementType } from '@webarchi/core';
import { nameText } from '@webarchi/editing';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';

import { folderQuery, modelQuery, readQuery, treeQuery, viewQuery } from '../api/queries.ts';
import { FindReplaceDialog } from '../dialog/FindReplaceDialog.tsx';
import { ManagerDialogs } from '../dialog/ManagerDialogs.tsx';
import { useEditingActions, useHistoryLabels, useUndoKeys } from '../editing/EditingContext.tsx';
import { Notices } from '../editing/EditingControls.tsx';
import { readExpected, type Expected } from '../editing/operations.ts';
import { AccessDialog } from '../access/AccessDialog.tsx';
import { ExchangeDialogs } from '../exchange/ExchangeDialogs.tsx';
import {
  closeExchangeDialog,
  openCsvExport,
  openCsvImport,
  openExchangeExport,
  openModelImport,
  openSaveAsTemplate,
} from '../exchange/exchangeDialogs.ts';
import { canEditWith, isOwnerWith } from '../model/access.ts';
import { closeFindReplace, openFindReplace } from '../model/findReplace.ts';
import { useUserSelection } from '../model/leaving.ts';
import { requestValidation } from '../model/validation.ts';
import {
  closeManager,
  openPropertiesManager,
  openSpecializationsManager,
} from '../model/managers.ts';
import { useModelFind, type FindMatch } from '../model/modelFind.ts';
import { forgetCreated, wasCreated } from '../model/newModel.ts';
import { menuProfiles } from '../model/profiles.ts';
import type { NewId } from '../model/treeActions.ts';
import { useCreate, type CreateIn } from '../model/treeCreate.ts';
import { addressable, useIdChanges } from '../model/idRepair.ts';
import type { WentOn } from '../model/wentOn.ts';
import { withChangedId } from '../model/selected.ts';
import { hrefOf, navigate } from '../routing.ts';
import { useBackLayer } from '../shells/backLayers.tsx';
import { useGenerateView } from '../views/generateView.tsx';
import { clearHandover, peekHandover, provideHandover } from '../shells/shell.ts';
import { AddPicker } from './AddPicker.tsx';
import { useCompact, useExpanded } from './compact.ts';
import { rememberView } from './recentViews.ts';
import { TouchBar } from './TouchBar.tsx';
import { HistoryButtons, UndoOffer } from './TouchHistory.tsx';
import type { OutsideDrop, Reveal } from './Browse.tsx';
import { FolderView } from './FolderView.tsx';
import { placesOf } from './foundPlaces.ts';
import { ModelSearch } from './ModelSearch.tsx';
import type { ModelObject } from './ObjectDetails.tsx';
import { NewView, type NewViewChoice } from './NewView.tsx';
import { ObjectSheet } from './ObjectSheet.tsx';
import { TouchView, viewFindOwner, type AddingObject } from './TouchView.tsx';
import { useValidationCount, ValidatorSheet, type Revealed } from './ValidatorSheet.tsx';
import { ViewPicker } from './ViewPicker.tsx';
import styles from './Touch.module.css';

/** The entries of `⋯` that open an exchange or template dialog of the model (#177). */
const EXCHANGE = new Map<string, (modelId: string, modelName: string) => void>([
  ['importModel', openModelImport],
  ['importCsv', openCsvImport],
  ['exportExchange', openExchangeExport],
  ['exportCsv', openCsvExport],
  ['saveAsTemplate', openSaveAsTemplate],
]);

/** The matches of Find All as the folder view shows them; the model itself has no row there. */
function revealAll(matches: readonly FindMatch[]): Reveal {
  const inFolders = matches.filter((match) => match.kind !== 'model');
  return {
    ids: inFolders.map(({ id }) => id),
    found: {
      count: matches.length,
      model: inFolders.length < matches.length,
      places: placesOf(inFolders),
    },
  };
}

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
  const {
    selection,
    made: selectionMade,
    fields: selectionFields,
    select: setSelection,
  } = useUserSelection(componentKey);
  const [picking, setPicking] = useState(false);
  /** The search over the model (`🔍`), the object it chose, and an element to add to the view. */
  const [searching, setSearching] = useState(false);
  /** The folder view (#191). */
  const [browsing, setBrowsing] = useState(false);
  /** The Validator's sheet (#176). */
  const [validating, setValidating] = useState(false);
  /** What Show in Model (#200), or Find All (#307), shows in the folder view, at its folder. */
  const [revealing, setRevealing] = useState<Reveal | undefined>(undefined);
  /** Closes the folder view, which forgets what it showed for Show in Model. */
  const closeFolders = () => {
    setBrowsing(false);
    setRevealing(undefined);
  };
  /** A selection that a view opened for it takes, such as a Validator issue's component. */
  const selectInView = useRef<
    { readonly viewId: string; readonly ids: readonly string[] } | undefined
  >(undefined);
  const {
    selection: [object],
    made: objectMade,
    select: selectObject,
  } = useUserSelection(objectKey, true);
  /** Shows the sheet of an object, or none; `kept` when the user did not ask for it. */
  const setObject = useCallback(
    (next: ModelObject | undefined, kept?: boolean) => {
      selectObject(next === undefined ? [] : [next], kept);
    },
    [selectObject],
  );
  /** The model whose Access… dialog is open (T10). */
  const [access, setAccess] = useState<{ readonly id: string; readonly name: string }>();
  /** An object to add to a view, with the view it was asked for, which alone adds it. */
  const [adding, setAdding] = useState<
    { readonly object: AddingObject; readonly viewId: string } | undefined
  >(undefined);
  /** The picker of `New Element`, which creates without a view. */
  const [creating, setCreating] = useState(false);
  /**
   * Whether the view's details sheet is expanded, kept here with the one message after an edit,
   * which outlives a change of the view within its time and gives way to the sheet that covers the
   * bottom below 1024 pixels, or keeps beside its panel from them (#186).
   */
  const [detailsOpen, setDetailsOpen] = useState(false);
  // Another view starts with the sheet folded, as it did when the view kept it. A request to add an
  // element ends with its view, which alone takes it. The overview of the views is the screen of
  // the model without a view (#220): a view that opens, as by forward or a link, closes it.
  useEffect(() => {
    setDetailsOpen(false);
    setAdding(undefined);
    if (viewId !== undefined) {
      setPicking(false);
    }
  }, [viewId]);
  const expanded = useExpanded();
  const sheetShown = detailsOpen && viewId !== undefined && content.data !== undefined;
  // The sheet that covers the bottom is a layer that back folds (#220); the panel beside the view
  // on a wide screen is not.
  useBackLayer(sheetShown && !expanded, () => {
    setDetailsOpen(false);
  });
  /** The stage beside the folder view, where its rows' handles drop what they drag (#194). */
  const stage = useRef<HTMLElement>(null);
  /** Generate View For… of an element dropped on the stage without a view; the new view opens. */
  const generate = useGenerateView({
    openView: (view) => {
      if (view.inactive !== true) {
        navigate({ screen: 'workbench', modelId, viewId: view.id }, true);
      }
    },
  });
  const editing = useEditingActions();
  const history = useHistoryLabels();
  const client = useQueryClient();
  // Ctrl+Z and Ctrl+Y (Cmd on a Mac), as in the classic shell.
  useUndoKeys(editing);
  const compact = useCompact();
  const canEdit = canEditWith(model.data?.access);
  const isOwner = isOwnerWith(model.data?.access);
  const tree = useQuery(treeQuery(modelId));
  const profiles = useMemo(
    () => menuProfiles(modelId, model.data?.profiles),
    [modelId, model.data?.profiles],
  );

  // A model just created in the library opens at its first view, with its sheet over it to name
  // it, as the classic shell's tree renames it (NewArchimateModelAction); the sheet's name field
  // takes the mark (`ModelDetails`). The view picker waits until the first view is known, and opens
  // only for a model without one.
  const opening = useRef(wasCreated(modelId));
  useEffect(() => {
    if (!opening.current) {
      return;
    }
    const run = { live: true };
    let opened = false;
    void (async () => {
      let found = viewId !== undefined;
      if (!found) {
        const folders = await readQuery(client, treeQuery(modelId));
        const views = folders.items.find((item) => item.folderType === 'diagrams');
        const contents =
          views === undefined ? undefined : await readQuery(client, folderQuery(modelId, views.id));
        const first = contents?.items.find((item) => item.kind === 'view');
        if (first !== undefined && run.live) {
          found = true;
          navigate({ screen: 'workbench', modelId, viewId: first.id });
        }
      }
      const read = await readQuery(client, modelQuery(modelId));
      if (run.live) {
        // The sheet's name field takes the mark.
        opened = true;
        setObject({ id: modelId, kind: 'model', type: 'ArchimateModel', label: read.name }, true);
      }
      return found;
    })()
      .catch(() => false)
      .then((found) => {
        opening.current = false;
        // A model whose sheet did not open forgets the mark, which holds once.
        if (!opened) {
          forgetCreated(modelId);
        }
        if (run.live && !found) {
          setPicking(true);
        }
      });
    return () => {
      run.live = false;
    };
    // Once, when the new model opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The views that a delete took along or an undo removed: the open one among them is left.
  const viewsGone = useCallback(
    (viewIds: readonly string[]) => {
      if (viewId !== undefined && viewIds.includes(viewId)) {
        navigate({ screen: 'workbench', modelId }, true);
      }
    },
    [modelId, viewId],
  );
  const [newViewOpen, setNewViewOpen] = useState(false);
  /** What is being created, by the ID of the new object, for its sheet once it is stored. */
  const created = useRef(new Map<string, Omit<ModelObject, 'id'>>());
  const create = useCreate({
    profiles,
    onCreated: useCallback(
      (stored: Expected, wentOn: WentOn) => {
        if (stored.target.kind === 'model') {
          return;
        }
        const { id } = stored.target;
        const shown = created.current.get(id);
        created.current.delete(id);
        if (shown !== undefined && !wentOn()) {
          setObject({ ...shown, id }, true);
        }
      },
      [setObject],
    ),
    // Browse shows the new object in its folder, and its sheet opens.
    reveal: useCallback(() => undefined, []),
    // A new view opens, also when its creation is redone (#174). It takes the screen, so not once the user
    // went on: it is in the picker then (#602). Nor does the user go there, so that of two new views the
    // last one asked for shows.
    openView: useCallback(
      (view: { readonly id: string }, wentOn: WentOn) => {
        if (wentOn()) {
          return;
        }
        setPicking(false);
        navigate({ screen: 'workbench', modelId, viewId: view.id }, true);
      },
      [modelId],
    ),
    closeViews: viewsGone,
  });
  const createView = (choice: NewViewChoice): string | undefined => {
    // In the model's folder of views, as the classic shell's New ▸ there creates.
    const folder = tree.data?.items.find(
      (item) => item.kind === 'folder' && item.folderType === 'diagrams',
    );
    if (folder === undefined) {
      return t('touch.views.noFolder');
    }
    const id = create(
      choice.viewType === 'SketchModel' ? 'new:view:SketchModel' : 'new:view:ArchimateDiagramModel',
      { id: folder.id, path: [] },
      choice.name,
    );
    const { viewpoint } = choice;
    // Whoever may not edit any more is told so by the create.
    if (id !== undefined && viewpoint !== '' && canEdit) {
      // It has its place right behind the create (#567), so an Undo meanwhile is of it, and it does nothing
      // when there is no view, as the create was refused.
      void editing.run(t('editing.labels.setViewpoint'), async (_left, movedOn) => {
        const [view] = await readExpected(modelId, client, [{ id, kind: 'view' }], {
          leaveOutGone: true,
        });
        const target = { kind: 'view', id } as const;
        return (
          view && movedOn({ type: 'setViewpoint', target, viewpoint, expected: view.expected })
        );
      });
    }
    setNewViewOpen(false);
    return undefined;
  };
  const createIn = (what: NewId, folder: CreateIn, shown: Omit<ModelObject, 'id'>, name = '') => {
    const id = create(what, folder, name);
    if (id !== undefined) {
      created.current.set(id, shown);
    }
  };
  // The object whose sheet shows, for a copy that takes its place.
  const shownObject = useRef(object);
  shownObject.current = object;

  // An ID that this client changed, by a repair in the Validator or its Undo or Redo (issue #459):
  // the open view follows it in the route, or is left when no address names its ID; the sheet of
  // an object, and the components selected in the view, take the new ID; those of a view that
  // follows its new ID stay selected in it (ADR-0007, choice 10).
  useIdChanges(modelId, (change) => {
    const { kind, from, to } = change;
    if (kind === 'view' && viewId === from) {
      if (addressable(to) && selection.length > 0) {
        selectInView.current = { viewId: to, ids: selection };
      }
      navigate(
        addressable(to)
          ? { screen: 'workbench', modelId, viewId: to }
          : { screen: 'workbench', modelId },
        true,
      );
    }
    const shown = shownObject.current;
    if (shown !== undefined) {
      const renamed = withChangedId(shown, change);
      if (renamed !== shown) {
        setObject(renamed, true);
      }
    }
    if (kind === 'component' && selection.includes(from)) {
      setSelection(
        selection.map((each) => (each === from ? to : each)),
        true,
      );
    }
  });

  // The selection belongs to the view: another view starts without one, which is no choice of its own
  // (`model/wentOn.ts`), and the view that a switch handed over starts with what was selected in it.
  useEffect(() => {
    if (handover !== undefined && !applied.current && handover.viewId === viewId) {
      applied.current = true;
      clearHandover(handover);
      setSelection(handover.selection);
    } else if (selectInView.current !== undefined && selectInView.current.viewId === viewId) {
      setSelection(selectInView.current.ids);
      selectInView.current = undefined;
    } else {
      if (handover !== undefined && !applied.current && viewId !== undefined) {
        // Another view came first: what was handed over is no longer asked for.
        applied.current = true;
        clearHandover(handover);
      }
      setSelection([], true);
    }
    if (viewId !== undefined) {
      rememberView(modelId, viewId);
    }
  }, [modelId, viewId, handover, setSelection]);
  // Without a view, and without one still coming from a switch, the picker opens: at the start,
  // and when the view left the model, but then only once the sheet of an object that lies over it has
  // closed: it would take the focus from what is typed there (#571).
  const [pickNext, setPickNext] = useState(false);
  useEffect(() => {
    if (
      viewId === undefined &&
      !opening.current &&
      (handover?.viewId === undefined || applied.current)
    ) {
      setPickNext(true);
    }
  }, [viewId, handover]);
  if (pickNext && object === undefined) {
    setPickNext(false);
    setPicking(picking || viewId === undefined);
  }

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
  /**
   * A drop beside the folder view, on the stage (#194): an element, a relationship, or a view goes
   * into the open view at the point of its release, as a drop from the classic model tree; without
   * a view, an element asks for a view generated for it (Generate View For…, whose dialog is the
   * question). A reader drags nothing; the folder view gives way to what the drop does.
   */
  const outside: OutsideDrop = {
    // By the point's place: the folder view's sheet leaves the rest of the page inert, which takes
    // it out of the browser's hit testing.
    at: (item, x, y) => {
      if (!canEdit || item.kind === 'folder') {
        return undefined;
      }
      const within = (element: Element | null | undefined) => {
        const box = element?.getBoundingClientRect();
        return (
          box !== undefined &&
          box.width > 0 &&
          box.height > 0 &&
          x >= box.left &&
          x <= box.right &&
          y >= box.top &&
          y <= box.bottom
        );
      };
      if (viewId !== undefined) {
        // On the view's canvas, not on what lies over it (the details sheet or its panel, `⤢`,
        // the action bar, the message after an edit), where the object would hide, and not the open
        // view itself, which a view does not refer to. The view's ID may hold any character, so it
        // is compared, not put into a selector.
        const canvas = [
          ...(stage.current?.querySelectorAll<HTMLElement>('[data-view]') ?? []),
        ].find((each) => each.dataset.view === viewId);
        // What lies over it is found in the whole shell: the message after an edit, which offers
        // its Undo, stands outside the stage.
        const covering = [
          ...(stage.current?.parentElement?.querySelectorAll(
            'aside, button, [role="toolbar"], [role="status"]',
          ) ?? []),
        ].filter((each) => canvas?.contains(each) !== true);
        const onCanvas = within(canvas) && !covering.some(within);
        return onCanvas &&
          content.data !== undefined &&
          !(item.kind === 'view' && item.id === viewId)
          ? 'view'
          : undefined;
      }
      return within(stage.current) && item.kind === 'element' && isElementType(item.type)
        ? 'generate'
        : undefined;
    },
    drop: (item, action, x, y) => {
      if (item.kind === 'folder') {
        return;
      }
      closeFolders();
      if (action === 'view' && viewId !== undefined) {
        setAdding({
          object: { id: item.id, kind: item.kind, type: item.type, client: { x, y } },
          viewId,
        });
      } else if (action === 'generate') {
        generate.start([{ id: item.id, type: item.type, label: item.text }]);
      }
    },
  };
  // Find/Replace in the model (#176): from the object whose sheet shows, or else the match shown
  // last, and a match shows its sheet, over which the dialog stays; several, of Find All or Replace
  // All, show marked in the folder view, as the classic tree selects them all (#307). Replace needs the
  // stored name, which the find searches: a match that the find showed brings it; another object's sheet
  // shows a label that may differ (a default name), so Replace finds on from it rather than renaming.
  const modelFindOwner = `touch-model:${modelId}`;
  const lastFound = useRef<{ readonly object: ModelObject; readonly name: string } | undefined>(
    undefined,
  );
  useModelFind(modelFindOwner, {
    modelId,
    first: () => {
      const from = object ?? lastFound.current?.object;
      if (from === undefined) {
        return undefined;
      }
      const found = lastFound.current;
      return {
        id: from.id,
        kind: from.kind,
        name: found?.object.id === from.id ? found.name : '',
        ...(from.folderType === undefined ? {} : { folderType: from.folderType }),
      };
    },
    show: (matches) => {
      const [first] = matches;
      // What an earlier search marks in the folder view is not of this one.
      setRevealing(matches.length > 1 ? revealAll(matches) : undefined);
      if (first !== undefined) {
        const found: ModelObject = {
          id: first.kind === 'model' ? modelId : first.id,
          kind: first.kind,
          type: first.kind === 'model' ? 'ArchimateModel' : first.type,
          label: first.text,
          ...(first.folderType === undefined ? {} : { folderType: first.folderType }),
        };
        lastFound.current = { object: found, name: first.name };
        if (matches.length === 1) {
          setObject(found);
          return;
        }
        setObject(undefined);
        setBrowsing(true);
      }
    },
  });
  /** The count of the last validation's issues, beside the view's `⤢` once it validated (#176). */
  const validatorCount = useValidationCount(modelId);
  // Find/Replace, a manager, and an exchange or template dialog belong to the model: they close
  // with it, as the workbench's Find/Replace and managers do.
  useEffect(
    () => () => {
      closeFindReplace();
      closeManager();
      closeExchangeDialog();
    },
    [modelId],
  );
  /**
   * Shows the object of a Validator issue: a concept's sheet, or a view opened with the component
   * selected, which the open view selects at once.
   */
  const reveal = (revealed: Revealed) => {
    setValidating(false);
    if (revealed.kind === 'object') {
      setObject(revealed.object);
      return;
    }
    const ids = revealed.componentId === undefined ? [] : [revealed.componentId];
    if (revealed.viewId === viewId) {
      setSelection(ids);
      return;
    }
    selectInView.current = { viewId: revealed.viewId, ids };
    setObject(undefined);
    navigate({ screen: 'workbench', modelId, viewId: revealed.viewId });
  };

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
        end={
          <>
            <button
              type="button"
              className={styles.barButton}
              aria-label={t('touch.search.open')}
              onClick={() => {
                setSearching(true);
              }}
            >
              <span aria-hidden="true">🔍</span>
            </button>
            {/* New Element and the folder view beside the search (#191). */}
            {canEdit ? (
              <button
                type="button"
                className={styles.barButton}
                aria-label={t('touch.search.newElement')}
                onClick={() => {
                  setCreating(true);
                }}
              >
                <span aria-hidden="true">+</span>
              </button>
            ) : null}
            <button
              type="button"
              className={styles.barButton}
              aria-label={t('touch.browse.open')}
              onClick={() => {
                setBrowsing(true);
              }}
            >
              <span aria-hidden="true">📁</span>
            </button>
            <HistoryButtons redo={!compact} />
          </>
        }
        // On a phone, redo is in `⋯` (§2.2).
        more={[
          ...(compact
            ? [
                {
                  id: 'redo',
                  label:
                    history.redo === undefined
                      ? t('editing.redo')
                      : t('editing.redoLabel', { label: history.redo }),
                  disabled: history.redo === undefined,
                },
              ]
            : []),
          { id: 'model', label: t('touch.object.model'), disabled: model.data === undefined },
          // The model's tools (#176).
          ...(viewId === undefined
            ? []
            : [{ id: 'findInView', label: t('touch.tools.findInView'), separated: true }]),
          {
            id: 'findInModel',
            label: t('touch.tools.findInModel'),
            separated: viewId === undefined,
          },
          { id: 'validate', label: t('touch.tools.validate') },
          ...(canEdit
            ? [
                { id: 'propertiesManager', label: t('touch.tools.propertiesManager') },
                { id: 'specializationsManager', label: t('touch.tools.specializationsManager') },
              ]
            : []),
          // The model's exchange and templates (#177), as the classic model tree's Import ▸,
          // Export ▸, and Save As Template…, once the model's name is read for their dialogs.
          ...(canEdit
            ? [
                {
                  id: 'importModel',
                  label: t('touch.tools.importModel'),
                  separated: true,
                  disabled: model.data === undefined,
                },
                {
                  id: 'importCsv',
                  label: t('touch.tools.importCsv'),
                  disabled: model.data === undefined,
                },
              ]
            : []),
          {
            id: 'exportExchange',
            label: t('touch.tools.exportExchange'),
            separated: !canEdit,
            disabled: model.data === undefined,
          },
          {
            id: 'exportCsv',
            label: t('touch.tools.exportCsv'),
            disabled: model.data === undefined,
          },
          ...(isOwner
            ? [
                {
                  id: 'saveAsTemplate',
                  label: t('touch.tools.saveAsTemplate'),
                  disabled: model.data === undefined,
                },
              ]
            : []),
          // The model's grants, for whoever manages its access (ADR-0016, T10).
          ...(model.data?.access.manage === true
            ? [{ id: 'access', label: t('touch.tools.access'), separated: true }]
            : []),
        ]}
        onMore={(id) => {
          if (id === 'redo') {
            void editing.redo();
          } else if (id === 'findInView' && viewId !== undefined) {
            openFindReplace(viewFindOwner(viewId));
          } else if (id === 'findInModel') {
            openFindReplace(modelFindOwner);
          } else if (id === 'validate') {
            // Validate Model validates again, as the classic shell's does, and shows the issues.
            void requestValidation(client, modelId);
            setValidating(true);
          } else if (id === 'propertiesManager') {
            openPropertiesManager();
          } else if (id === 'specializationsManager') {
            openSpecializationsManager();
          } else if (id === 'access' && model.data !== undefined) {
            setAccess({ id: modelId, name: model.data.name });
          } else if (EXCHANGE.has(id) && model.data !== undefined) {
            EXCHANGE.get(id)?.(modelId, model.data.name);
          } else if (id === 'model' && model.data !== undefined) {
            setObject({
              id: modelId,
              kind: 'model',
              type: 'ArchimateModel',
              label: model.data.name,
            });
          }
        }}
      />
      <Notices />
      {/* A later read that fails, as when the app-api does not answer for a moment, leaves the view
          with what was typed in it, as the workbench its panels (#580). */}
      {model.isRefetchError ? (
        <p role="alert" className={styles.notReadAgain}>
          {t('workbench.notReadAgain', { message: model.error.message })}
        </p>
      ) : null}
      <main ref={stage} className={styles.stage}>
        {model.isLoadingError ? (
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
            adding={adding?.viewId === viewId ? adding.object : undefined}
            onAdded={() => {
              setAdding(undefined);
            }}
            onDetailsOpenChange={setDetailsOpen}
            onChoose={setObject}
            selection={selection}
            selectionMade={selectionMade}
            selectionFields={selectionFields}
            onSelect={setSelection}
            validatorCount={validatorCount}
            onValidator={() => {
              setValidating(true);
            }}
            onShowInModel={(ids) => {
              if (ids.length > 0) {
                setRevealing({ ids });
                setBrowsing(true);
              }
            }}
            onGenerateView={(elements) => {
              generate.start(elements);
            }}
          />
        )}
      </main>
      <UndoOffer hidden={sheetShown && !expanded} beside={sheetShown && expanded} />
      <ModelSearch
        modelId={modelId}
        open={searching}
        onClose={() => {
          setSearching(false);
        }}
        onChoose={(match) => {
          if (match.kind === 'view') {
            setSearching(false);
            navigate({ screen: 'workbench', modelId, viewId: match.id });
          } else {
            setObject(objectOf(match));
          }
        }}
      />
      <FolderView
        modelId={modelId}
        open={browsing}
        canEdit={canEdit}
        reveal={revealing}
        viewpoint={
          typeof content.data?.view.viewpoint === 'string' ? content.data.view.viewpoint : undefined
        }
        onClose={closeFolders}
        onChoose={(node, details) => {
          if (node.kind === 'view' && !details) {
            closeFolders();
            navigate({ screen: 'workbench', modelId, viewId: node.id });
          } else {
            setObject(objectOf(node));
          }
        }}
        outside={outside}
        onNew={(what, folder, label) => {
          createIn(what, folder, {
            kind: what === 'new:folder' ? 'folder' : 'element',
            type: what === 'new:folder' ? 'Folder' : typeOfNew(what, profiles),
            label,
            ...(what === 'new:folder' ? { folderType: 'user' } : {}),
          });
        }}
      />
      <AddPicker
        modelId={modelId}
        open={creating}
        client={undefined}
        viewpoint={undefined}
        profiles={profiles}
        foldersRead={tree.data !== undefined}
        inView={NOTHING}
        withoutView={{ title: t('touch.search.newElement') }}
        onClose={() => {
          setCreating(false);
        }}
        onAdd={(found) => {
          setObject({ id: found.id, kind: found.kind, type: found.type, label: found.name });
        }}
        onCreate={(entry, typedName) => {
          // A view's own object needs a view; the picker without one offers none.
          if (entry.object !== undefined) {
            return false;
          }
          // One line, without what XML cannot hold, as a rename in place keeps a name.
          const name = nameText(typedName).trim();
          // A new element goes into the top-level folder of its layer, as in a view.
          const folderType = defaultFolderType(entry.elementType);
          const folder = tree.data?.items.find(
            (item) => item.kind === 'folder' && item.folderType === folderType,
          );
          if (folder === undefined) {
            editing.notice(t('touch.add.noFolder'));
            return false;
          }
          createIn(
            entry.profile === undefined
              ? `new:element:${entry.elementType}`
              : `new:profile:${entry.profile.id}`,
            { id: folder.id, path: [] },
            { kind: 'element', type: entry.elementType, label: name === '' ? entry.label : name },
            name,
          );
          return true;
        }}
      />
      <ObjectSheet
        modelId={modelId}
        object={object}
        made={objectMade}
        canEdit={canEdit}
        viewOpen={viewId !== undefined}
        onClose={() => {
          setObject(undefined);
        }}
        onGone={(gone) => {
          if (shownObject.current?.id === gone.id) {
            setObject(undefined, true);
          }
        }}
        onChoose={setObject}
        onCopied={(original, copy) => {
          // A redo makes the copy again too; it shows only in place of its original's sheet.
          if (shownObject.current?.id === original.id) {
            setObject(copy, true);
          }
        }}
        onAddToView={(chosen) => {
          setObject(undefined);
          setSearching(false);
          closeFolders();
          if (viewId !== undefined && chosen.kind !== 'model' && chosen.kind !== 'folder') {
            setAdding({ object: { id: chosen.id, kind: chosen.kind, type: chosen.type }, viewId });
          }
        }}
        onOpenView={(chosen, byItself) => {
          // The sheet, and the search or the view picker under it, give way to the view.
          setObject(undefined, byItself);
          setSearching(false);
          closeFolders();
          setPicking(false);
          navigate({ screen: 'workbench', modelId, viewId: chosen }, byItself);
        }}
        onViewsGone={viewsGone}
      />
      <ViewPicker
        modelId={modelId}
        open={picking}
        overView={viewId !== undefined}
        canEdit={canEdit}
        onClose={() => {
          setPicking(false);
        }}
        onChoose={(chosen) => {
          setPicking(false);
          navigate({ screen: 'workbench', modelId, viewId: chosen });
        }}
        onDetails={(view) => {
          setObject({ id: view.id, kind: 'view', type: view.type, label: view.label });
        }}
        onNew={() => {
          setNewViewOpen(true);
        }}
      >
        <NewView
          modelId={modelId}
          foldersRead={tree.data !== undefined}
          open={newViewOpen}
          onCreate={createView}
          onClose={() => {
            setNewViewOpen(false);
          }}
        />
      </ViewPicker>
      {generate.dialog}
      <ValidatorSheet
        modelId={modelId}
        open={validating}
        onClose={() => {
          setValidating(false);
        }}
        onReveal={reveal}
      />
      {/* Find/Replace and the managers stay usable over a sheet, which leaves the rest of the page
          inert: React Aria keeps its top layer out of that, and the layer lies over the sheets. */}
      {createPortal(
        <div data-react-aria-top-layer="true" className={styles.topLayer}>
          <FindReplaceDialog canEdit={canEdit} />
          <ManagerDialogs modelId={modelId} />
        </div>,
        document.body,
      )}
      <ExchangeDialogs modelId={modelId} />
      {access === undefined ? null : (
        <AccessDialog
          modelId={access.id}
          name={access.name}
          onClose={() => {
            setAccess(undefined);
          }}
        />
      )}
    </div>
  );
}

/** The key of a selected component: its ID. */
const componentKey = (id: string) => id;
/** The key of an object whose sheet shows. */
const objectKey = ({ kind, id }: ModelObject) => `${kind}:${id}`;

/** No elements: the picker without a view marks none as shown. */
const NOTHING: ReadonlySet<string> = new Set();

/** The object of a match of the search or of Browse, for its sheet. */
function objectOf(match: TreeNode): ModelObject {
  return {
    id: match.id,
    kind: match.kind,
    type: match.type,
    label: match.text,
    ...(match.folderType === undefined ? {} : { folderType: match.folderType }),
  };
}

/** The class of a new element of New ▸: its own, or that of its specialization. */
function typeOfNew(what: NewId, profiles: readonly { id: string; conceptType: string }[]): string {
  if (what.startsWith('new:profile:')) {
    const id = what.slice('new:profile:'.length);
    return profiles.find((profile) => profile.id === id)?.conceptType ?? '';
  }
  return what.slice('new:element:'.length);
}
