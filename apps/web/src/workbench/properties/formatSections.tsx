// The Appearance tab of diagram components, editable (iteration 13), rebuilt after Archi's property
// sections in their order (archi-master/com.archimatetool.editor/src/com/archimatetool/editor/
// propertysections/, plugin.xml): FillColorSection with its GradientComposite, FillOpacitySection,
// BorderColorSection, LineSection (LineColorComposite with "Derive from fill colour" and
// LineWidthComposite), LineSection2 (the line's OpacityComposite and LineStyleComposite),
// GroupBorderTypeSection and NoteBorderTypeSection, IconColorSection, TextAlignmentSection with the
// text position, FontSection with the font colour, and JunctionConnectionArrowsSection; for
// connections DiagramConnectionLabelSection, DiagramConnectionLabelPositionSection (position and
// offset), and DiagramConnectionLineStyleSection (the line and the head and tail arrows of a plain
// connection). Each has the label of its command (diagram/commands/messages.properties).
//
// As Archi's sections (AbstractECorePropertySection, AbstractMultiControlSection): a control shows
// when every selected component has its format (`hasFormat` of core: the sections' filters and the
// UI providers' exposed features), shows the value of the first, and applies an edit to every
// selected component as one command, a compound of `setFormat` operations. The values that Archi
// stores as nothing come from core: "Default" is no colour, a font equal to the default view font is
// no font (FontCompoundCommand), and so is the font colour black.

import type { Operation } from '@webarchi/app-api-client';
import {
  DEFAULT_VIEW_FONT,
  colourClassOf,
  fontDataString,
  hasFormat,
  isDefaultViewFont,
  isFormattedConnection,
  parseFontData,
  readFormat,
  type ComponentKind,
  type FormatName,
  type Formats,
} from '@webarchi/core';
import {
  defaultFillColour,
  defaultLineColour,
  lineConnectionType,
  lineConnectionTypeValue,
  type LineConnectionType,
} from '@webarchi/notation';
import type { TFunction } from 'i18next';
import { Fragment, useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { FontDialog } from '../../dialog/FontDialog.tsx';
import { useEditing } from '../../editing/EditingContext.tsx';
import {
  CheckControl,
  ChoiceControl,
  ColourControl,
  FontControl,
  OpacityControl,
  ToggleControl,
} from './formatControls.tsx';

type Fields = Readonly<Record<string, unknown>>;

/** A selected diagram component with what it is, for its formats. */
export interface FormattedComponent {
  readonly id: string;
  readonly component: Fields;
  readonly kind: ComponentKind;
}

/**
 * The selected components of one view, the shown one first, with the versions of the view's read,
 * which an edit expects.
 */
export interface FormatSelection {
  readonly components: readonly FormattedComponent[];
  readonly versions: Readonly<Record<string, string>>;
  /** The view of the components. */
  readonly viewId: string;
}

type SetFormat = Extract<Operation, { type: 'setFormat' }>;
/** One operation of a compound. */
type SingleOperation = Extract<Operation, { type: 'compound' }>['operations'][number];

/**
 * Applies formats to every selected component that has them, under the command's label: one
 * `setFormat`, or a compound of them for several components. An edit of a draft (a typed number, a
 * font dialog) passes the versions that its controls showed when it began, so that a change by
 * someone else read meanwhile conflicts rather than being overwritten (`useFormatDraft`).
 */
export function useFormatEdit(selection: FormatSelection): (
  label: string,
  formats: Formats,
  versions?: FormatSelection['versions'],
  /** Operations that come first in the same edit, such as the addImage of a new image. */
  first?: readonly SingleOperation[],
) => void {
  const { run } = useEditing();
  return useCallback(
    (
      label: string,
      formats: Formats,
      versions = selection.versions,
      first: readonly SingleOperation[] = [],
    ) => {
      const names = Object.keys(formats) as FormatName[];
      const operations = selection.components.flatMap(({ id, kind }): SetFormat[] => {
        const own = Object.fromEntries(
          names.filter((name) => hasFormat(kind, name)).map((name) => [name, formats[name]]),
        );
        return Object.keys(own).length === 0
          ? []
          : [
              {
                type: 'setFormat',
                target: { kind: 'component', id },
                formats: own,
                expected: versions[id] ?? '',
              },
            ];
      });
      const all = [...first, ...operations];
      const [only] = all;
      if (operations.length === 0) {
        return;
      }
      if (all.length === 1 && only !== undefined) {
        void run(label, only);
      } else {
        void run(label, { type: 'compound', operations: all });
      }
    },
    [selection, run],
  );
}

/**
 * The versions of the selection when a draft began: `start` takes them, as a typed number's first
 * key or the opening of the font dialog does, and `versions` gives them to the edit.
 */
export function useFormatDraft(selection: FormatSelection): {
  readonly start: () => void;
  readonly versions: () => FormatSelection['versions'];
} {
  const startedAt = useRef(selection.versions);
  const latest = useRef(selection.versions);
  latest.current = selection.versions;
  return useMemo(
    () => ({
      start: () => {
        startedAt.current = latest.current;
      },
      versions: () => startedAt.current,
    }),
    [],
  );
}

/** Whether every selected component has a format: its control shows only then. */
export function everyHas(selection: FormatSelection, name: FormatName): boolean {
  return selection.components.every(({ kind }) => hasFormat(kind, name));
}

/** The font as Archi's font button shows it: its name, height, and style. */
export function fontText(font: string | null): string {
  const data = parseFontData(font ?? undefined) ?? DEFAULT_VIEW_FONT;
  return [data.name, String(data.height), data.bold ? 'Bold' : '', data.italic ? 'Italic' : '']
    .filter((part) => part !== '')
    .join(' ');
}

const numbered = (t: TFunction, key: string, values: readonly number[]) =>
  values.map((value) => ({
    value,
    label: (t as unknown as (key: string) => string)(
      `properties.component.${key}.${String(value)}`,
    ),
  }));

/** The formats of objects in the order of Archi's Appearance tab (plugin.xml). */
const OBJECT_ORDER: readonly FormatName[] = [
  'fillColor',
  'gradient',
  'alpha',
  'borderColor',
  'lineColor',
  'lineWidth',
  'lineAlpha',
  'lineStyle',
  'borderType',
  'iconColor',
  'textAlignment',
  'textPosition',
  'font',
  'fontColor',
  'hideJunctionArrows',
];

/**
 * The formats of connections in the order of Archi's Appearance tab of a relationship
 * (properties_relation_appearance): Show Label, Label Position, Label Offset, the line style of a
 * plain connection, Line Colour, Line Width, Text Alignment, Font, and Font Colour.
 */
const CONNECTION_ORDER: readonly FormatName[] = [
  'nameVisible',
  'textPosition',
  'textRelativePosition',
  'connectionStyle',
  'lineColor',
  'lineWidth',
  'textAlignment',
  'font',
  'fontColor',
];

/**
 * Whether a control shows for the selection: every selected component has its format, and for the
 * text position, which is an object's text position and a connection's label position, all of them
 * are objects or all connections (TextAlignmentSection shows the position only for ITextPosition).
 */
function shows(selection: FormatSelection, name: FormatName): boolean {
  if (!everyHas(selection, name)) {
    return false;
  }
  // The borders of notes and of groups are sections of their own (NoteBorderTypeSection,
  // GroupBorderTypeSection) with other choices, so a selection of both shows neither.
  if (name === 'borderType') {
    const [first] = selection.components;
    return selection.components.every(({ kind }) => kind.eClass === first?.kind.eClass);
  }
  if (name !== 'textPosition') {
    return true;
  }
  const connections = selection.components.filter(({ kind }) => isFormattedConnection(kind));
  return connections.length === 0 || connections.length === selection.components.length;
}

const ARROWS = ['none', 'fill', 'hollow', 'line'] as const;

/**
 * The Appearance tab of the selected components: the sections of Archi's Appearance tab, in the
 * order of objects or of connections, as the shown component is one or the other.
 */
export function Appearance({ selection }: { selection: FormatSelection }) {
  const { t } = useTranslation();
  const edit = useFormatEdit(selection);
  // A typed opacity and the font dialog apply at the versions shown when they began.
  const draft = useFormatDraft(selection);
  const [fontOpen, setFontOpen] = useState(false);
  const [first] = selection.components;
  if (first === undefined) {
    return null;
  }
  const value = <Name extends FormatName>(name: Name) =>
    readFormat(first.component, first.kind, name);
  const has = (name: FormatName) => shows(selection, name);
  // The keys of the texts are built from their names.
  const translate = t as unknown as (key: string) => string;
  const c = (key: string) => translate(`properties.component.${key}`);
  const label = (key: string) => translate(`editing.labels.${key}`);
  const connection = isFormattedConnection(first.kind);
  const derives = has('deriveElementLineColor') && value('deriveElementLineColor') === true;
  const font = value('font');
  const fontColour = value('fontColor');
  const lineType = lineConnectionType(value('connectionStyle') ?? 0);
  const setLineType = (change: Partial<LineConnectionType>) => {
    // The new value is the line and both arrows of the shown connection with the one changed,
    // for every selected connection (DiagramConnectionLineStyleSection).
    edit(label('connectionLineType'), {
      connectionStyle: lineConnectionTypeValue({ ...lineType, ...change }),
    });
  };
  const arrows = ARROWS.map((arrow) => ({
    value: ARROWS.indexOf(arrow),
    label: c(`arrows.${arrow}`),
  }));

  const controls: Partial<Record<FormatName, ReactNode>> = {
    fillColor: (
      <ColourControl
        key="fillColor"
        label={c('fillColour')}
        value={value('fillColor')}
        shown={defaultFillColour(colourClassOf(first.kind))}
        onColour={(colour) => {
          edit(label('fillColour'), { fillColor: colour });
        }}
      />
    ),
    gradient: (
      <ChoiceControl
        key="gradient"
        label={c('gradient')}
        value={value('gradient') ?? -1}
        options={numbered(t, 'gradients', [-1, 0, 1, 2, 3])}
        onValue={(gradient) => {
          edit(label('gradient'), { gradient });
        }}
      />
    ),
    alpha: (
      <OpacityControl
        key="alpha"
        label={c('fillOpacity')}
        value={value('alpha') ?? 255}
        onDraft={draft.start}
        onValue={(alpha) => {
          edit(label('opacity'), { alpha }, draft.versions());
        }}
      />
    ),
    borderColor: (
      <ColourControl
        key="borderColor"
        label={c('borderColour')}
        value={value('borderColor')}
        shown={undefined}
        defaultItem={false}
        extra={[
          {
            kind: 'action',
            id: 'none',
            label: c('noBorder'),
            checked: value('borderColor') === null,
          },
        ]}
        onColour={(colour) => {
          edit(label('borderColour'), { borderColor: colour });
        }}
        onExtra={() => {
          // "None" unchecked gives the border its default, black (BorderColorSection).
          edit(label('borderColour'), {
            borderColor: value('borderColor') === null ? '#000000' : null,
          });
        }}
      />
    ),
    lineColor: (
      <ColourControl
        key="lineColor"
        label={c('lineColour')}
        value={derives ? null : value('lineColor')}
        // A derived line colour shows a blank swatch, and the button is disabled.
        shown={derives ? undefined : defaultLineColour(colourClassOf(first.kind))}
        disabled={derives}
        {...(derives ? { text: c('derived') } : {})}
        extra={
          has('deriveElementLineColor')
            ? [{ kind: 'action', id: 'derive', label: c('deriveFromFill'), checked: derives }]
            : []
        }
        onColour={(colour) => {
          edit(label('lineColour'), { lineColor: colour });
        }}
        onExtra={() => {
          edit(label('deriveLineColour'), { deriveElementLineColor: !derives });
        }}
      />
    ),
    lineWidth: (
      <ChoiceControl
        key="lineWidth"
        label={c('lineWidth')}
        value={Math.min(3, Math.max(1, value('lineWidth') ?? 1))}
        options={numbered(t, 'lineWidths', [1, 2, 3])}
        onValue={(lineWidth) => {
          edit(label('lineWidth'), { lineWidth });
        }}
      />
    ),
    lineAlpha: (
      <OpacityControl
        key="lineAlpha"
        label={c('lineOpacity')}
        value={value('lineAlpha') ?? 255}
        onDraft={draft.start}
        onValue={(lineAlpha) => {
          edit(label('opacity'), { lineAlpha }, draft.versions());
        }}
      />
    ),
    lineStyle: (
      <ChoiceControl
        key="lineStyle"
        label={c('lineStyle')}
        value={value('lineStyle') ?? 0}
        options={numbered(t, 'lineStyles', [0, 1, 2, 3])}
        onValue={(lineStyle) => {
          edit(label('lineStyle'), { lineStyle });
        }}
      />
    ),
    borderType: (
      <ChoiceControl
        key="borderType"
        label={c('borderType')}
        value={value('borderType') ?? 0}
        options={
          first.kind.eClass === 'DiagramModelNote'
            ? numbered(t, 'noteBorders', [0, 1, 2])
            : numbered(t, 'groupBorders', [0, 1])
        }
        onValue={(borderType) => {
          edit(label('borderType'), { borderType });
        }}
      />
    ),
    iconColor: (
      <ColourControl
        key="iconColor"
        label={c('iconColour')}
        value={value('iconColor')}
        shown="#000000"
        onColour={(colour) => {
          edit(label('iconColour'), { iconColor: colour });
        }}
      />
    ),
    textAlignment: (
      <ToggleControl
        key="textAlignment"
        label={c('textAlignment')}
        value={value('textAlignment') ?? 2}
        options={numbered(t, 'alignments', [1, 2, 4])}
        onValue={(textAlignment) => {
          edit(label('textAlignment'), { textAlignment });
        }}
      />
    ),
    textPosition: connection ? (
      <ChoiceControl
        key="textPosition"
        label={c('labelPosition')}
        value={value('textPosition') ?? 1}
        options={numbered(t, 'labelPositions', [0, 1, 2])}
        onValue={(textPosition) => {
          edit(label('connectionTextPosition'), { textPosition });
        }}
      />
    ) : (
      <ToggleControl
        key="textPosition"
        label={c('textPosition')}
        value={value('textPosition') ?? 0}
        options={numbered(t, 'textPositions', [0, 1, 2])}
        onValue={(textPosition) => {
          edit(label('textPosition'), { textPosition });
        }}
      />
    ),
    font: (
      <FontControl
        key="font"
        label={c('font')}
        text={fontText(font)}
        isDefault={font === null}
        onOpen={() => {
          draft.start();
          setFontOpen(true);
        }}
        onDefault={() => {
          edit(label('font'), { font: null });
        }}
      />
    ),
    fontColor: (
      <ColourControl
        key="fontColor"
        label={c('fontColour')}
        value={fontColour}
        shown="#000000"
        onColour={(colour) => {
          edit(label('font'), { fontColor: colour });
        }}
      />
    ),
    nameVisible: (
      <CheckControl
        key="nameVisible"
        label={c('showLabel')}
        checked={value('nameVisible') ?? true}
        onChecked={(nameVisible) => {
          edit(label('showLabel'), { nameVisible });
        }}
      />
    ),
    textRelativePosition: (
      <ChoiceControl
        key="textRelativePosition"
        label={c('labelOffset')}
        value={value('textRelativePosition') ?? 2}
        options={numbered(t, 'labelOffsets', [2, 1, 4, 16, 8, 17, 9, 20, 12])}
        // The offset applies to a label in the middle only (DiagramConnectionLabelPositionComposite).
        disabled={(value('textPosition') ?? 1) !== 1}
        onValue={(textRelativePosition) => {
          edit(label('connectionTextAnchor'), { textRelativePosition });
        }}
      />
    ),
    connectionStyle: (
      <Fragment key="connectionStyle">
        <ChoiceControl
          label={c('lineStyle')}
          value={['solid', 'dashed', 'dotted'].indexOf(lineType.lineStyle)}
          options={(['solid', 'dashed', 'dotted'] as const).map((style, index) => ({
            value: index,
            label: c(`connectionLineStyles.${style}`),
          }))}
          onValue={(index) => {
            setLineType({ lineStyle: (['solid', 'dashed', 'dotted'] as const)[index] ?? 'solid' });
          }}
        />
        <ChoiceControl
          label={c('headArrow')}
          value={ARROWS.indexOf(lineType.target)}
          options={arrows}
          onValue={(index) => {
            setLineType({ target: ARROWS[index] ?? 'none' });
          }}
        />
        <ChoiceControl
          label={c('tailArrow')}
          value={ARROWS.indexOf(lineType.source)}
          options={arrows}
          onValue={(index) => {
            setLineType({ source: ARROWS[index] ?? 'none' });
          }}
        />
      </Fragment>
    ),
    hideJunctionArrows: (
      <CheckControl
        key="hideJunctionArrows"
        label={c('hideArrowheads')}
        checked={value('hideJunctionArrows') ?? false}
        onChecked={(hideJunctionArrows) => {
          edit(label('junctionArrows'), { hideJunctionArrows });
        }}
      />
    ),
  };
  const order = connection ? CONNECTION_ORDER : OBJECT_ORDER;
  return (
    <>
      {order.filter(has).map((name) => controls[name])}
      {fontOpen ? (
        <FontDialog
          font={{
            ...(parseFontData(font ?? undefined) ?? DEFAULT_VIEW_FONT),
            colour: fontColour ?? '#000000',
          }}
          onCancel={() => {
            setFontOpen(false);
          }}
          onChoose={(chosen) => {
            setFontOpen(false);
            // FontCompoundCommand: the default view font and black are stored as nothing.
            const data = {
              name: chosen.name,
              height: chosen.height,
              bold: chosen.bold,
              italic: chosen.italic,
            };
            edit(
              label('font'),
              {
                ...(has('font')
                  ? { font: isDefaultViewFont(data) ? null : fontDataString(data) }
                  : {}),
                ...(has('fontColor')
                  ? { fontColor: chosen.colour === '#000000' ? null : chosen.colour }
                  : {}),
              },
              draft.versions(),
            );
          }}
        />
      ) : null}
    </>
  );
}
