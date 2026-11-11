// The Properties panel, rebuilt after Archi's tabbed property sheet: a title with the icon and
// text of the selection (PropertiesLabelProvider), and the tabs Main, Properties, and Analysis of
// the editor's plugin.xml with the sections that apply to the selection (their `Filter`s):
// - the model: name, file, and purpose (ArchimateModelSection); its properties; its ARM settings
//   (ArmSettingsTab.tsx, Archi's preference page Connections ▸ ARM, kept per model);
// - a folder: name and documentation (FolderSection); its properties;
// - a concept: name, documentation, specialization, and what its type adds (access type,
//   directed, strength, junction type); its properties; "Model Relations" and "Used in Views";
// - a view: name, documentation, and an ArchiMate view's viewpoint; its properties; its
//   connection router in the Appearance tab (DiagramModelConnectionSection);
// - a diagram component selected in a view: the tabs Appearance, Label, Figure, and Image of its
//   own (componentSections.tsx), beside those of its concept, or with its own Main and Properties
//   when it has no concept (iteration 8).
// The Main tab is edited in place (iteration 10): name, documentation or purpose, specialization,
// the fields of a relationship's class and of a junction, and the viewpoint of a view, each applied
// to every selected object that it applies to, as Archi's sections apply an edit. The tab stays
// when the selection changes, if the new one has it.
// Several selected objects show as Archi's property sheet shows them (PropertiesLabelProvider,
// AbstractECorePropertySection): the title "(Multiple Selection)", the icon only when they all have
// the same one, the values of the first, and only the sections that apply to every one of them:
// the user properties for any mix, the Main and Analysis tabs when they are all of one kind, and
// the fields of a class (such as an access type) when they are all of that class.

import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { compareLabels, DEFAULT_NAMES, getAllViewpoints, getViewpoint } from '@webarchi/core';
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
import { openSpecializationsManager } from '../managers.ts';
import { useWorkbench, type Selected, type SelectedComponent } from '../WorkbenchContext.tsx';
import { ArmSettingsTab } from './ArmSettingsTab.tsx';
import { ColoursTab, FiguresTab } from './AppearanceDefaultsTabs.tsx';
import { componentTabs, findComponent, formatSelection } from './componentSections.tsx';
import styles from './PropertiesPanel.module.css';
import { keepsName, useEditSelection, useRenameSelection } from './edits.ts';
import { FolderLabelTab } from './labelSection.tsx';
import { PropertiesTab } from './PropertiesTab.tsx';
import {
  CheckField,
  Documentation,
  ModelRelations,
  SelectField,
  TextField,
  TextValue,
  UsedInViews,
} from './sections.tsx';

/** The tabs in the order of Archi's property sheet. */
const TABS = [
  'main',
  'legend',
  'properties',
  'analysis',
  'appearance',
  'label',
  'figure',
  'image',
  'arm',
  'colours',
  'figures',
] as const;

type Tab = (typeof TABS)[number];

/** What the panel shows of a selection: its title and the content of each of its tabs. */
interface Sheet {
  readonly title: string;
  readonly tabs: Partial<Record<Tab, ReactNode>>;
}

/** What the selection of several objects has in common, for the sections that apply to all. */
interface Multiple {
  /** Whether every selected object is of the kind of the first, such as a concept. */
  readonly sameKind: boolean;
  /**
   * Whether every selected object is a diagram component of the view: their formats show for all
   * of them, whatever they are, as Archi's Appearance sections do.
   */
  readonly components: boolean;
  /** Whether every selected object is of the class of the first, such as an access relationship. */
  readonly sameType: boolean;
}

export function PropertiesPanel() {
  const { t } = useTranslation();
  const { selected, selection } = useWorkbench();
  // The tab chosen last, kept across selections as Eclipse's property sheet keeps it.
  const [tab, setTab] = useState<Tab>('main');
  if (selected === undefined) {
    return <p className={styles.empty}>{t('workbench.nothingSelected')}</p>;
  }
  const multiple: Multiple | undefined =
    selection.length > 1
      ? {
          sameKind: selection.every((each) => sheetKind(each) === sheetKind(selected)),
          sameType: selection.every((each) => each.type === selected.type),
          components: selection.every(
            (each) =>
              each.component !== undefined && each.component.viewId === selected.component?.viewId,
          ),
        }
      : undefined;
  const props = {
    key: `${selected.kind}:${selected.id}:${String(selection.length)}`,
    selected,
    tab,
    setTab,
    ...(multiple === undefined ? {} : { multiple }),
  };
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
  /** Set when several objects are selected. */
  readonly multiple?: Multiple;
}

/** The kind of sheet of a selected object: elements and relationships share the concept's. */
function sheetKind(selected: Selected): string {
  return selected.kind === 'element' || selected.kind === 'relationship'
    ? 'concept'
    : selected.kind;
}

function SheetView({
  selected,
  tab,
  setTab,
  multiple,
  result: single,
}: SheetProps & { result: SheetResult }) {
  const { t } = useTranslation();
  const { canEdit } = useWorkbench();
  if (single.status === 'pending') {
    return <p className={styles.empty}>{t('workbench.tree.loading')}</p>;
  }
  if (single.status === 'error') {
    return (
      <p role="alert" className={styles.error}>
        {t('properties.failed', { message: single.message })}
      </p>
    );
  }
  const result =
    multiple === undefined ? single : ofSeveral(single, multiple, t('workbench.multipleSelection'));
  const { sheet } = result;
  const tabs = TABS.filter((each) => sheet.tabs[each] !== undefined);
  const shown = tabs.includes(tab) ? tab : (tabs[0] ?? 'main');
  return (
    <div className={styles.panel}>
      <div className={styles.title}>
        {multiple === undefined || multiple.sameType ? <ClassIcon type={selected.type} /> : null}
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
          {/* A reader's fields are disabled, the Analysis tab's reads aside (ADR-0016). */}
          <fieldset className={styles.fieldset} disabled={!canEdit && shown !== 'analysis'}>
            {sheet.tabs[shown]}
          </fieldset>
        </div>
      </div>
    </div>
  );
}

/**
 * The sheet of the first of several objects, as Archi shows it for all of them: under "(Multiple
 * Selection)", with the user properties for any mix, and the other tabs only for one kind.
 */
function ofSeveral(
  result: SheetResult & { readonly status: 'success' },
  multiple: Multiple,
  title: string,
): SheetResult & { readonly status: 'success' } {
  const { tabs } = result.sheet;
  return {
    status: 'success',
    sheet: {
      title,
      tabs: multiple.sameKind
        ? tabs
        : {
            properties: tabs.properties,
            // The formats of diagram components, which apply to every selected one that has them.
            ...(multiple.components
              ? {
                  appearance: tabs.appearance,
                  label: tabs.label,
                  figure: tabs.figure,
                  image: tabs.image,
                }
              : {}),
          },
    },
  };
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
  // The fields of a class show only when every selected object is of that class.
  const concept = useConceptSheet(props.selected.id, props.multiple?.sameType !== false);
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
  const { modelId, selection: selectedObjects } = useWorkbench();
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
      tabs:
        component === undefined
          ? {}
          : componentTabs(
              component,
              data,
              t,
              // Every selected component of the view, the shown one first, for the formats.
              formatSelection(data, [
                selection.id,
                ...selectedObjects.flatMap((each) =>
                  each.component?.viewId === selection.viewId && each.component.id !== selection.id
                    ? [each.component.id]
                    : [],
                ),
              ]),
            ),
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
            <NameField value={data.name} version={data.version} />
            <TextValue label={t('properties.file')} value={data.source ?? ''} />
            <PurposeField text={data.purpose} version={data.version} />
          </>
        ),
        properties: <PropertiesTab />,
        arm: <ArmSettingsTab settings={data.arm} version={data.version} />,
        colours: <ColoursTab defaults={data.appearance} version={data.version} />,
        figures: <FiguresTab defaults={data.appearance} version={data.version} />,
      },
    };
  });
}

function useFolderSheet(folderId: string): SheetResult {
  const { modelId } = useWorkbench();
  const folder = useQuery(folderQuery(modelId, folderId));
  return settled([folder], (data) => {
    return {
      title: data.folder.label,
      tabs: {
        main: (
          <>
            <NameField value={data.folder.name} version={data.version} />
            <DocumentationField text={data.documentation} version={data.version} />
          </>
        ),
        properties: <PropertiesTab />,
        // A folder's label expression renders its contents in the model tree.
        label: (
          <FolderLabelTab
            folderId={data.folder.id}
            expression={data.labelExpression ?? ''}
            version={data.version}
          />
        ),
      },
    };
  });
}

/** Archi's names of the concept types, by any class name. */
const TYPE_NAMES: Readonly<Record<string, string | undefined>> = DEFAULT_NAMES;

/** Archi's access types, in the order of its combo (AccessRelationshipSection). */
const ACCESS_TYPES = [
  { value: 'access', label: 'Access' },
  { value: 'read', label: 'Read' },
  { value: 'write', label: 'Write' },
  { value: 'readWrite', label: 'Read/Write' },
] as const;

type AccessType = (typeof ACCESS_TYPES)[number]['value'];

/**
 * The Analysis tab of a concept: its relations and the views that use it, read while the tab shows
 * them and not for every selection (performance plan, phase C).
 */
function ConceptAnalysis({ conceptId }: { conceptId: string }) {
  const { t } = useTranslation();
  const { modelId } = useWorkbench();
  const relations = useQuery(relationsQuery(modelId, conceptId));
  const views = useQuery(conceptViewsQuery(modelId, conceptId));
  const failed = [relations, views].find((query) => query.isError);
  if (failed?.error != null) {
    return (
      <p role="alert" className={styles.error}>
        {t('properties.failed', { message: failed.error.message })}
      </p>
    );
  }
  if (!relations.isSuccess || !views.isSuccess) {
    return <p className={styles.empty}>{t('workbench.tree.loading')}</p>;
  }
  return (
    <>
      <ModelRelations relations={relations.data} />
      <UsedInViews views={views.data} conceptId={conceptId} />
    </>
  );
}

function useConceptSheet(conceptId: string, classFields: boolean): SheetResult {
  const { modelId } = useWorkbench();
  const concept = useQuery(conceptQuery(modelId, conceptId));
  return settled([concept], (data) => {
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
            <NameField value={data.name} version={data.version} />
            <DocumentationField text={data.documentation} version={data.version} />
            <SpecializationField
              conceptType={data.type}
              profile={data.specializations[0]?.id ?? ''}
              version={data.version}
            />
            {data.accessType === undefined || !classFields ? null : (
              <AccessTypeField value={data.accessType} version={data.version} />
            )}
            {data.directed === undefined || !classFields ? null : (
              <DirectedField checked={data.directed} version={data.version} />
            )}
            {data.strength === undefined || !classFields ? null : (
              <StrengthField value={data.strength} version={data.version} />
            )}
            {data.junctionType === undefined || !classFields ? null : (
              <JunctionTypeField value={data.junctionType} version={data.version} />
            )}
          </>
        ),
        properties: <PropertiesTab />,
        analysis: <ConceptAnalysis conceptId={conceptId} />,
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
  return settled([content], ({ view, version }) => {
    const name = textOf(view, 'name');
    return {
      title: name.trim() === '' ? t('properties.view') : name,
      tabs: {
        main: (
          <>
            <NameField value={name} version={version} />
            <DocumentationField text={textOf(view, 'documentation')} version={version} />
            {view.eClass === 'ArchimateDiagramModel' ? (
              <ViewpointField value={textOf(view, 'viewpoint')} version={version} />
            ) : null}
          </>
        ),
        properties: <PropertiesTab />,
        appearance: <ConnectionRouterField value={view.connectionRouterType} version={version} />,
      },
    };
  });
}

/**
 * The router of a view's connections (DiagramModelConnectionSection: "Connection Router:"):
 * Manual or Manhattan, for every selected view. The shortest path router that Archi no longer
 * offers shows as Manual.
 */
function ConnectionRouterField({ value, version }: { value: unknown; version: string }) {
  const { t } = useTranslation();
  const edit = useEditSelection();
  return (
    <SelectField
      label={t('properties.connectionRouter')}
      value={value === 2 ? '2' : '0'}
      options={[
        { value: '0', label: t('views.menu.routerManual') },
        { value: '2', label: t('views.menu.routerManhattan') },
      ]}
      onChange={(chosen) => {
        const connectionRouterType = chosen === '2' ? 2 : 0;
        edit(t('editing.labels.setConnectionRouter'), version, ({ target, expected }) =>
          target.kind === 'view'
            ? {
                type: 'setConnectionRouter',
                target: { kind: 'view', id: target.id },
                connectionRouterType,
                expected,
              }
            : undefined,
        );
      }}
    />
  );
}

/**
 * The name of the selection (Archi's Name field of its sections): it renames every selected
 * object, and is read-only when a top-level folder is among them (FolderSection).
 */
function NameField({ value, version }: { value: string; version: string }) {
  const { t } = useTranslation();
  const { selection } = useWorkbench();
  const rename = useRenameSelection();
  return (
    <TextField
      label={t('properties.nameField')}
      value={value}
      version={version}
      readOnly={selection.some(keepsName)}
      onCommit={(name, typedAt) => {
        rename(name, typedAt);
      }}
    />
  );
}

/** The documentation of the selection ("Change Documentation"). */
function DocumentationField({ text, version }: { text: string; version: string }) {
  const { t } = useTranslation();
  const edit = useEditSelection();
  return (
    <Documentation
      label={t('properties.documentation')}
      text={text}
      version={version}
      onCommit={(documentation, typedAt) => {
        edit(t('editing.labels.setDocumentation'), typedAt, ({ target, expected }) =>
          target.kind === 'model'
            ? undefined
            : { type: 'setDocumentation', target, documentation, expected },
        );
      }}
    />
  );
}

/** The purpose of the model (ArchimateModelSection: "Change Text"). */
function PurposeField({ text, version }: { text: string; version: string }) {
  const { t } = useTranslation();
  const edit = useEditSelection();
  return (
    <Documentation
      label={t('properties.purpose')}
      text={text}
      version={version}
      onCommit={(purpose, typedAt) => {
        edit(t('editing.labels.setPurpose'), typedAt, ({ target, expected }) =>
          target.kind === 'model' ? { type: 'setPurpose', purpose, expected } : undefined,
        );
      }}
    />
  );
}

/**
 * The specialization (SpecializationSection): "(none)" and the specializations of the first
 * object's class, sorted by name. It applies to every selected concept of that class, as
 * SetProfileCommand.canExecute skips the others.
 */
function SpecializationField({
  conceptType,
  profile,
  version,
}: {
  conceptType: string;
  profile: string;
  version: string;
}) {
  const { t } = useTranslation();
  const { modelId } = useWorkbench();
  const model = useModel(modelId);
  const edit = useEditSelection();
  const profiles = (model.data?.profiles ?? [])
    .filter((each) => each.conceptType === conceptType)
    .sort((a, b) => compareLabels(a.name, b.name));
  return (
    <SelectField
      label={t('properties.specialization')}
      value={profile}
      options={[
        { value: '', label: t('properties.none') },
        ...profiles.map((each) => ({ value: each.id, label: each.name })),
      ]}
      button={{
        text: ' ... ',
        title: t('managers.specializations.open'),
        onClick: () => {
          openSpecializationsManager(conceptType);
        },
      }}
      onChange={(chosen) => {
        edit(t('editing.labels.setSpecialization'), version, ({ target, expected }, selected) =>
          target.kind === 'concept' && (chosen === '' || selected.type === conceptType)
            ? {
                type: 'setSpecialization',
                target: { kind: 'concept', id: target.id },
                ...(chosen === '' ? {} : { profile: chosen }),
                expected,
              }
            : undefined,
        );
      }}
    />
  );
}

/** The access type of access relationships (AccessRelationshipSection: "Access Type"). */
function AccessTypeField({ value, version }: { value: string; version: string }) {
  const { t } = useTranslation();
  const edit = useEditSelection();
  return (
    <SelectField
      label={t('properties.accessType')}
      value={value}
      options={ACCESS_TYPES}
      onChange={(chosen) => {
        edit(t('editing.labels.setAccessType'), version, ({ target, expected }, selected) =>
          target.kind === 'concept' && selected.type === 'AccessRelationship'
            ? {
                type: 'setAccessType',
                target: { kind: 'concept', id: target.id },
                accessType: chosen as AccessType,
                expected,
              }
            : undefined,
        );
      }}
    />
  );
}

/** Whether association relationships are directed (AssociationRelationshipSection: "Directed"). */
function DirectedField({ checked, version }: { checked: boolean; version: string }) {
  const { t } = useTranslation();
  const edit = useEditSelection();
  return (
    <CheckField
      label={t('properties.directed')}
      checked={checked}
      onChange={(directed) => {
        edit(t('editing.labels.setDirected'), version, ({ target, expected }, selected) =>
          target.kind === 'concept' && selected.type === 'AssociationRelationship'
            ? {
                type: 'setDirected',
                target: { kind: 'concept', id: target.id },
                directed,
                expected,
              }
            : undefined,
        );
      }}
    />
  );
}

/** The strength of influence relationships (InfluenceRelationshipSection: "Strength"). */
function StrengthField({ value, version }: { value: string; version: string }) {
  const { t } = useTranslation();
  const edit = useEditSelection();
  return (
    <TextField
      label={t('properties.strength')}
      value={value}
      version={version}
      onCommit={(strength, typedAt) => {
        edit(t('editing.labels.setStrength'), typedAt, ({ target, expected }, selected) =>
          target.kind === 'concept' && selected.type === 'InfluenceRelationship'
            ? {
                type: 'setStrength',
                target: { kind: 'concept', id: target.id },
                strength,
                expected,
              }
            : undefined,
        );
      }}
    />
  );
}

/** The type of junctions (JunctionTypeSection: "Junction Type"). */
function JunctionTypeField({ value, version }: { value: string; version: string }) {
  const { t } = useTranslation();
  const edit = useEditSelection();
  return (
    <SelectField
      label={t('properties.junctionType')}
      value={value}
      options={[
        { value: 'and', label: 'And' },
        { value: 'or', label: 'Or' },
      ]}
      onChange={(chosen) => {
        edit(t('editing.labels.setJunctionType'), version, ({ target, expected }, selected) =>
          target.kind === 'concept' && selected.type === 'Junction'
            ? {
                type: 'setJunctionType',
                target: { kind: 'concept', id: target.id },
                junctionType: chosen === 'or' ? 'or' : 'and',
                expected,
              }
            : undefined,
        );
      }}
    />
  );
}

/**
 * The viewpoint of ArchiMate views (ViewpointSection: "Viewpoint"): None and every viewpoint,
 * sorted by name.
 */
function ViewpointField({ value, version }: { value: string; version: string }) {
  const { t } = useTranslation();
  const edit = useEditSelection();
  return (
    <SelectField
      label={t('properties.viewpoint')}
      value={getViewpoint(value).id}
      options={getAllViewpoints().map((viewpoint) => ({
        value: viewpoint.id,
        label: viewpoint.name,
      }))}
      onChange={(viewpoint) => {
        edit(t('editing.labels.setViewpoint'), version, ({ target, expected }, selected) =>
          target.kind === 'view' && selected.type === 'ArchimateDiagramModel'
            ? { type: 'setViewpoint', target: { kind: 'view', id: target.id }, viewpoint, expected }
            : undefined,
        );
      }}
    />
  );
}
