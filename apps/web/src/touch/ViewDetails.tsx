// The details of a view and of the objects of a view that have no concept, in the touch shell
// (touch-shell-plan §2.7, #174), with the fields of the classic shell's properties panel
// (`workbench/properties/PropertiesPanel.tsx` and `componentSections.tsx`, Archi's property
// sections):
// - a view: name, documentation, an ArchiMate view's viewpoint (ViewpointSection), the router of
//   its connections (DiagramModelConnectionSection), and its properties;
// - a note: its text (TextContentSection), and a legend's settings instead (LegendSection);
// - a group and a plain connection: name and documentation (GroupSection,
//   DiagramConnectionNameDocumentationSection), and an image its documentation
//   (DiagramModelImageSection; its image comes with Style, T7);
// - a view reference: the view it refers to, which opens;
// - and the properties of each of them that has its own (a group, a note, an image, a plain
//   connection).
// The edits are the classic shell's (`model/propertyEdits.ts`, `views/componentEdits.ts`,
// ADR-0020); a field applies at the version that it showed when its typing started.

import { useQuery } from '@tanstack/react-query';
import {
  componentKindOf,
  getAllViewpoints,
  getViewpoint,
  isSubtypeOf,
  LEGEND_ROWS_PER_COLUMN_MAX,
  LEGEND_ROWS_PER_COLUMN_MIN,
  LEGEND_WIDTH_OFFSET_MAX,
  LEGEND_WIDTH_OFFSET_MIN,
  readFormat,
  type LegendOptions,
} from '@webarchi/core';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import { viewQuery } from '../api/queries.ts';
import { useEditing } from '../editing/EditingContext.tsx';
import { ClassIcon } from '../icons.tsx';
import {
  connectionRouterEdit,
  CONNECTION_ROUTERS,
  documentationEdit,
  useEditSelection,
  useRenameSelection,
  viewpointEdit,
} from '../model/propertyEdits.ts';
import type { SelectedObject } from '../model/selected.ts';
import {
  componentTextEdit,
  findComponent,
  formatSelection,
  useFormatEdit,
} from '../views/componentEdits.ts';
import { cls } from './classes.ts';
import { Section } from './ObjectDetails.tsx';
import { Check, Choice, NumberInput, TextArea, TextInput } from './ObjectFields.tsx';
import { PropertyList } from './PropertyList.tsx';

const textOf = (object: Readonly<Record<string, unknown>>, key: string): string => {
  const value = object[key];
  return typeof value === 'string' ? value : '';
};

/** A label of the classic panel without its colon. */
const plain = (text: string) => text.replace(/:$/, '');

function Reading() {
  const { t } = useTranslation();
  return (
    <p role="status" className={cls('muted')}>
      {t('touch.details.loading')}
    </p>
  );
}

function Failed({ message }: { message: string }) {
  const { t } = useTranslation();
  return (
    <p role="alert" className={cls('error')}>
      {t('touch.details.failed', { message })}
    </p>
  );
}

/** A view's details: its fields and its properties. */
export function ViewDetails({
  modelId,
  viewId,
  canEdit,
}: {
  modelId: string;
  viewId: string;
  canEdit: boolean;
}) {
  const { t } = useTranslation();
  const content = useQuery(viewQuery(modelId, viewId));
  if (content.isError) {
    return <Failed message={content.error.message} />;
  }
  if (!content.isSuccess) {
    return <Reading />;
  }
  const { view, version } = content.data;
  const type = textOf(view, 'eClass');
  const object: SelectedObject = { id: viewId, kind: 'view', type, label: textOf(view, 'name') };
  return (
    <>
      <ViewFields
        modelId={modelId}
        object={object}
        name={textOf(view, 'name')}
        documentation={textOf(view, 'documentation')}
        viewpoint={textOf(view, 'viewpoint')}
        router={view.connectionRouterType === 2 ? 2 : 0}
        version={version}
        canEdit={canEdit}
      />
      <Section heading={t('touch.details.properties')}>
        <PropertyList modelId={modelId} object={object} canEdit={canEdit} />
      </Section>
    </>
  );
}

function ViewFields({
  modelId,
  object,
  name,
  documentation,
  viewpoint,
  router,
  version,
  canEdit,
}: {
  modelId: string;
  object: SelectedObject;
  name: string;
  documentation: string;
  viewpoint: string;
  router: 0 | 2;
  version: string;
  canEdit: boolean;
}) {
  const { t } = useTranslation();
  const { id, kind, type, label } = object;
  const selection = useMemo(() => [{ id, kind, type, label }], [id, kind, type, label]);
  const edit = useEditSelection({ modelId, selection, canEdit });
  const rename = useRenameSelection({ modelId, selection, canEdit });
  const viewpoints = useMemo(
    () => getAllViewpoints().map((each) => ({ value: each.id, label: each.name })),
    [],
  );
  return (
    <>
      <TextInput
        label={t('touch.fields.name')}
        value={name}
        version={version}
        readOnly={!canEdit}
        onCommit={rename}
      />
      <TextArea
        label={t('touch.fields.documentation')}
        value={documentation}
        version={version}
        readOnly={!canEdit}
        markdown
        onCommit={(text, typedAt) => {
          edit(t('editing.labels.setDocumentation'), typedAt, documentationEdit(text));
        }}
      />
      {type === 'ArchimateDiagramModel' ? (
        <Choice
          label={t('touch.fields.viewpoint')}
          value={getViewpoint(viewpoint).id}
          options={viewpoints}
          disabled={!canEdit}
          onChange={(chosen) => {
            edit(t('editing.labels.setViewpoint'), version, viewpointEdit(chosen));
          }}
        />
      ) : null}
      <Choice
        label={t('touch.fields.connectionRouter')}
        value={String(router)}
        options={CONNECTION_ROUTERS.map((each) => ({ value: each.value, label: t(each.text) }))}
        disabled={!canEdit}
        onChange={(chosen) => {
          edit(
            t('editing.labels.setConnectionRouter'),
            version,
            connectionRouterEdit(chosen === '2' ? 2 : 0),
          );
        }}
      />
    </>
  );
}

/**
 * The details of an object of a view without a concept: a note, a legend, a group, a view
 * reference, an image, or a plain connection.
 */
export function ComponentDetails({
  modelId,
  viewId,
  componentId,
  canEdit,
  onOpenView,
}: {
  modelId: string;
  viewId: string;
  componentId: string;
  canEdit: boolean;
  /** Opens the view that a view reference refers to. */
  onOpenView: (viewId: string) => void;
}) {
  const { t } = useTranslation();
  const { run } = useEditing();
  const content = useQuery(viewQuery(modelId, viewId));
  if (content.isError) {
    return <Failed message={content.error.message} />;
  }
  if (!content.isSuccess) {
    return <Reading />;
  }
  const component = findComponent(content.data.view, componentId);
  if (component === undefined) {
    return null;
  }
  const version = content.data.versions[componentId] ?? '';
  const eClass = textOf(component, 'eClass');
  const kind = componentKindOf(component);
  const legend = kind.legend === true;
  const object: SelectedObject = {
    id: componentId,
    kind: 'component',
    type: eClass,
    label: textOf(component, 'name'),
    component: { viewId, id: componentId },
  };
  /** Applies a component's own text: its name, documentation, or a note's content. */
  const setText = (field: 'name' | 'documentation' | 'content') => (text: string, at: string) => {
    if (!canEdit) {
      return;
    }
    const { label, operation } = componentTextEdit(componentId, field, text, at, t);
    void run(label, operation);
  };
  // The properties of a component of its own, without a concept (the classic panel's rule).
  const ownProperties =
    textOf(component, 'archimateElement') === '' &&
    textOf(component, 'archimateRelationship') === '' &&
    isSubtypeOf(eClass, 'Properties');
  const referenced = textOf(component, 'referencedModel');
  // The view referred to, if the model has it; one that left it, or none, does not open.
  const referencedView = content.data.views.find((each) => each.id === referenced);
  return (
    <>
      {eClass === 'DiagramModelNote' && !legend ? (
        <TextArea
          label={t('touch.fields.text')}
          value={textOf(component, 'content')}
          version={version}
          readOnly={!canEdit}
          onCommit={setText('content')}
        />
      ) : null}
      {legend ? (
        <LegendSettings content={content.data} componentId={componentId} canEdit={canEdit} />
      ) : null}
      {eClass === 'DiagramModelImage' ? (
        <TextArea
          label={t('touch.fields.documentation')}
          value={textOf(component, 'documentation')}
          version={version}
          readOnly={!canEdit}
          markdown
          onCommit={setText('documentation')}
        />
      ) : null}
      {eClass === 'DiagramModelGroup' || eClass === 'DiagramModelConnection' ? (
        <>
          <TextInput
            label={t('touch.fields.name')}
            value={textOf(component, 'name')}
            version={version}
            readOnly={!canEdit}
            onCommit={setText('name')}
          />
          <TextArea
            label={t('touch.fields.documentation')}
            value={textOf(component, 'documentation')}
            version={version}
            readOnly={!canEdit}
            markdown
            onCommit={setText('documentation')}
          />
        </>
      ) : null}
      {eClass === 'DiagramModelReference' ? (
        <Section heading={t('touch.fields.referencedView')}>
          {referencedView === undefined ? (
            <p className={cls('muted')}>{t('touch.fields.noView')}</p>
          ) : (
            <button
              type="button"
              className={cls('listButton')}
              onClick={() => {
                onOpenView(referencedView.id);
              }}
            >
              <ClassIcon type={referencedView.type} className={cls('listIcon')} />
              {t('touch.object.openNamedView', { name: referencedView.label })}
            </button>
          )}
        </Section>
      ) : null}
      {ownProperties ? (
        <Section heading={t('touch.details.properties')}>
          <PropertyList modelId={modelId} object={object} canEdit={canEdit} />
        </Section>
      ) : null}
    </>
  );
}

/**
 * A legend's settings (LegendSection): the concepts and specializations it lists, as elements and
 * relationships, its sort method and colour scheme, its rows per column, and its width offset; each
 * change is one `setFormat` of the format `legend` with every option, as the classic tab makes it.
 */
function LegendSettings({
  content,
  componentId,
  canEdit,
}: {
  content: Parameters<typeof formatSelection>[0];
  componentId: string;
  canEdit: boolean;
}) {
  const { t } = useTranslation();
  // The keys of the choices are built from the values they name.
  const translate = t as unknown as (key: string) => string;
  const c = (key: string) => plain(translate(`properties.component.${key}`));
  const selection = useMemo(() => formatSelection(content, [componentId]), [content, componentId]);
  const edit = useFormatEdit(selection);
  const [first] = selection.components;
  const options = first === undefined ? null : readFormat(first.component, first.kind, 'legend');
  if (options === null) {
    return null;
  }
  const set = (
    command: string,
    changes: Partial<LegendOptions>,
    versions: typeof selection.versions = selection.versions,
  ) => {
    edit(translate(`editing.labels.${command}`), { legend: { ...options, ...changes } }, versions);
  };
  const checks = (
    heading: string,
    elements: keyof LegendOptions,
    relations: keyof LegendOptions,
  ) => (
    <Section heading={c(heading)}>
      {(
        [
          [elements, 'legendElements'],
          [relations, 'legendRelations'],
        ] as const
      ).map(([name, command]) => (
        <Check
          key={name}
          label={c(command)}
          checked={options[name] === true}
          disabled={!canEdit}
          onChange={(on) => {
            set(command, { [name]: on });
          }}
        />
      ))}
    </Section>
  );
  const choices = (key: string, values: readonly number[]) =>
    values.map((value) => ({ value: String(value), label: c(`${key}.${String(value)}`) }));
  return (
    <>
      {checks('legendConcepts', 'elements', 'relations')}
      {checks('legendSpecializations', 'specializationElements', 'specializationRelations')}
      <Choice
        label={c('legendSort')}
        value={String(options.sortMethod)}
        options={choices('legendSorts', [0, 1])}
        disabled={!canEdit}
        onChange={(chosen) => {
          set('legendSort', { sortMethod: Number(chosen) });
        }}
      />
      <Choice
        label={c('legendColours')}
        value={String(options.colorScheme)}
        options={choices('legendColourSchemes', [0, 1, 2])}
        disabled={!canEdit}
        onChange={(chosen) => {
          set('legendColour', { colorScheme: Number(chosen) });
        }}
      />
      <NumberInput
        label={c('legendRows')}
        value={options.rowsPerColumn}
        min={LEGEND_ROWS_PER_COLUMN_MIN}
        max={LEGEND_ROWS_PER_COLUMN_MAX}
        version={selection.versions}
        readOnly={!canEdit}
        onCommit={(rowsPerColumn, versions) => {
          set('legendRows', { rowsPerColumn }, versions);
        }}
      />
      <NumberInput
        label={c('legendOffset')}
        value={options.widthOffset}
        min={LEGEND_WIDTH_OFFSET_MIN}
        max={LEGEND_WIDTH_OFFSET_MAX}
        version={selection.versions}
        readOnly={!canEdit}
        onCommit={(widthOffset, versions) => {
          set('legendOffset', { widthOffset }, versions);
        }}
      />
    </>
  );
}
