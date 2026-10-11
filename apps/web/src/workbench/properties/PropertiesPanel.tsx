// The Properties panel, rebuilt after Archi's tabbed property sheet: a title with the icon and
// text of the selection (PropertiesLabelProvider), and the tabs Main, Properties, and Analysis of
// the editor's plugin.xml with the sections that apply to the selection (their `Filter`s):
// - the model: name, file, and purpose (ArchimateModelSection); its properties;
// - a folder: name and documentation (FolderSection); its properties;
// - a concept: name, documentation, specialization, and what its type adds (access type,
//   directed, strength, junction type); its properties; "Model Relations" and "Used in Views";
// - a view: name, documentation, and an ArchiMate view's viewpoint; its properties;
// - a diagram component selected in a view: the tabs Appearance, Label, Figure, and Image of its
//   own (componentSections.tsx), beside those of its concept, or with its own Main and Properties
//   when it has no concept (iteration 8).
// Read-only. The tab stays when the selection changes, if the new one has it.

import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { DEFAULT_NAMES, getViewpoint } from '@webarchi/core';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import {
  conceptQuery,
  conceptViewsQuery,
  folderQuery,
  relationsQuery,
  useModel,
  viewQuery,
} from '../../api/queries.ts';
import { ClassIcon } from '../../icons.tsx';
import { useWorkbench, type Selected, type SelectedComponent } from '../WorkbenchContext.tsx';
import { componentTabs, findComponent } from './componentSections.tsx';
import styles from './PropertiesPanel.module.css';
import {
  Documentation,
  Field,
  ModelRelations,
  PropertiesTable,
  TextValue,
  UsedInViews,
} from './sections.tsx';

/** The tabs in the order of Archi's property sheet. */
const TABS = ['main', 'properties', 'analysis', 'appearance', 'label', 'figure', 'image'] as const;

type Tab = (typeof TABS)[number];

/** What the panel shows of a selection: its title and the content of each of its tabs. */
interface Sheet {
  readonly title: string;
  readonly tabs: Partial<Record<Tab, ReactNode>>;
}

export function PropertiesPanel() {
  const { t } = useTranslation();
  const { selected } = useWorkbench();
  // The tab chosen last, kept across selections as Eclipse's property sheet keeps it.
  const [tab, setTab] = useState<Tab>('main');
  if (selected === undefined) {
    return <p className={styles.empty}>{t('workbench.nothingSelected')}</p>;
  }
  const props = { key: `${selected.kind}:${selected.id}`, selected, tab, setTab };
  switch (selected.kind) {
    case 'model':
      return <ModelProperties {...props} />;
    case 'folder':
      return <FolderProperties {...props} />;
    case 'element':
    case 'relationship':
      return <ConceptProperties {...props} />;
    case 'view':
      return <ViewProperties {...props} />;
    case 'component':
      return <ComponentProperties {...props} />;
  }
}

interface SheetProps {
  readonly selected: Selected;
  readonly tab: Tab;
  readonly setTab: (tab: Tab) => void;
}

function SheetView({ selected, tab, setTab, result }: SheetProps & { result: SheetResult }) {
  const { t } = useTranslation();
  if (result.status === 'pending') {
    return <p className={styles.empty}>{t('workbench.tree.loading')}</p>;
  }
  if (result.status === 'error') {
    return (
      <p role="alert" className={styles.error}>
        {t('properties.failed', { message: result.message })}
      </p>
    );
  }
  const { sheet } = result;
  const tabs = TABS.filter((each) => sheet.tabs[each] !== undefined);
  const shown = tabs.includes(tab) ? tab : (tabs[0] ?? 'main');
  return (
    <div className={styles.panel}>
      <div className={styles.title}>
        <ClassIcon type={selected.type} />
        <h2>{sheet.title}</h2>
      </div>
      <div className={styles.sheet}>
        <div role="tablist" aria-orientation="vertical" className={styles.tabs}>
          {tabs.map((each) => (
            <button
              key={each}
              type="button"
              role="tab"
              id={`properties-tab-${each}`}
              aria-selected={each === shown}
              aria-controls={`properties-page-${each}`}
              tabIndex={each === shown ? 0 : -1}
              className={styles.tab}
              onClick={() => {
                setTab(each);
              }}
              onKeyDown={(event) => {
                const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
                if (step !== 0) {
                  event.preventDefault();
                  const next = tabs[(tabs.indexOf(each) + step + tabs.length) % tabs.length];
                  if (next !== undefined) {
                    setTab(next);
                    document.getElementById(`properties-tab-${next}`)?.focus();
                  }
                }
              }}
            >
              {t(`properties.tabs.${each}`)}
            </button>
          ))}
        </div>
        <div
          role="tabpanel"
          id={`properties-page-${shown}`}
          aria-labelledby={`properties-tab-${shown}`}
          className={styles.page}
        >
          {sheet.tabs[shown]}
        </div>
      </div>
    </div>
  );
}

type SheetResult =
  | { readonly status: 'pending' }
  | { readonly status: 'error'; readonly message: string }
  | { readonly status: 'success'; readonly sheet: Sheet };

type DataOf<Queries> = {
  [K in keyof Queries]: Queries[K] extends UseQueryResult<infer Data> ? Data : never;
};

/** The sheet once every query has its data; or the first failure; or pending. */
function settled<const Queries extends readonly UseQueryResult[]>(
  queries: Queries,
  sheet: (...data: DataOf<Queries>) => Sheet,
): SheetResult {
  const failed = queries.find((query) => query.isError);
  if (failed?.error != null) {
    return { status: 'error', message: failed.error.message };
  }
  if (queries.some((query) => !query.isSuccess)) {
    return { status: 'pending' };
  }
  return {
    status: 'success',
    sheet: sheet(...(queries.map((query) => query.data) as unknown as DataOf<Queries>)),
  };
}

function ModelProperties(props: SheetProps) {
  return <SheetView {...props} result={useModelSheet()} />;
}

function FolderProperties(props: SheetProps) {
  return <SheetView {...props} result={useFolderSheet(props.selected.id)} />;
}

function ConceptProperties(props: SheetProps) {
  const concept = useConceptSheet(props.selected.id);
  const component = useComponentSheet(props.selected);
  // A concept's figure selected in a view adds the tabs of the figure itself.
  const result: SheetResult =
    props.selected.component === undefined || concept.status !== 'success'
      ? concept
      : component.status !== 'success'
        ? component
        : {
            status: 'success',
            sheet: {
              title: concept.sheet.title,
              tabs: {
                ...concept.sheet.tabs,
                appearance: component.sheet.tabs.appearance,
                label: component.sheet.tabs.label,
                figure: component.sheet.tabs.figure,
                image: component.sheet.tabs.image,
              },
            },
          };
  return <SheetView {...props} result={result} />;
}

function ComponentProperties(props: SheetProps) {
  return <SheetView {...props} result={useComponentSheet(props.selected)} />;
}

/** The sheet of the diagram component of a selection, from the content of its view. */
function useComponentSheet(selected: Selected): SheetResult {
  const { t } = useTranslation();
  const { modelId } = useWorkbench();
  const selection: SelectedComponent | undefined = selected.component;
  const content = useQuery({
    ...viewQuery(modelId, selection?.viewId ?? ''),
    enabled: selection !== undefined,
  });
  if (selection === undefined) {
    return { status: 'pending' };
  }
  return settled([content], (data) => {
    const component = findComponent(data.view, selection.id);
    return {
      title: selected.label,
      tabs: component === undefined ? {} : componentTabs(component, data, t),
    };
  });
}

function ViewProperties(props: SheetProps) {
  return <SheetView {...props} result={useViewSheet(props.selected.id)} />;
}

function useModelSheet(): SheetResult {
  const { t } = useTranslation();
  const { modelId } = useWorkbench();
  const model = useModel(modelId);
  return settled([model], (data) => {
    return {
      title: data.name,
      tabs: {
        main: (
          <>
            <TextValue label={t('properties.nameField')} value={data.name} />
            <TextValue label={t('properties.file')} value={data.source ?? ''} />
            <Documentation label={t('properties.purpose')} text={data.purpose} />
          </>
        ),
        properties: <PropertiesTable properties={data.properties} />,
      },
    };
  });
}

function useFolderSheet(folderId: string): SheetResult {
  const { t } = useTranslation();
  const { modelId } = useWorkbench();
  const folder = useQuery(folderQuery(modelId, folderId));
  return settled([folder], (data) => {
    return {
      title: data.folder.label,
      tabs: {
        main: (
          <>
            <TextValue label={t('properties.nameField')} value={data.folder.name} />
            <Documentation label={t('properties.documentation')} text={data.documentation} />
          </>
        ),
        properties: <PropertiesTable properties={data.properties} />,
      },
    };
  });
}

/** Archi's names of the concept types, by any class name. */
const TYPE_NAMES: Readonly<Record<string, string | undefined>> = DEFAULT_NAMES;

const ACCESS_TYPES: Readonly<Record<string, string>> = {
  write: 'Write',
  read: 'Read',
  access: 'Access',
  readWrite: 'Read/Write',
};

function useConceptSheet(conceptId: string): SheetResult {
  const { t } = useTranslation();
  const { modelId } = useWorkbench();
  const concept = useQuery(conceptQuery(modelId, conceptId));
  const relations = useQuery(relationsQuery(modelId, conceptId));
  const views = useQuery(conceptViewsQuery(modelId, conceptId));
  return settled([concept, relations, views], (data, relationsData, viewsData) => {
    // Archi's title of a concept: "name (Type)", or the type; a relationship adds its ends.
    const typeName = TYPE_NAMES[data.type] ?? data.type;
    const named = data.name.trim() === '' ? typeName : `${data.name} (${typeName})`;
    const title =
      data.source === undefined || data.target === undefined
        ? named
        : `${named} (${data.source.label} - ${data.target.label})`;
    return {
      title,
      tabs: {
        main: (
          <>
            <TextValue label={t('properties.nameField')} value={data.name} />
            <Documentation label={t('properties.documentation')} text={data.documentation} />
            <TextValue
              label={t('properties.specialization')}
              value={data.specializations[0]?.name ?? t('properties.none')}
            />
            {data.accessType === undefined ? null : (
              <TextValue
                label={t('properties.accessType')}
                value={ACCESS_TYPES[data.accessType] ?? data.accessType}
              />
            )}
            {data.directed === undefined ? null : (
              <Field label={t('properties.directed')}>
                <input
                  type="checkbox"
                  checked={data.directed}
                  readOnly
                  aria-readonly="true"
                  aria-label={t('properties.directed')}
                  onClick={(event) => {
                    event.preventDefault();
                  }}
                />
              </Field>
            )}
            {data.strength === undefined ? null : (
              <TextValue label={t('properties.strength')} value={data.strength} />
            )}
            {data.junctionType === undefined ? null : (
              <TextValue
                label={t('properties.junctionType')}
                value={data.junctionType === 'or' ? 'Or' : 'And'}
              />
            )}
          </>
        ),
        properties: <PropertiesTable properties={data.properties} />,
        analysis: (
          <>
            <ModelRelations relations={relationsData} />
            <UsedInViews views={viewsData} conceptId={conceptId} />
          </>
        ),
      },
    };
  });
}

const textOf = (object: Record<string, unknown>, key: string): string => {
  const value = object[key];
  return typeof value === 'string' ? value : '';
};

function useViewSheet(viewId: string): SheetResult {
  const { t } = useTranslation();
  const { modelId } = useWorkbench();
  const content = useQuery(viewQuery(modelId, viewId));
  return settled([content], ({ view }) => {
    const properties = (Array.isArray(view.properties) ? view.properties : []).map(
      (property: Record<string, unknown>) => ({
        key: textOf(property, 'key'),
        value: textOf(property, 'value'),
      }),
    );
    const name = textOf(view, 'name');
    return {
      title: name.trim() === '' ? t('properties.view') : name,
      tabs: {
        main: (
          <>
            <TextValue label={t('properties.nameField')} value={name} />
            <Documentation
              label={t('properties.documentation')}
              text={textOf(view, 'documentation')}
            />
            {view.eClass === 'ArchimateDiagramModel' ? (
              <TextValue
                label={t('properties.viewpoint')}
                value={getViewpoint(textOf(view, 'viewpoint')).name}
              />
            ) : null}
          </>
        ),
        properties: <PropertiesTable properties={properties} />,
      },
    };
  });
}
