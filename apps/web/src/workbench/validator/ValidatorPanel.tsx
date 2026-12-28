// The Validator panel, rebuilt after Archi's Validator view (com.archimatetool.hammer/src/com/
// archimatetool/hammer/view/ValidatorView.java and ValidatorViewer.java; Archi's own code, MIT):
// a tree of the categories Errors, Warnings, and Advice, with their counts, and their issues in the
// columns Type, Description, and Object, sortable by a column's text and expanded after every
// validation; "OK" when nothing is found. It validates when it opens and on Validate, with the
// rules to check of Preferences... (rules.ts, kept per browser). The selected
// issue's object is the workbench's selection, so the Properties panel shows it, with the issue's
// explanation as its hint (Show Explanation Hint); a double click, Enter, or Reveal Object shows the
// object: a concept in the model tree, a view opened, a component selected in its opened view.
//
// Deviations from Archi: the panel validates the open model, which the workbench has one of; it
// shows when it validated and whether the model changed since; an issue whose object was deleted
// meanwhile says so instead of revealing it; one issue is selected at a time. SWT's tree viewer is
// rebuilt as a tree grid. The objects whose stored ID no new object may have show above the tree,
// each with its repair (`InvalidIds.tsx`, issue #459), which Archi does not have.

import type { ValidationIssue } from '@webarchi/app-api-client';
import {
  categoryRows,
  placeOf,
  selectedKind,
  type CategoryRows,
  type IssueColumn,
  type IssueRow,
  type IssueSort,
} from '@webarchi/editing';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';
import { useTranslation } from 'react-i18next';

import { panelReads } from '../../api/panelReads.ts';
import { readQuery, useModel, viewQuery } from '../../api/queries.ts';
import { ClassIcon } from '../../icons.tsx';
import { NotReadAgain } from '../../KeptContent.tsx';
import { ContextMenu, type MenuEntry } from '../../menu/ContextMenu.tsx';
import { useRevealInTree } from '../properties/sections.tsx';
import { useWorkbench, type Selected } from '../WorkbenchContext.tsx';
import { enabledRules, subscribeRules } from '../../model/validatorRules.ts';
import {
  LEVEL_ICONS,
  requestValidation,
  translateWith,
  validationQuery,
  type IssueLevel,
} from '../../model/validation.ts';
import styles from './ValidatorPanel.module.css';
import { ValidatorPreferences } from '../../dialog/ValidatorPreferences.tsx';
import { InvalidIds } from './InvalidIds.tsx';

const COLUMNS: readonly IssueColumn[] = ['type', 'description', 'object'];
const OK_KEY = 'ok';

/** A row of the tree as the keys move through it: a category, an issue, or OK. */
type VisibleRow =
  | { readonly kind: 'category'; readonly key: string; readonly category: CategoryRows }
  | { readonly kind: 'issue'; readonly key: string; readonly row: IssueRow }
  | { readonly kind: 'ok'; readonly key: string };

/** The workbench's selection for an issue: its object, with the issue's explanation as hint. */
function selectionOf(row: IssueRow): Selected {
  const { issue, texts } = row;
  const { object } = issue;
  const place = placeOf(issue);
  return {
    id: object.kind === 'component' ? (object.conceptId ?? object.id) : object.id,
    kind: selectedKind(object),
    type: object.type,
    label: object.label,
    ...(place.kind === 'component'
      ? { component: { viewId: place.viewId, id: place.componentId } }
      : {}),
    hint: { title: texts.name, html: texts.explanation, icon: LEVEL_ICONS[issue.level] },
  };
}

export function ValidatorPanel() {
  const { t, i18n } = useTranslation();
  const workbench = useWorkbench();
  const { modelId, select, showPanel, openView } = workbench;
  const client = useQueryClient();
  const model = useModel(modelId);
  // The rules that are on when a validation runs; a change applies to the next one, as in Archi.
  const rules = useSyncExternalStore(subscribeRules, enabledRules);
  const validation = useQuery({
    ...validationQuery(modelId, enabledRules),
    enabled: rules.length > 0,
  });
  const { failed, unanswered } = panelReads(validation);
  const [preferences, setPreferences] = useState(false);
  const revealInTree = useRevealInTree();
  const [sort, setSort] = useState<IssueSort | undefined>(undefined);
  const [collapsed, setCollapsed] = useState<ReadonlySet<IssueLevel>>(new Set());
  const [selectedKey, setSelectedKey] = useState<string | undefined>(undefined);
  const [missing, setMissing] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number } | undefined>(undefined);
  const grid = useRef<HTMLTableElement>(null);

  // Every validation expands the tree again and forgets the selected issue (ValidatorViewer).
  const validatedAt = validation.data?.validatedAt;
  useEffect(() => {
    setCollapsed(new Set());
    setSelectedKey(undefined);
    setMissing(false);
  }, [validatedAt]);

  const categories = useMemo(
    () =>
      validation.data === undefined ? [] : categoryRows(validation.data, sort, translateWith(t)),
    // The texts follow the language.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [validation.data, sort, t, i18n.language],
  );
  const visible: VisibleRow[] = useMemo(() => {
    if (validation.data === undefined) {
      return [];
    }
    if (categories.length === 0) {
      return [{ kind: 'ok', key: OK_KEY }];
    }
    return categories.flatMap((category): VisibleRow[] => [
      { kind: 'category', key: category.level, category },
      ...(collapsed.has(category.level)
        ? []
        : category.issues.map((row): VisibleRow => ({ kind: 'issue', key: row.key, row }))),
    ]);
  }, [categories, collapsed, validation.data]);
  const selectedRow = visible.find((row) => row.key === selectedKey);
  const selectedIssue = selectedRow?.kind === 'issue' ? selectedRow.row : undefined;

  /**
   * Shows the selected issue's explanation (ShowExplanationHint): the issue is selected in the
   * workbench again, as something else may have been selected since, and the hint follows it.
   */
  const showHint = () => {
    if (selectedIssue !== undefined) {
      select(selectionOf(selectedIssue));
    }
    showPanel('hints');
  };

  const validate = () => {
    void requestValidation(client, modelId);
  };

  const choose = (row: VisibleRow) => {
    setSelectedKey(row.key);
    setMissing(false);
    if (row.kind === 'issue') {
      select(selectionOf(row.row));
    }
    // The key holds the object's ID, which may have any character: compare it, not as a selector.
    for (const element of grid.current?.querySelectorAll<HTMLElement>('[data-key]') ?? []) {
      if (element.dataset.key === row.key) {
        element.focus();
      }
    }
  };

  /** Shows an issue's object where it is (ValidatorView.selectObjects). */
  const reveal = async (issue: ValidationIssue) => {
    setMissing(false);
    const place = placeOf(issue);
    try {
      if (place.kind === 'tree') {
        showPanel('tree');
        await revealInTree(place.id);
        return;
      }
      const content = await readQuery(client, viewQuery(modelId, place.viewId));
      if (place.kind === 'component' && content.versions[place.componentId] === undefined) {
        setMissing(true);
        return;
      }
      openView({
        id: place.viewId,
        label: place.label,
        ...(place.kind === 'component' ? { select: place.componentId } : {}),
      });
    } catch {
      setMissing(true);
    }
  };

  const toggle = (level: IssueLevel, open?: boolean) => {
    setCollapsed((current) => {
      const next = new Set(current);
      if (open ?? next.has(level)) {
        next.delete(level);
      } else {
        next.add(level);
      }
      return next;
    });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTableSectionElement>) => {
    const index = visible.findIndex((row) => row.key === selectedKey);
    const current = visible[index];
    const move = (to: number) => {
      const row = visible[Math.max(0, Math.min(visible.length - 1, to))];
      if (row !== undefined) {
        choose(row);
      }
    };
    switch (event.key) {
      case 'ArrowDown':
        move(index + 1);
        break;
      case 'ArrowUp':
        move(index < 0 ? 0 : index - 1);
        break;
      case 'Home':
        move(0);
        break;
      case 'End':
        move(visible.length - 1);
        break;
      case 'ArrowRight':
        if (current?.kind === 'category') {
          toggle(current.category.level, true);
        }
        break;
      case 'ArrowLeft':
        if (current?.kind === 'category') {
          toggle(current.category.level, false);
        } else if (current?.kind === 'issue') {
          const category = visible.find(
            (row) => row.kind === 'category' && row.category.level === current.row.issue.level,
          );
          if (category !== undefined) {
            choose(category);
          }
        }
        break;
      case 'Enter':
        if (current?.kind === 'issue') {
          void reveal(current.row.issue);
        } else if (current?.kind === 'category') {
          toggle(current.category.level);
        }
        break;
      default:
        return;
    }
    event.preventDefault();
  };

  const sortBy = (column: IssueColumn) => {
    setSort((current) =>
      current?.column === column
        ? { column, descending: !current.descending }
        : { column, descending: false },
    );
  };

  const menuEntries: MenuEntry[] = [
    {
      kind: 'action',
      id: 'validate',
      label: t('validator.validateTitle'),
      icon: 'Validator',
    },
    { kind: 'separator' },
    {
      kind: 'action',
      id: 'showHint',
      label: t('validator.showHint'),
      disabled: selectedIssue === undefined,
    },
    {
      kind: 'action',
      id: 'reveal',
      label: t('validator.reveal'),
      disabled: selectedIssue === undefined,
    },
    { kind: 'separator' },
    { kind: 'action', id: 'preferences', label: t('validator.preferences') },
  ];
  const onChoose = (id: string) => {
    if (id === 'validate') {
      validate();
    } else if (id === 'showHint') {
      showHint();
    } else if (id === 'reveal' && selectedIssue !== undefined) {
      void reveal(selectedIssue.issue);
    } else if (id === 'preferences') {
      setPreferences(true);
    }
  };

  const openMenu = (event: MouseEvent, row: VisibleRow) => {
    event.preventDefault();
    choose(row);
    setMenu({ x: event.clientX, y: event.clientY });
  };

  const lastChange = model.data?.lastChange;
  const changed =
    validation.data !== undefined &&
    model.data !== undefined &&
    (validation.data.lastChange?.at !== lastChange?.at ||
      validation.data.lastChange?.operation !== lastChange?.operation);
  const time =
    validatedAt === undefined
      ? ''
      : new Intl.DateTimeFormat(i18n.language, { timeStyle: 'medium' }).format(
          new Date(validatedAt),
        );

  return (
    <div className={styles.panel}>
      <div className={styles.toolbar} role="toolbar" aria-label={t('workbench.panels.validator')}>
        <button
          type="button"
          className={styles.button}
          title={t('validator.validateTitle')}
          onClick={validate}
          disabled={validation.isFetching || rules.length === 0}
        >
          <ClassIcon type="Validator" />
          {t('validator.validate')}
        </button>
        <button
          type="button"
          className={styles.button}
          onClick={showHint}
          disabled={selectedIssue === undefined}
        >
          {t('validator.showHint')}
        </button>
        <button
          type="button"
          className={styles.button}
          onClick={() => {
            if (selectedIssue !== undefined) {
              void reveal(selectedIssue.issue);
            }
          }}
          disabled={selectedIssue === undefined}
        >
          {t('validator.reveal')}
        </button>
        <button
          type="button"
          className={styles.button}
          onClick={() => {
            setPreferences(true);
          }}
        >
          {t('validator.preferences')}
        </button>
      </div>
      {rules.length === 0 ? (
        <p role="status" className={styles.message}>
          {t('validator.noRules')}
        </p>
      ) : failed !== undefined ? (
        <p role="alert" className={styles.message}>
          {t('validator.failed', { message: failed.message })}
        </p>
      ) : validation.data === undefined ? (
        <p role="status" className={styles.message}>
          {t('validator.validating')}
        </p>
      ) : (
        <>
          <p role="status" className={styles.status}>
            {validation.isFetching
              ? t('validator.validating')
              : t('validator.validated', { model: model.data?.name ?? '', time })}
            {!validation.isFetching && changed ? (
              <span className={styles.changed}> {t('validator.changed')}</span>
            ) : null}
          </p>
          {missing ? (
            <p role="alert" className={styles.missing}>
              {t('validator.missing')}
            </p>
          ) : null}
          <InvalidIds
            modelId={modelId}
            entries={validation.data.invalidIds}
            fetching={validation.isFetching || unanswered.length > 0}
          />
          <div className={styles.frame}>
            <table
              ref={grid}
              role="treegrid"
              aria-label={t('validator.label')}
              className={styles.grid}
            >
              <thead>
                <tr>
                  {COLUMNS.map((column) => (
                    <th
                      key={column}
                      scope="col"
                      aria-sort={
                        sort?.column === column
                          ? sort.descending
                            ? 'descending'
                            : 'ascending'
                          : 'none'
                      }
                      className={styles[column]}
                    >
                      <button
                        type="button"
                        className={styles.header}
                        title={t('validator.sortBy', { column: t(`validator.columns.${column}`) })}
                        onClick={() => {
                          sortBy(column);
                        }}
                      >
                        {t(`validator.columns.${column}`)}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody onKeyDown={onKeyDown}>
                {visible.map((row, index) => {
                  const common = {
                    'data-key': row.key,
                    tabIndex:
                      row.key === selectedKey || (selectedKey === undefined && index === 0)
                        ? 0
                        : -1,
                    'aria-selected': row.key === selectedKey,
                    className: styles.row,
                    onClick: () => {
                      choose(row);
                    },
                    onContextMenu: (event: MouseEvent) => {
                      openMenu(event, row);
                    },
                  };
                  if (row.kind === 'ok') {
                    return (
                      <tr key={row.key} {...common} aria-level={1}>
                        <td>
                          <span className={styles.label}>
                            <ClassIcon type="ValidatorOk" />
                            {t('validator.ok.name')}
                          </span>
                        </td>
                        <td>
                          {validation.data.invalidIds.length > 0
                            ? t('validator.invalidIds.nothingElse')
                            : t('validator.ok.description')}
                        </td>
                        <td />
                      </tr>
                    );
                  }
                  if (row.kind === 'category') {
                    const open = !collapsed.has(row.category.level);
                    return (
                      <tr
                        key={row.key}
                        {...common}
                        aria-level={1}
                        aria-expanded={open}
                        onDoubleClick={() => {
                          toggle(row.category.level);
                        }}
                      >
                        <td colSpan={3}>
                          <span className={styles.label}>
                            <span className={styles.twisty} aria-hidden="true">
                              {open ? '▾' : '▸'}
                            </span>
                            <ClassIcon type={LEVEL_ICONS[row.category.level]} />
                            {row.category.text}
                          </span>
                        </td>
                      </tr>
                    );
                  }
                  const { issue, texts } = row.row;
                  return (
                    <tr
                      key={row.key}
                      {...common}
                      aria-level={2}
                      onDoubleClick={() => {
                        void reveal(issue);
                      }}
                    >
                      <td>
                        <span className={`${styles.label ?? ''} ${styles.nested ?? ''}`}>
                          <ClassIcon type={LEVEL_ICONS[issue.level]} />
                          {texts.name}
                        </span>
                      </td>
                      <td>{texts.description}</td>
                      <td>
                        <span className={styles.label}>
                          <ClassIcon type={issue.object.type} />
                          {issue.object.label}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <NotReadAgain unanswered={unanswered} />
        </>
      )}
      {preferences ? (
        <ValidatorPreferences
          onClose={() => {
            setPreferences(false);
          }}
        />
      ) : null}
      {menu === undefined ? null : (
        <ContextMenu
          label={t('validator.menuLabel')}
          entries={menuEntries}
          at={menu}
          onChoose={onChoose}
          icon={(type) => <ClassIcon type={type} />}
          onClose={() => {
            setMenu(undefined);
          }}
        />
      )}
    </div>
  );
}
