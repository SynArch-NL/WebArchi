// The Appearance tab of diagram objects, editable (iteration 13), rebuilt after Archi's property
// sections in their order (archi-master/com.archimatetool.editor/src/com/archimatetool/editor/
// propertysections/, plugin.xml): FillColorSection with its GradientComposite, FillOpacitySection,
// BorderColorSection, LineSection (LineColorComposite with "Derive from fill colour" and
// LineWidthComposite), LineSection2 (the line's OpacityComposite and LineStyleComposite),
// GroupBorderTypeSection and NoteBorderTypeSection, IconColorSection, TextAlignmentSection with the
// text position, and FontSection with the font colour, each with the label of its command
// (diagram/commands/messages.properties).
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
  parseFontData,
  readFormat,
  type ComponentKind,
  type FormatName,
  type Formats,
} from '@webarchi/core';
import { defaultFillColour, defaultLineColour } from '@webarchi/notation';
import type { TFunction } from 'i18next';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { FontDialog } from '../../dialog/FontDialog.tsx';
import { useEditing } from '../../editing/EditingContext.tsx';
import {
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
}

type SetFormat = Extract<Operation, { type: 'setFormat' }>;

/**
 * Applies formats to every selected component that has them, under the command's label: one
 * `setFormat`, or a compound of them for several components.
 */
export function useFormatEdit(
  selection: FormatSelection,
): (label: string, formats: Formats) => void {
  const { run } = useEditing();
  return useCallback(
    (label: string, formats: Formats) => {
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
                expected: selection.versions[id] ?? '',
              },
            ];
      });
      const [only] = operations;
      if (operations.length === 1 && only !== undefined) {
        void run(label, only);
      } else if (operations.length > 1) {
        void run(label, { type: 'compound', operations });
      }
    },
    [selection, run],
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

/** The Appearance tab of the selected objects: the sections of Archi's Appearance tab, in order. */
export function ObjectAppearance({ selection }: { selection: FormatSelection }) {
  const { t } = useTranslation();
  const edit = useFormatEdit(selection);
  const [fontOpen, setFontOpen] = useState(false);
  const [first] = selection.components;
  if (first === undefined) {
    return null;
  }
  const value = <Name extends FormatName>(name: Name) =>
    readFormat(first.component, first.kind, name);
  const has = (name: FormatName) => everyHas(selection, name);
  // The keys of the texts are built from their names.
  const translate = t as unknown as (key: string) => string;
  const c = (key: string) => translate(`properties.component.${key}`);
  const label = (key: string) => translate(`editing.labels.${key}`);
  const fill = value('fillColor');
  const derives = has('deriveElementLineColor') && value('deriveElementLineColor') === true;
  const font = value('font');
  const fontColour = value('fontColor');
  return (
    <>
      {has('fillColor') ? (
        <ColourControl
          label={c('fillColour')}
          value={fill}
          shown={defaultFillColour(colourClassOf(first.kind))}
          onColour={(colour) => {
            edit(label('fillColour'), { fillColor: colour });
          }}
        />
      ) : null}
      {has('gradient') ? (
        <ChoiceControl
          label={c('gradient')}
          value={value('gradient') ?? -1}
          options={numbered(t, 'gradients', [-1, 0, 1, 2, 3])}
          onValue={(gradient) => {
            edit(label('gradient'), { gradient });
          }}
        />
      ) : null}
      {has('alpha') ? (
        <OpacityControl
          label={c('fillOpacity')}
          value={value('alpha') ?? 255}
          onValue={(alpha) => {
            edit(label('opacity'), { alpha });
          }}
        />
      ) : null}
      {has('borderColor') ? (
        <ColourControl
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
      ) : null}
      {has('lineColor') ? (
        <ColourControl
          label={c('lineColour')}
          value={derives ? null : value('lineColor')}
          // A derived line colour shows a blank swatch, and the button is disabled.
          shown={derives ? undefined : defaultLineColour(colourClassOf(first.kind))}
          disabled={derives}
          {...(derives ? { text: c('derived') } : {})}
          extra={
            has('deriveElementLineColor')
              ? [
                  {
                    kind: 'action',
                    id: 'derive',
                    label: c('deriveFromFill'),
                    checked: derives,
                  },
                ]
              : []
          }
          onColour={(colour) => {
            edit(label('lineColour'), { lineColor: colour });
          }}
          onExtra={() => {
            edit(label('deriveLineColour'), { deriveElementLineColor: !derives });
          }}
        />
      ) : null}
      {has('lineWidth') ? (
        <ChoiceControl
          label={c('lineWidth')}
          value={Math.min(3, Math.max(1, value('lineWidth') ?? 1))}
          options={numbered(t, 'lineWidths', [1, 2, 3])}
          onValue={(lineWidth) => {
            edit(label('lineWidth'), { lineWidth });
          }}
        />
      ) : null}
      {has('lineAlpha') ? (
        <OpacityControl
          label={c('lineOpacity')}
          value={value('lineAlpha') ?? 255}
          onValue={(lineAlpha) => {
            edit(label('opacity'), { lineAlpha });
          }}
        />
      ) : null}
      {has('lineStyle') ? (
        <ChoiceControl
          label={c('lineStyle')}
          value={value('lineStyle') ?? 0}
          options={numbered(t, 'lineStyles', [0, 1, 2, 3])}
          onValue={(lineStyle) => {
            edit(label('lineStyle'), { lineStyle });
          }}
        />
      ) : null}
      {has('borderType') ? (
        <ChoiceControl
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
      ) : null}
      {has('iconColor') ? (
        <ColourControl
          label={c('iconColour')}
          value={value('iconColor')}
          shown="#000000"
          onColour={(colour) => {
            edit(label('iconColour'), { iconColor: colour });
          }}
        />
      ) : null}
      {has('textAlignment') ? (
        <ToggleControl
          label={c('textAlignment')}
          value={value('textAlignment') ?? 2}
          options={numbered(t, 'alignments', [1, 2, 4])}
          onValue={(textAlignment) => {
            edit(label('textAlignment'), { textAlignment });
          }}
        />
      ) : null}
      {has('textPosition') ? (
        <ToggleControl
          label={c('textPosition')}
          value={value('textPosition') ?? 0}
          options={numbered(t, 'textPositions', [0, 1, 2])}
          onValue={(textPosition) => {
            edit(label('textPosition'), { textPosition });
          }}
        />
      ) : null}
      {has('font') ? (
        <FontControl
          label={c('font')}
          text={fontText(font)}
          isDefault={font === null}
          onOpen={() => {
            setFontOpen(true);
          }}
          onDefault={() => {
            edit(label('font'), { font: null });
          }}
        />
      ) : null}
      {has('fontColor') ? (
        <ColourControl
          label={c('fontColour')}
          value={fontColour}
          shown="#000000"
          onColour={(colour) => {
            edit(label('font'), { fontColor: colour });
          }}
        />
      ) : null}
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
            edit(label('font'), {
              ...(has('font')
                ? { font: isDefaultViewFont(data) ? null : fontDataString(data) }
                : {}),
              ...(has('fontColor')
                ? { fontColor: chosen.colour === '#000000' ? null : chosen.colour }
                : {}),
            });
          }}
        />
      ) : null}
    </>
  );
}
