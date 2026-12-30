// The controls of the selected components' style, for both shells (touch-shell-plan §2.7), rebuilt
// after Archi's property sections of a selected figure (archi-master/com.archimatetool.editor/src/
// com/archimatetool/editor/propertysections/, plugin.xml) as the classic shell's properties panel
// made them, and moved out of it without a change of behaviour: which control shows for the
// selection, in which order, with which value and choices, and the edit that each makes. Each shell
// draws them with its own controls.
// - Appearance, in the order of Archi's tab: FillColorSection with its GradientComposite,
//   FillOpacitySection, BorderColorSection, LineSection (LineColorComposite with "Derive from fill
//   colour" and LineWidthComposite), LineSection2 (the line's OpacityComposite and
//   LineStyleComposite), GroupBorderTypeSection and NoteBorderTypeSection, IconColorSection,
//   TextAlignmentSection with the text position, FontSection with the font colour, and
//   JunctionConnectionArrowsSection; for connections DiagramConnectionLabelSection,
//   DiagramConnectionLabelPositionSection (position and offset), and
//   DiagramConnectionLineStyleSection (the line and the head and tail arrows of a plain
//   connection). Each has the label of its command (diagram/commands/messages.properties).
// - Figure (DiagramFigureTypeSection): the element's two figures; nothing shows when the selection
//   mixes element classes.
// - Image, in the order of Archi's help: Show Icon (IconVisibleSection), the image's source
//   (ImageSourceSection), the image chosen from the model's images with a preview of the image that
//   the object shows (IconSection, ImageChooserSection), and its position (IconSection); an image
//   object's own image (DiagramModelImageSection).
// - Legend (LegendSection): the concepts and specializations that a legend lists, its sort method
//   and colour scheme, its rows per column, and its width offset, each edit with every option.
// - Label (LabelRendererSection): the label expression of every selected component.
// As Archi's sections (AbstractECorePropertySection, AbstractMultiControlSection): a control shows
// when every selected component has its format (`hasFormat` of core: the sections' filters and the
// UI providers' exposed features), shows the value of the first, and applies an edit to every
// selected component as one command, a compound of `setFormat` operations. The values that Archi
// stores as nothing come from core: "Default" is no colour, a font equal to the default view font is
// no font (FontCompoundCommand), and so is the font colour black.
// The choice of a figure, an alignment, or an image that shows already is sent too, as it takes back an
// edit that is not read yet, or sets it on the selected components that have another, as in Archi
// (#570); the app-api finds when nothing changes.

import type { Operation } from '@webarchi/app-api-client';
import {
  DEFAULT_VIEW_FONT,
  LEGEND_ROWS_PER_COLUMN_MAX,
  LEGEND_ROWS_PER_COLUMN_MIN,
  LEGEND_WIDTH_OFFSET_MAX,
  LEGEND_WIDTH_OFFSET_MIN,
  colourClassOf,
  fontDataString,
  hasAlternateFigure,
  hasFormat,
  hasLabelExpression,
  isDefaultViewFont,
  isFormattedConnection,
  parseFontData,
  readFormat,
  type FontData,
  type FormatName,
  type Formats,
  type LegendOptions,
} from '@webarchi/core';
import {
  defaultFillColour,
  defaultLineColour,
  lineConnectionType,
  lineConnectionTypeValue,
  type LineConnectionType,
} from '@webarchi/notation';
import { together, type EditInTurn } from '@webarchi/editing';
import type { TFunction } from 'i18next';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { UPLOAD_LIMIT_MS } from '../api/queries.ts';
import { useEditingActions } from '../editing/EditingContext.tsx';
import { imageEdit, type ImageChoice } from '../editing/imageChoice.ts';
import {
  useFormatDraft,
  useFormatEdit,
  type FormatDraft,
  type FormatSelection,
  type FormattedComponent,
} from './componentEdits.ts';

/** A choice of a control, with its text. */
export interface StyleOption {
  readonly value: number;
  readonly label: string;
}

interface StyleBase {
  /**
   * The control's key: the format, or a part of it. Each shell keys what holds the controls by the
   * selection as the user made it, so that another one has controls of its own: one that shows a value
   * before the read that brings it, or holds one that is being typed, does not take it along (#305,
   * #571).
   */
  readonly id: string;
  /** The label of Archi's section, with its colon. */
  readonly label: string;
}

/**
 * A colour (ColorChooser): `value` is the stored colour, `null` for the default, which shows as
 * `shown`; without `shown` the swatch is blank.
 */
export interface ColourStyle extends StyleBase {
  readonly kind: 'colour';
  readonly value: string | null;
  readonly shown: string | undefined;
  readonly disabled: boolean;
  /** What the chooser says instead of the colour, such as that it derives from the fill. */
  readonly text: string | undefined;
  /** Whether the chooser offers "Default" (not for a border colour). */
  readonly defaultItem: boolean;
  /** The section's own items, after "Default", such as "Derive from fill colour" or "None". */
  readonly extra: readonly {
    readonly id: string;
    readonly label: string;
    readonly checked: boolean;
  }[];
  /** The selection that it shows, on which a choice begins. */
  readonly selection: FormatSelection;
  /** A colour chosen, with the selection as shown when its choice began; or `null` for "Default". */
  readonly onColour: (colour: string | null, shown?: FormatSelection) => void;
  readonly onExtra: (id: string) => void;
}

/** One choice of several: a list, or, for a few, toggle buttons side by side (`few`). */
export interface ChoiceStyle extends StyleBase {
  readonly kind: 'choice';
  readonly few: boolean;
  readonly value: number;
  readonly options: readonly StyleOption[];
  readonly disabled: boolean;
  readonly onValue: (value: number) => void;
}

/**
 * A whole number within bounds, such as an opacity from 0 to 255 in steps of 5; `onDraft` tells
 * that a new value began on the stored one, so that its edit takes the versions shown then.
 */
export interface NumberStyle extends StyleBase {
  readonly kind: 'number';
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly onDraft: () => void;
  readonly onValue: (value: number) => void;
}

/** A check box that applies at once. */
export interface CheckStyle extends StyleBase {
  readonly kind: 'check';
  readonly checked: boolean;
  readonly onChecked: (checked: boolean) => void;
}

/** A group of check boxes under one label, as a legend's concepts. */
export interface ChecksStyle extends StyleBase {
  readonly kind: 'checks';
  readonly items: readonly {
    readonly id: string;
    readonly label: string;
    readonly checked: boolean;
    readonly onChecked: (checked: boolean) => void;
  }[];
}

/** A font (FontChooser): its name and size, which open the font dialog, and "Default". */
export interface FontStyle extends StyleBase {
  readonly kind: 'font';
  /** The font as Archi's button shows it, such as "Arial 11 Bold". */
  readonly text: string;
  readonly isDefault: boolean;
  readonly onOpen: () => void;
  readonly onDefault: () => void;
}

/** The figures of an element class, of which one is chosen (DiagramFigureTypeSection). */
export interface FigureStyle extends StyleBase {
  readonly kind: 'figure';
  readonly elementClass: string;
  readonly value: number;
  readonly options: readonly StyleOption[];
  readonly onValue: (figure: number) => void;
}

/** An image chosen from the model's images, or removed (ImageChooserSection, IconSection). */
export interface ImageStyle extends StyleBase {
  readonly kind: 'image';
  /** The object's own image, or `null` for none. */
  readonly path: string | null;
  readonly disabled: boolean;
  /** The image that the object shows, for a preview; no preview without it. */
  readonly preview: { readonly shown: string | undefined } | undefined;
  readonly onImage: (choice: ImageChoice | null) => void;
}

export type StyleControl =
  | ColourStyle
  | ChoiceStyle
  | NumberStyle
  | CheckStyle
  | ChecksStyle
  | FontStyle
  | FigureStyle
  | ImageStyle;

/** The font dialog while it is open: the font shown, and the choice or cancel. */
export interface FontDialogState {
  readonly font: FontData & { readonly colour: string };
  readonly choose: (chosen: FontData & { readonly colour: string }) => void;
  readonly cancel: () => void;
}

/**
 * Which tabs of the style show for the selection, as their sections' filters say (plugin.xml): the
 * label expression for components that have one, but an image object or a junction; the figure
 * when every selected object has an alternate figure; the image when each has one of the Image
 * tab's sections; and an image object's own image.
 */
export function styleSections(selection: FormatSelection): {
  readonly label: boolean;
  readonly figure: boolean;
  readonly image: boolean;
  readonly imageObject: boolean;
} {
  const [first] = selection.components;
  const all = (test: (kind: FormattedComponent['kind']) => boolean) =>
    first !== undefined && selection.components.every(({ kind }) => test(kind));
  return {
    label:
      first?.kind.eClass !== 'DiagramModelImage' &&
      first?.kind.conceptType !== 'Junction' &&
      all(hasLabelExpression),
    figure: all(hasAlternateFigure),
    image: all((kind) =>
      (['iconVisible', 'imageSource', 'imagePosition'] as const).some((name) =>
        hasFormat(kind, name),
      ),
    ),
    imageObject: all((kind) => kind.eClass === 'DiagramModelImage'),
  };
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

/** A font with its colour, as the font dialog has them. */
const dialogFont = ({ font, fontColor }: Formats) => ({
  ...(parseFontData(font ?? undefined) ?? DEFAULT_VIEW_FONT),
  colour: (fontColor ?? '#000000').toLowerCase(),
});

/** The keys of the texts are built from their names. */
const translator = (t: TFunction) => t as unknown as (key: string) => string;

const numbered = (t: TFunction, key: string, values: readonly number[]): StyleOption[] =>
  values.map((value) => ({
    value,
    label: translator(t)(`properties.component.${key}.${String(value)}`),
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
const LINE_STYLES = ['solid', 'dashed', 'dotted'] as const;

/**
 * The Appearance of the selected components: the sections of Archi's Appearance tab, in the order
 * of objects or of connections, as the shown component is one or the other, with the font dialog
 * while it is open.
 */
export function useAppearanceStyle(selection: FormatSelection): {
  readonly controls: readonly StyleControl[];
  readonly fontDialog: FontDialogState | undefined;
} {
  const { t } = useTranslation();
  const edit = useFormatEdit(selection);
  // A typed opacity and the font dialog apply to what was shown when they began, each to its own.
  const fillOpacity = useFormatDraft(selection);
  const lineOpacity = useFormatDraft(selection);
  const fontDraft = useFormatDraft(selection);
  const [fontOpen, setFontOpen] = useState(false);
  const [first] = selection.components;
  if (first === undefined) {
    return { controls: [], fontDialog: undefined };
  }
  const value = <Name extends FormatName>(name: Name) =>
    readFormat(first.component, first.kind, name);
  const has = (name: FormatName) => shows(selection, name);
  const translate = translator(t);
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
    edit(label('connectionLineType'), ({ connectionStyle }) => ({
      connectionStyle: lineConnectionTypeValue({
        ...lineConnectionType(connectionStyle ?? 0),
        ...change,
      }),
    }));
  };
  const arrows = ARROWS.map((arrow) => ({
    value: ARROWS.indexOf(arrow),
    label: c(`arrows.${arrow}`),
  }));
  const colour = (
    id: 'fillColor' | 'borderColor' | 'lineColor' | 'iconColor' | 'fontColor',
    {
      command,
      ...options
    }: Pick<ColourStyle, 'label' | 'value' | 'shown'> &
      Partial<Pick<ColourStyle, 'disabled' | 'text' | 'defaultItem' | 'extra' | 'onExtra'>> & {
        /** Archi's label of the edit. */
        readonly command: string;
      },
  ): ColourStyle => ({
    kind: 'colour',
    id,
    disabled: false,
    text: undefined,
    defaultItem: true,
    extra: [],
    selection,
    onColour: (chosen, shown) => {
      edit(label(command), { [id]: chosen }, shown);
    },
    onExtra: () => undefined,
    ...options,
  });
  const choice = (
    id: string,
    options: Omit<ChoiceStyle, 'kind' | 'id' | 'few' | 'disabled'> &
      Partial<Pick<ChoiceStyle, 'few' | 'disabled'>>,
  ): ChoiceStyle => ({ kind: 'choice', id, few: false, disabled: false, ...options });
  const opacity = (
    id: 'alpha' | 'lineAlpha',
    labelText: string,
    draft: FormatDraft,
    formats: (value: number) => Formats,
  ): NumberStyle => ({
    kind: 'number',
    id,
    label: labelText,
    value: value(id) ?? 255,
    min: 0,
    max: 255,
    step: 5,
    onDraft: draft.start,
    onValue: (chosen) => {
      edit(label('opacity'), formats(chosen), draft.shown());
    },
  });

  const controls: Partial<Record<FormatName, readonly StyleControl[]>> = {
    fillColor: [
      colour('fillColor', {
        label: c('fillColour'),
        value: value('fillColor'),
        shown: defaultFillColour(colourClassOf(first.kind)),
        command: 'fillColour',
      }),
    ],
    gradient: [
      choice('gradient', {
        label: c('gradient'),
        value: value('gradient') ?? -1,
        options: numbered(t, 'gradients', [-1, 0, 1, 2, 3]),
        onValue: (gradient) => {
          edit(label('gradient'), { gradient });
        },
      }),
    ],
    alpha: [opacity('alpha', c('fillOpacity'), fillOpacity, (alpha) => ({ alpha }))],
    borderColor: [
      colour('borderColor', {
        label: c('borderColour'),
        value: value('borderColor'),
        shown: undefined,
        defaultItem: false,
        extra: [{ id: 'none', label: c('noBorder'), checked: value('borderColor') === null }],
        command: 'borderColour',
        onExtra: () => {
          // "None" unchecked gives the border its default, black (BorderColorSection).
          edit(label('borderColour'), {
            borderColor: value('borderColor') === null ? '#000000' : null,
          });
        },
      }),
    ],
    lineColor: [
      colour('lineColor', {
        label: c('lineColour'),
        value: derives ? null : value('lineColor'),
        // A derived line colour shows a blank swatch, and the chooser is disabled.
        shown: derives ? undefined : defaultLineColour(colourClassOf(first.kind)),
        disabled: derives,
        text: derives ? c('derived') : undefined,
        extra: has('deriveElementLineColor')
          ? [{ id: 'derive', label: c('deriveFromFill'), checked: derives }]
          : [],
        command: 'lineColour',
        onExtra: () => {
          edit(label('deriveLineColour'), { deriveElementLineColor: !derives });
        },
      }),
    ],
    lineWidth: [
      choice('lineWidth', {
        label: c('lineWidth'),
        value: Math.min(3, Math.max(1, value('lineWidth') ?? 1)),
        options: numbered(t, 'lineWidths', [1, 2, 3]),
        onValue: (lineWidth) => {
          edit(label('lineWidth'), { lineWidth });
        },
      }),
    ],
    lineAlpha: [
      opacity('lineAlpha', c('lineOpacity'), lineOpacity, (lineAlpha) => ({ lineAlpha })),
    ],
    lineStyle: [
      choice('lineStyle', {
        label: c('lineStyle'),
        value: value('lineStyle') ?? 0,
        options: numbered(t, 'lineStyles', [0, 1, 2, 3]),
        onValue: (lineStyle) => {
          edit(label('lineStyle'), { lineStyle });
        },
      }),
    ],
    borderType: [
      choice('borderType', {
        label: c('borderType'),
        value: value('borderType') ?? 0,
        options:
          first.kind.eClass === 'DiagramModelNote'
            ? numbered(t, 'noteBorders', [0, 1, 2])
            : numbered(t, 'groupBorders', [0, 1]),
        onValue: (borderType) => {
          edit(label('borderType'), { borderType });
        },
      }),
    ],
    iconColor: [
      colour('iconColor', {
        label: c('iconColour'),
        value: value('iconColor'),
        shown: '#000000',
        command: 'iconColour',
      }),
    ],
    textAlignment: [
      choice('textAlignment', {
        label: c('textAlignment'),
        few: true,
        value: value('textAlignment') ?? 2,
        options: numbered(t, 'alignments', [1, 2, 4]),
        onValue: (textAlignment) => {
          edit(label('textAlignment'), { textAlignment });
        },
      }),
    ],
    textPosition: [
      connection
        ? choice('textPosition', {
            label: c('labelPosition'),
            value: value('textPosition') ?? 1,
            options: numbered(t, 'labelPositions', [0, 1, 2]),
            onValue: (textPosition) => {
              edit(label('connectionTextPosition'), { textPosition });
            },
          })
        : choice('textPosition', {
            label: c('textPosition'),
            few: true,
            value: value('textPosition') ?? 0,
            options: numbered(t, 'textPositions', [0, 1, 2]),
            onValue: (textPosition) => {
              edit(label('textPosition'), { textPosition });
            },
          }),
    ],
    font: [
      {
        kind: 'font',
        id: 'font',
        label: c('font'),
        text: fontText(font),
        isDefault: font === null,
        onOpen: () => {
          fontDraft.start();
          setFontOpen(true);
        },
        onDefault: () => {
          edit(label('font'), { font: null });
        },
      },
    ],
    fontColor: [
      colour('fontColor', {
        label: c('fontColour'),
        value: fontColour,
        shown: '#000000',
        command: 'font',
      }),
    ],
    nameVisible: [
      {
        kind: 'check',
        id: 'nameVisible',
        label: c('showLabel'),
        checked: value('nameVisible') ?? true,
        onChecked: (nameVisible) => {
          edit(label('showLabel'), { nameVisible });
        },
      },
    ],
    textRelativePosition: [
      choice('textRelativePosition', {
        label: c('labelOffset'),
        value: value('textRelativePosition') ?? 2,
        options: numbered(t, 'labelOffsets', [2, 1, 4, 16, 8, 17, 9, 20, 12]),
        // The offset applies to a label in the middle only (DiagramConnectionLabelPositionComposite).
        disabled: (value('textPosition') ?? 1) !== 1,
        onValue: (textRelativePosition) => {
          edit(label('connectionTextAnchor'), { textRelativePosition });
        },
      }),
    ],
    connectionStyle: [
      choice('connectionStyle.line', {
        label: c('lineStyle'),
        value: LINE_STYLES.indexOf(lineType.lineStyle),
        options: LINE_STYLES.map((style, index) => ({
          value: index,
          label: c(`connectionLineStyles.${style}`),
        })),
        onValue: (index) => {
          setLineType({ lineStyle: LINE_STYLES[index] ?? 'solid' });
        },
      }),
      choice('connectionStyle.head', {
        label: c('headArrow'),
        value: ARROWS.indexOf(lineType.target),
        options: arrows,
        onValue: (index) => {
          setLineType({ target: ARROWS[index] ?? 'none' });
        },
      }),
      choice('connectionStyle.tail', {
        label: c('tailArrow'),
        value: ARROWS.indexOf(lineType.source),
        options: arrows,
        onValue: (index) => {
          setLineType({ source: ARROWS[index] ?? 'none' });
        },
      }),
    ],
    hideJunctionArrows: [
      {
        kind: 'check',
        id: 'hideJunctionArrows',
        label: c('hideArrowheads'),
        checked: value('hideJunctionArrows') ?? false,
        onChecked: (hideJunctionArrows) => {
          edit(label('junctionArrows'), { hideJunctionArrows });
        },
      },
    ],
  };
  const order = connection ? CONNECTION_ORDER : OBJECT_ORDER;
  /** The font as the dialog showed it when it opened. */
  const [opened = first] = fontDraft.shown().components;
  const openedFont = dialogFont({
    font: readFormat(opened.component, opened.kind, 'font') ?? null,
    fontColor: readFormat(opened.component, opened.kind, 'fontColor') ?? null,
  });
  return {
    controls: order.filter(has).flatMap((name) => controls[name] ?? []),
    fontDialog: fontOpen
      ? {
          font: openedFont,
          cancel: () => {
            setFontOpen(false);
          },
          choose: (chosen) => {
            setFontOpen(false);
            const changed = Object.fromEntries(
              Object.entries(chosen).filter(
                ([part, now]) => now !== openedFont[part as keyof typeof openedFont],
              ),
            );
            // FontCompoundCommand sets the font and its colour; the default view font and black are
            // stored as nothing.
            edit(
              label('font'),
              (now) => {
                const { colour: fontColor, ...data } = { ...dialogFont(now), ...changed };
                return {
                  ...(has('font')
                    ? { font: isDefaultViewFont(data) ? null : fontDataString(data) }
                    : {}),
                  ...(has('fontColor')
                    ? { fontColor: fontColor === '#000000' ? null : fontColor }
                    : {}),
                };
              },
              fontDraft.shown(),
            );
          },
        }
      : undefined,
  };
}

/** The Figure of the selected objects: the two figures of their element class, or nothing. */
export function useFigureStyle(selection: FormatSelection): FigureStyle | undefined {
  const { t } = useTranslation();
  const edit = useFormatEdit(selection);
  const [first] = selection.components;
  const elementClass = first?.kind.conceptType;
  if (
    first === undefined ||
    elementClass === undefined ||
    // DiagramFigureTypeSection hides the previews for objects of different element classes.
    !selection.components.every(({ kind }) => kind.conceptType === elementClass)
  ) {
    return undefined;
  }
  const chosen = readFormat(first.component, first.kind, 'figure') ?? 0;
  return {
    kind: 'figure',
    id: 'figure',
    label: t('properties.component.figureType'),
    elementClass,
    value: chosen,
    options: numbered(t, 'figureTypes', [0, 1]),
    onValue: (figure) => {
      edit(t('editing.labels.figureType'), { figure });
    },
  };
}

/**
 * The edit of the image of the selected objects: an image of the model, or a new one added in the
 * same edit (imageChoice.ts); a file that cannot be an image is reported, as a refused edit is.
 */
export function useImageEdit(selection: FormatSelection): (choice: ImageChoice | null) => void {
  const { t } = useTranslation();
  const { run, ask, dryRun } = useEditingActions();
  const edit = useFormatEdit(selection);
  return (choice) => {
    if (choice === null) {
      edit(t('editing.labels.clearImage'), { imagePath: null });
      return;
    }
    // It has its place from now on (#567): a file is read at once, and the dry run waits for its turn.
    const asked = ask(undefined, { changed: [], limitMs: UPLOAD_LIMIT_MS });
    const image = imageEdit((add) => dryRun(add, asked), choice);
    image.catch(() => undefined);
    const make: EditInTurn = async (_left, movedOn) => {
      const { path, add } = await image;
      // The controls show for objects that all have an image.
      const shows = selection.components.map(({ id }) => ({
        type: 'setFormat' as const,
        target: { kind: 'component' as const, id },
        formats: { imagePath: path },
        expected: selection.versions[id] ?? '',
      }));
      const operation = together(add === undefined ? shows : [add, ...shows]);
      return operation && movedOn(operation);
    };
    const label = t('editing.labels.setImage');
    void run(label, make, undefined, undefined, undefined, undefined, asked);
  };
}

/** The image of an image object (DiagramModelImageSection), chosen from the model's images. */
export function useImageObjectStyle(selection: FormatSelection): ImageStyle | undefined {
  const { t } = useTranslation();
  const editImage = useImageEdit(selection);
  const [first] = selection.components;
  if (first === undefined) {
    return undefined;
  }
  const path = first.component.imagePath;
  return {
    kind: 'image',
    id: 'imagePath',
    label: t('properties.image.image'),
    path: typeof path === 'string' && path !== '' ? path : null,
    disabled: false,
    preview: undefined,
    onImage: editImage,
  };
}

/**
 * The Image of the selected objects: Show Icon, the image's source, the image with its preview, and
 * its position, each when every selected object has it.
 */
export function useImageStyle(
  selection: FormatSelection,
  /** The image of the primary specialization of a concept, by the concept's ID. */
  specializationImage: (conceptId: string) => string | undefined,
): readonly StyleControl[] {
  const { t } = useTranslation();
  const edit = useFormatEdit(selection);
  const editImage = useImageEdit(selection);
  const [first] = selection.components;
  if (first === undefined) {
    return [];
  }
  const has = (name: FormatName) => everyHas(selection, name);
  const value = <Name extends FormatName>(name: Name) =>
    readFormat(first.component, first.kind, name);
  const translate = translator(t);
  const c = (key: string) => translate(`properties.component.${key}`);
  const i = (key: string) => translate(`properties.image.${key}`);
  const label = (key: string) => translate(`editing.labels.${key}`);
  const element = first.kind.eClass === 'DiagramModelArchimateObject';
  const ownImage = value('imagePath');
  // An element's image comes from its specialization unless its source is its own.
  const fromSpecialization = element && (value('imageSource') ?? 0) === 0;
  const conceptId = first.component.archimateElement;
  const shown = fromSpecialization
    ? typeof conceptId === 'string'
      ? specializationImage(conceptId)
      : undefined
    : (ownImage ?? undefined);
  const controls: StyleControl[] = [];
  if (has('iconVisible')) {
    controls.push({
      kind: 'choice',
      id: 'iconVisible',
      label: c('showIcon'),
      few: false,
      disabled: false,
      value: value('iconVisible') ?? 0,
      options: numbered(t, 'iconVisibility', [0, 1, 2]),
      onValue: (iconVisible) => {
        edit(label('showIcon'), { iconVisible });
      },
    });
  }
  if (has('imageSource')) {
    controls.push({
      kind: 'choice',
      id: 'imageSource',
      label: i('source'),
      few: false,
      disabled: false,
      value: value('imageSource') ?? 0,
      options: numbered(t, 'imageSources', [0, 1]),
      onValue: (imageSource) => {
        edit(label('imageSource'), { imageSource });
      },
    });
  }
  if (has('imagePath')) {
    controls.push({
      kind: 'image',
      id: 'imagePath',
      label: element ? i('customImage') : i('image'),
      path: ownImage,
      disabled: fromSpecialization,
      preview: { shown },
      onImage: editImage,
    });
  }
  if (has('imagePosition')) {
    controls.push({
      kind: 'choice',
      id: 'imagePosition',
      label: c('imagePosition'),
      few: false,
      disabled: false,
      value: value('imagePosition') ?? 2,
      options: numbered(t, 'imagePositions', [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]),
      onValue: (imagePosition) => {
        edit(label('imagePosition'), { imagePosition });
      },
    });
  }
  return controls;
}

/**
 * The Legend of the selected legends: as Archi's section, an edit takes every option from the
 * controls, which show the first legend's, and sets them on every selected legend under the
 * command's label ("Legend Elements" to "Legend Offset"), as one `setFormat` of the format `legend`.
 */
export function useLegendStyle(selection: FormatSelection): readonly StyleControl[] {
  const { t } = useTranslation();
  const translate = translator(t);
  const c = (key: string) => translate(`properties.component.${key}`);
  const edit = useFormatEdit(selection);
  // A typed number applies to what was shown when the typing began, each to its own.
  const rowsDraft = useFormatDraft(selection);
  const offsetDraft = useFormatDraft(selection);
  const [first] = selection.components;
  if (first?.kind.legend !== true) {
    return [];
  }
  const options = readFormat(first.component, first.kind, 'legend');
  if (options === null) {
    return [];
  }
  const set = (command: string, changes: Partial<LegendOptions>, shown?: FormatSelection) => {
    edit(
      translate(`editing.labels.${command}`),
      ({ legend }) => ({ legend: { ...(legend ?? options), ...changes } }),
      shown,
    );
  };
  const checks = (
    id: string,
    elements: keyof LegendOptions,
    relations: keyof LegendOptions,
  ): ChecksStyle => ({
    kind: 'checks',
    id,
    label: c(id),
    items: (
      [
        [elements, 'legendElements'],
        [relations, 'legendRelations'],
      ] as const
    ).map(([name, command]) => ({
      id: name,
      label: c(command),
      checked: options[name] === true,
      onChecked: (checked: boolean) => {
        set(command, { [name]: checked });
      },
    })),
  });
  const choices = (key: string, values: readonly number[]) => numbered(t, key, values);
  return [
    checks('legendConcepts', 'elements', 'relations'),
    checks('legendSpecializations', 'specializationElements', 'specializationRelations'),
    {
      kind: 'choice',
      id: 'legendSort',
      label: c('legendSort'),
      few: false,
      disabled: false,
      value: options.sortMethod,
      options: choices('legendSorts', [0, 1]),
      onValue: (sortMethod) => {
        set('legendSort', { sortMethod });
      },
    },
    {
      kind: 'choice',
      id: 'legendColours',
      label: c('legendColours'),
      few: false,
      disabled: false,
      value: options.colorScheme,
      options: choices('legendColourSchemes', [0, 1, 2]),
      onValue: (colorScheme) => {
        set('legendColour', { colorScheme });
      },
    },
    {
      kind: 'number',
      id: 'legendRows',
      label: c('legendRows'),
      value: options.rowsPerColumn,
      min: LEGEND_ROWS_PER_COLUMN_MIN,
      max: LEGEND_ROWS_PER_COLUMN_MAX,
      step: 1,
      onDraft: rowsDraft.start,
      onValue: (rowsPerColumn) => {
        set('legendRows', { rowsPerColumn }, rowsDraft.shown());
      },
    },
    {
      kind: 'number',
      id: 'legendOffset',
      label: c('legendOffset'),
      value: options.widthOffset,
      min: LEGEND_WIDTH_OFFSET_MIN,
      max: LEGEND_WIDTH_OFFSET_MAX,
      step: 1,
      onDraft: offsetDraft.start,
      onValue: (widthOffset) => {
        set('legendOffset', { widthOffset }, offsetDraft.shown());
      },
    },
  ];
}

type SetLabelExpression = Extract<Operation, { type: 'setLabelExpression' }>;

/**
 * The edit of the label expression of the selected components (LabelRendererSection: "Set
 * expression"), at the versions that the field showed when the typing started: one
 * `setLabelExpression`, or a compound for several; nothing when none has a label expression.
 */
export function labelExpressionEdit(
  selection: FormatSelection,
  expression: string,
  versions: FormatSelection['versions'],
  t: TFunction,
): { readonly label: string; readonly operation: Operation } | undefined {
  const operations = selection.components
    .filter(({ kind }) => hasLabelExpression(kind))
    .map(({ id }): SetLabelExpression => ({
      type: 'setLabelExpression',
      target: { kind: 'component', id },
      expression,
      expected: versions[id] ?? '',
    }));
  const [only] = operations;
  const label = t('editing.labels.setExpression');
  if (operations.length === 1 && only !== undefined) {
    return { label, operation: only };
  }
  return operations.length > 1 ? { label, operation: { type: 'compound', operations } } : undefined;
}
