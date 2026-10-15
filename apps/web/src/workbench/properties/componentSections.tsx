// The properties of a diagram component, rebuilt after Archi's property sections of a selected
// figure (archi-master/com.archimatetool.editor/plugin.xml and propertysections/), with their texts:
// - Main: the name and documentation of a group (GroupSection) or a plain connection
//   (DiagramConnectionNameDocumentationSection), the content of a note (TextContentSection), the
//   view of a reference, and the image of an image object (DiagramModelImageSection);
// - Appearance: the formats of objects and connections, editable (formatSections.tsx, iteration 13);
// - Label: LabelRendererSection; Figure: DiagramFigureTypeSection; Image: IconSection,
//   ImageSourceSection, and IconVisibleSection, read-only until their worksets of iteration 13.
// Each tab shows only for the components that its sections' filters accept.

import type { Operation, ViewContent } from '@webarchi/app-api-client';
import { componentKindOf } from '@webarchi/core';
import type { TFunction } from 'i18next';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { useEditing } from '../../editing/EditingContext.tsx';
import styles from './PropertiesPanel.module.css';
import { Appearance, type FormatSelection } from './formatSections.tsx';
import { Documentation, Field, PropertiesTable, TextField, TextValue } from './sections.tsx';

export type ComponentTab = 'main' | 'properties' | 'appearance' | 'label' | 'figure' | 'image';

type Fields = Readonly<Record<string, unknown>>;

const textOf = (object: Fields, key: string): string => {
  const value = object[key];
  return typeof value === 'string' ? value : '';
};

const numberOf = (object: Fields, key: string): number | undefined => {
  const value = object[key];
  return typeof value === 'number' ? value : undefined;
};

const featureOf = (object: Fields, name: string): string | undefined => {
  const features = object.features;
  return Array.isArray(features)
    ? (features as Fields[]).find((feature) => feature.name === name)?.value?.toString()
    : undefined;
};

/** A diagram component of a view and the view it is in, found by its ID. */
export function findComponent(view: ViewContent['view'], id: string): Fields | undefined {
  const visit = (container: Fields): Fields | undefined => {
    for (const name of ['children', 'sourceConnections']) {
      const list = container[name];
      for (const child of Array.isArray(list) ? (list as Fields[]) : []) {
        if (child.id === id) {
          return child;
        }
        const found = visit(child);
        if (found !== undefined) {
          return found;
        }
      }
    }
    return undefined;
  };
  return visit(view);
}

/** The operation of an edit of a component's own text, with the label of Archi's command. */
function componentTextEdit(
  componentId: string,
  field: 'name' | 'documentation' | 'content',
  value: string,
  expected: string,
  t: TFunction,
): { readonly label: string; readonly operation: Operation } {
  const target = { kind: 'component' as const, id: componentId };
  switch (field) {
    case 'name':
      return {
        label: t('editing.labels.rename'),
        operation: { type: 'rename', target, name: value, expected },
      };
    case 'documentation':
      return {
        label: t('editing.labels.setDocumentation'),
        operation: { type: 'setDocumentation', target, documentation: value, expected },
      };
    case 'content':
      return {
        label: t('editing.labels.setContent'),
        operation: { type: 'setContent', target, content: value, expected },
      };
  }
}

/** The name of a component without a concept ("Rename"). */
function ComponentTextField({
  componentId,
  field,
  label,
  value,
  version,
}: {
  componentId: string;
  field: 'name';
  label: string;
  value: string;
  version: string;
}) {
  const { t } = useTranslation();
  const { run } = useEditing();
  return (
    <TextField
      label={label}
      value={value}
      version={version}
      onCommit={(text, typedAt) => {
        const edit = componentTextEdit(componentId, field, text, typedAt, t);
        void run(edit.label, edit.operation);
      }}
    />
  );
}

/** The documentation of a component without a concept, or the content of a note. */
function ComponentDocumentation({
  componentId,
  field,
  label,
  text,
  version,
}: {
  componentId: string;
  field: 'documentation' | 'content';
  label: string;
  text: string;
  version: string;
}) {
  const { t } = useTranslation();
  const { run } = useEditing();
  return (
    <Documentation
      label={label}
      text={text}
      version={version}
      onCommit={(value, typedAt) => {
        const edit = componentTextEdit(componentId, field, value, typedAt, t);
        void run(edit.label, edit.operation);
      }}
    />
  );
}

/** The tabs of a diagram component, as Archi's sections fill them for it. */
/** The selected components of the view, the shown one first, with what each is. */
export function formatSelection(content: ViewContent, ids: readonly string[]): FormatSelection {
  return {
    components: ids.flatMap((id) => {
      const component = findComponent(content.view, id);
      if (component === undefined) {
        return [];
      }
      const conceptId =
        textOf(component, 'archimateElement') || textOf(component, 'archimateRelationship');
      const conceptType = content.concepts.find((each) => each.id === conceptId)?.type;
      return [{ id, component, kind: componentKindOf(component, conceptType) }];
    }),
    versions: content.versions,
  };
}

export function componentTabs(
  component: Fields,
  content: ViewContent,
  t: TFunction,
  selection: FormatSelection = formatSelection(content, [textOf(component, 'id')]),
): Partial<Record<ComponentTab, ReactNode>> {
  // The keys of the choices are built from the values they name.
  const translate = t as unknown as (key: string) => string;
  const c = (key: string) => translate(`properties.component.${key}`);
  const eClass = textOf(component, 'eClass');
  const concept = content.concepts.find(
    (each) =>
      each.id === textOf(component, 'archimateElement') ||
      each.id === textOf(component, 'archimateRelationship'),
  );
  const junction = concept?.type === 'Junction';
  const iconic =
    [
      'DiagramModelArchimateObject',
      'DiagramModelGroup',
      'DiagramModelNote',
      'DiagramModelReference',
    ].includes(eClass) && !junction;
  const choice = (key: string, value: number | undefined, fallback: number) =>
    c(`${key}.${String(value ?? fallback)}`);

  const tabs: Partial<Record<ComponentTab, ReactNode>> = {
    appearance: <Appearance selection={selection} />,
  };

  // Main and Properties of the components without a concept: their own name, documentation, and
  // content are edited with the versions of the view (GroupSection, NoteSection, "Rename").
  const version = content.versions[textOf(component, 'id')] ?? '';
  if (eClass === 'DiagramModelGroup' || eClass === 'DiagramModelConnection') {
    tabs.main = (
      <>
        <ComponentTextField
          componentId={textOf(component, 'id')}
          field="name"
          label={t('properties.nameField')}
          value={textOf(component, 'name')}
          version={version}
        />
        <ComponentDocumentation
          componentId={textOf(component, 'id')}
          field="documentation"
          label={t('properties.documentation')}
          text={textOf(component, 'documentation')}
          version={version}
        />
      </>
    );
  } else if (eClass === 'DiagramModelNote') {
    tabs.main = (
      <ComponentDocumentation
        componentId={textOf(component, 'id')}
        field="content"
        label={c('content')}
        text={textOf(component, 'content')}
        version={version}
      />
    );
  } else if (eClass === 'DiagramModelReference') {
    const referenced = content.views.find(
      (view) => view.id === textOf(component, 'referencedModel'),
    );
    tabs.main = <TextValue label={c('referencedView')} value={referenced?.label ?? ''} />;
  } else if (eClass === 'DiagramModelImage') {
    tabs.main = (
      <TextValue label={c('image')} value={textOf(component, 'imagePath') || c('none')} />
    );
  }
  if (
    concept === undefined &&
    eClass !== 'DiagramModelImage' &&
    eClass !== 'DiagramModelReference'
  ) {
    const properties = Array.isArray(component.properties)
      ? (component.properties as Fields[])
      : [];
    tabs.properties = (
      <PropertiesTable
        properties={properties.map((property) => ({
          key: textOf(property, 'key'),
          value: textOf(property, 'value'),
        }))}
      />
    );
  }
  if (eClass !== 'DiagramModelImage' && !junction) {
    tabs.label = (
      <Field label={c('labelExpression')}>
        <textarea
          className={styles.input}
          readOnly
          aria-label={c('labelExpression')}
          value={featureOf(component, 'labelExpression') ?? ''}
          rows={4}
        />
      </Field>
    );
  }
  if (eClass === 'DiagramModelArchimateObject' && concept !== undefined && !junction) {
    tabs.figure = (
      <TextValue
        label={c('figureType')}
        value={c(`figureTypes.${String(numberOf(component, 'type') ?? 0)}`)}
      />
    );
  }
  if (iconic) {
    tabs.image = (
      <>
        {eClass === 'DiagramModelArchimateObject' ? (
          <TextValue
            label={c('imageSource')}
            value={c(`imageSources.${featureOf(component, 'imageSource') === '1' ? '1' : '0'}`)}
          />
        ) : null}
        <TextValue label={c('image')} value={textOf(component, 'imagePath') || c('none')} />
        <TextValue
          label={c('imagePosition')}
          value={choice('imagePositions', numberOf(component, 'imagePosition'), 2)}
        />
        {eClass === 'DiagramModelArchimateObject' || eClass === 'DiagramModelReference' ? (
          <TextValue
            label={c('showIcon')}
            value={c(`iconVisibility.${String(Number(featureOf(component, 'iconVisible') ?? 0))}`)}
          />
        ) : null}
      </>
    );
  }
  return tabs;
}
