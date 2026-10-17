// The properties of a diagram component, rebuilt after Archi's property sections of a selected
// figure (archi-master/com.archimatetool.editor/plugin.xml and propertysections/), with their texts:
// - Main: the name and documentation of a group (GroupSection) or a plain connection
//   (DiagramConnectionNameDocumentationSection), the content of a note (TextContentSection), the
//   view of a reference, and the image of an image object (DiagramModelImageSection); a legend has
//   none of these;
// - Legend: LegendSection, the options of a legend (legendSection.tsx, iteration 13);
// - Appearance: the formats of objects and connections, editable (formatSections.tsx, iteration 13);
// - Label: LabelRendererSection, editable with a preview (labelSection.tsx, iteration 13);
// - Figure: DiagramFigureTypeSection; Image: IconSection, ImageSourceSection, and
//   IconVisibleSection (figureImageSections.tsx, iteration 13).
// Each tab shows only for the components that its sections' filters accept.

import type { Operation, ViewContent } from '@webarchi/app-api-client';
import {
  componentKindOf,
  hasAlternateFigure,
  hasFormat,
  hasLabelExpression,
  isSubtypeOf,
} from '@webarchi/core';
import type { TFunction } from 'i18next';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { useEditing } from '../../editing/EditingContext.tsx';
import { Appearance, type FormatSelection } from './formatSections.tsx';
import { FigureTab, ImageChooser, ImageTab, useImageEdit } from './figureImageSections.tsx';
import { ComponentLabelTab } from './labelSection.tsx';
import { LegendTab } from './legendSection.tsx';
import { PropertiesTab } from './PropertiesTab.tsx';
import { Documentation, TextField, TextValue } from './sections.tsx';

export type ComponentTab =
  'main' | 'legend' | 'properties' | 'appearance' | 'label' | 'figure' | 'image';

type Fields = Readonly<Record<string, unknown>>;

const textOf = (object: Fields, key: string): string => {
  const value = object[key];
  return typeof value === 'string' ? value : '';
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
/** The Main tab of an image object (DiagramModelImageSection): its image and documentation. */
function ImageObjectMain({
  selection,
  version,
  t,
}: {
  selection: FormatSelection;
  version: string;
  t: TFunction;
}) {
  const editImage = useImageEdit(selection);
  const [first] = selection.components;
  if (first === undefined) {
    return null;
  }
  const path = textOf(first.component, 'imagePath');
  return (
    <>
      <ImageChooser
        label={t('properties.image.image')}
        path={path === '' ? null : path}
        onImage={editImage}
      />
      <ComponentDocumentation
        componentId={first.id}
        field="documentation"
        label={t('properties.documentation')}
        text={textOf(first.component, 'documentation')}
        version={version}
      />
    </>
  );
}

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
    viewId: content.view.id,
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
  } else if (eClass === 'DiagramModelNote' && selection.components[0]?.kind.legend === true) {
    // A legend has no content (NoteUIProvider), and its options in a tab of their own.
    tabs.legend = selection.components.every(({ kind }) => kind.legend === true) ? (
      <LegendTab selection={selection} />
    ) : undefined;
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
    // DiagramModelImageSection: the image, chosen from the model's images, and documentation.
    tabs.main = <ImageObjectMain selection={selection} version={version} t={t} />;
  }
  // Components with properties of their own (UserPropertiesSection): a group, a note, an image, or
  // a plain connection; one that shows a concept has the concept's, and a view reference none. The
  // tab shows when every selected component has them, as the tab edits each.
  const ownProperties = (each: Fields) =>
    textOf(each, 'archimateElement') === '' &&
    textOf(each, 'archimateRelationship') === '' &&
    isSubtypeOf(textOf(each, 'eClass'), 'Properties');
  if (
    concept === undefined &&
    selection.components.every(({ component: each }) => ownProperties(each))
  ) {
    tabs.properties = <PropertiesTab />;
  }
  if (eClass !== 'DiagramModelImage' && !junction) {
    tabs.label = selection.components.every(({ kind }) => hasLabelExpression(kind)) ? (
      <ComponentLabelTab selection={selection} />
    ) : undefined;
  }
  if (selection.components.every(({ kind }) => hasAlternateFigure(kind))) {
    tabs.figure = <FigureTab selection={selection} />;
  }
  // The Image tab shows when each selected component has one of its sections.
  if (
    selection.components.every(({ kind }) =>
      (['iconVisible', 'imageSource', 'imagePosition'] as const).some((name) =>
        hasFormat(kind, name),
      ),
    )
  ) {
    tabs.image = (
      <ImageTab
        selection={selection}
        specializationImage={(conceptId) =>
          content.concepts.find((each) => each.id === conceptId)?.specializationImage
        }
      />
    );
  }
  return tabs;
}
