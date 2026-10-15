// The properties of a diagram component, rebuilt after Archi's property sections of a selected figure (archi-master/com.archimatetool.editor/plugin.xml and propertysections/), with
// their texts:
// - Main: the name and documentation of a group (GroupSection) or a plain connection
//   (DiagramConnectionNameDocumentationSection), the content of a note (TextContentSection), the
//   view of a reference, and the image of an image object (DiagramModelImageSection);
// - Appearance: FillColorSection, FillOpacitySection, GradientSection, LineSection (line colour,
//   derived or not, and line opacity), LineSection2 (line width and style), IconColorSection,
//   FontSection, TextAlignmentSection with the text position, GroupBorderTypeSection,
//   NoteBorderTypeSection, BorderColorSection, and for connections DiagramConnectionLabelSection,
//   DiagramConnectionLabelPositionComposite, and DiagramConnectionLineStyleSection;
//   JunctionConnectionArrowsSection for a junction;
// - Label: LabelRendererSection; Figure: DiagramFigureTypeSection; Image: IconSection,
//   ImageSourceSection, and IconVisibleSection.
// Each tab shows only for the components that its sections' filters accept. The Appearance tab of an
// object is editable (formatSections.tsx, iteration 13); the others are read-only until their
// workset of iteration 13.

import type { Operation, ViewContent } from '@webarchi/app-api-client';
import { componentKindOf, isFormattedObject } from '@webarchi/core';
import {
  derivesLineColour,
  lineConnectionType,
  parseFont,
  resolveStyle,
  type StyledObject,
} from '@webarchi/notation';
import type { TFunction } from 'i18next';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { useEditing } from '../../editing/EditingContext.tsx';
import styles from './PropertiesPanel.module.css';
import { ObjectAppearance, type FormatSelection } from './formatSections.tsx';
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

const isConnection = (component: Fields) =>
  component.eClass === 'DiagramModelArchimateConnection' ||
  component.eClass === 'DiagramModelConnection';

/** A colour as Archi's colour buttons show it: its swatch and value, or "Default". */
function ColourValue({
  label,
  value,
  shown,
}: {
  label: string;
  value: string;
  shown?: string | undefined;
}) {
  const { t } = useTranslation();
  const colour = value === '' ? shown : value;
  return (
    <Field label={label}>
      <span className={styles.colour}>
        {colour === undefined ? null : (
          <span className={styles.swatch} style={{ backgroundColor: colour }} aria-hidden="true" />
        )}
        <input
          className={styles.input}
          readOnly
          aria-label={label}
          value={value === '' ? t('properties.component.default') : value}
        />
      </span>
    </Field>
  );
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
  const style = resolveStyle(component as unknown as StyledObject, concept?.type);
  const connection = isConnection(component);
  const junction = concept?.type === 'Junction';
  const iconic =
    [
      'DiagramModelArchimateObject',
      'DiagramModelGroup',
      'DiagramModelNote',
      'DiagramModelReference',
    ].includes(eClass) && !junction;
  const font = textOf(component, 'font');
  const parsed = parseFont(font);
  const fontText =
    font === ''
      ? c('default')
      : [
          parsed.family,
          String(parsed.size),
          parsed.bold ? 'Bold' : '',
          parsed.italic ? 'Italic' : '',
        ]
          .filter((part) => part !== '')
          .join(' ');
  const choice = (key: string, value: number | undefined, fallback: number) =>
    c(`${key}.${String(value ?? fallback)}`);
  const lineWidth = numberOf(component, 'lineWidth') ?? 1;

  const appearance: ReactNode[] = [];
  if (!connection && eClass !== 'DiagramModelImage') {
    appearance.push(
      <ColourValue
        key="fill"
        label={c('fillColour')}
        value={textOf(component, 'fillColor')}
        shown={style.fillColour}
      />,
    );
  }
  if (!connection) {
    appearance.push(
      <TextValue
        key="alpha"
        label={c('fillOpacity')}
        value={String(numberOf(component, 'alpha') ?? 255)}
      />,
    );
  }
  if (!connection && eClass !== 'DiagramModelImage' && !junction) {
    appearance.push(
      <TextValue
        key="gradient"
        label={c('gradient')}
        value={c(`gradients.${String(Number(featureOf(component, 'gradient') ?? -1))}`)}
      />,
    );
  }
  if (eClass === 'DiagramModelImage') {
    appearance.push(
      <TextValue
        key="border"
        label={c('borderColour')}
        value={textOf(component, 'borderColor') || c('none')}
      />,
    );
  } else {
    const derived = !connection && derivesLineColour(component as unknown as StyledObject);
    appearance.push(
      derived ? (
        <TextValue key="line" label={c('lineColour')} value={c('derived')} />
      ) : (
        <ColourValue
          key="line"
          label={c('lineColour')}
          value={textOf(component, 'lineColor')}
          shown={connection ? undefined : style.lineColour}
        />
      ),
    );
  }
  if (!connection) {
    appearance.push(
      <TextValue
        key="lineAlpha"
        label={c('lineOpacity')}
        value={featureOf(component, 'lineAlpha') ?? '255'}
      />,
    );
  }
  appearance.push(
    <TextValue
      key="lineWidth"
      label={c('lineWidth')}
      value={c(`lineWidths.${String(Math.min(3, Math.max(1, lineWidth)))}`)}
    />,
  );
  if (!connection && !junction) {
    appearance.push(
      <TextValue
        key="lineStyle"
        label={c('lineStyle')}
        value={c(`lineStyles.${String(style.lineStyle)}`)}
      />,
    );
  }
  if (eClass === 'DiagramModelArchimateObject' && !junction) {
    appearance.push(
      <ColourValue
        key="icon"
        label={c('iconColour')}
        value={featureOf(component, 'iconColor') ?? ''}
        shown={style.iconColour}
      />,
    );
  }
  if (eClass !== 'DiagramModelImage' && !junction) {
    appearance.push(
      <TextValue key="font" label={c('font')} value={fontText} />,
      <ColourValue
        key="fontColour"
        label={c('fontColour')}
        value={textOf(component, 'fontColor')}
        shown={style.fontColour}
      />,
      <TextValue
        key="alignment"
        label={c('textAlignment')}
        value={choice('alignments', numberOf(component, 'textAlignment'), 2)}
      />,
    );
    appearance.push(
      connection ? (
        <TextValue
          key="position"
          label={c('labelPosition')}
          value={choice('labelPositions', numberOf(component, 'textPosition'), 1)}
        />
      ) : (
        <TextValue
          key="position"
          label={c('textPosition')}
          value={choice('textPositions', numberOf(component, 'textPosition'), 0)}
        />
      ),
    );
  }
  if (eClass === 'DiagramModelGroup') {
    appearance.push(
      <TextValue
        key="groupBorder"
        label={c('borderType')}
        value={choice('groupBorders', numberOf(component, 'borderType'), 0)}
      />,
    );
  }
  if (eClass === 'DiagramModelNote') {
    appearance.push(
      <TextValue
        key="noteBorder"
        label={c('borderType')}
        value={choice('noteBorders', numberOf(component, 'borderType'), 0)}
      />,
    );
  }
  if (connection) {
    appearance.push(
      <TextValue
        key="showLabel"
        label={c('showLabel')}
        value={featureOf(component, 'nameVisible') === 'false' ? c('no') : c('yes')}
      />,
    );
  }
  if (eClass === 'DiagramModelConnection') {
    const { lineStyle, source, target } = lineConnectionType(numberOf(component, 'type') ?? 0);
    appearance.push(
      <TextValue
        key="connectionStyle"
        label={c('lineStyle')}
        value={c(`connectionLineStyles.${lineStyle}`)}
      />,
      <TextValue key="head" label={c('headArrow')} value={c(`arrows.${target}`)} />,
      <TextValue key="tail" label={c('tailArrow')} value={c(`arrows.${source}`)} />,
    );
  }
  if (junction) {
    appearance.push(
      <TextValue
        key="junctionArrows"
        label={c('hideArrowheads')}
        value={featureOf(component, 'hideJunctionArrows') === 'true' ? c('yes') : c('no')}
      />,
    );
  }

  const firstKind = selection.components[0]?.kind;
  const tabs: Partial<Record<ComponentTab, ReactNode>> = {
    appearance:
      firstKind !== undefined && isFormattedObject(firstKind) ? (
        <ObjectAppearance selection={selection} />
      ) : (
        <>{appearance}</>
      ),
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
