// @vitest-environment happy-dom

// What is behind the pictures that are drawn for a light background, in the light and the dark
// theme (#655): the figures to choose from and the image of an object in both shells, and the icon of
// a specialization. And what marks the chosen one of two figures (#681). The application's own
// stylesheets are in the document, under the names that this run gives the classes of a CSS module: a
// test without them could not tell one theme from the other, nor the chosen figure.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { cleanup } from '@testing-library/react';
import { FIGURE_CLASSES } from '@webarchi/core';
import { defaultFillColour } from '@webarchi/notation';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { EditingProvider } from '../src/editing/EditingContext.tsx';
import { IMAGE_ICON, MenuIcon } from '../src/icons.tsx';
import { AppearanceDefaultsSection } from '../src/touch/ModelSettings.tsx';
import { StyleField } from '../src/touch/StyleFields.tsx';
import touchStyles from '../src/touch/Touch.module.css';
import { FiguresTab } from '../src/workbench/properties/AppearanceDefaultsTabs.tsx';
import { ImageChooser } from '../src/workbench/properties/figureImageSections.tsx';
import panelStyles from '../src/workbench/properties/PropertiesPanel.module.css';
import { WorkbenchProvider } from '../src/workbench/WorkbenchContext.tsx';
import * as fixtures from './fixtures/archisurance.ts';
import { OWNER, readsSettled, renderWithProviders, useFixtureServer } from './render.tsx';

useFixtureServer();

/** A stylesheet of the application, its classes under the names that `names` gives them. */
function cssOf(file: string, names: Readonly<Record<string, string | undefined>> = {}): string {
  return readFileSync(join(import.meta.dirname, '../src', file), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//gu, '')
    .replace(/\.([a-z][\w-]*)/giu, (all, name: string) =>
      names[name] === undefined ? all : `.${names[name]}`,
    );
}

/** The device of the test DOM, whose colour scheme the media queries of the stylesheets ask. */
const { device } = (
  window as typeof window & {
    happyDOM: { settings: { device: { prefersColorScheme: string } } };
  }
).happyDOM.settings;

let sheet: HTMLStyleElement;
beforeEach(() => {
  sheet = document.createElement('style');
  sheet.textContent = [
    cssOf('styles.css'),
    cssOf('touch/Touch.module.css', touchStyles),
    cssOf('workbench/properties/PropertiesPanel.module.css', panelStyles),
  ].join('\n');
  document.head.append(sheet);
});
afterEach(() => {
  cleanup();
  sheet.remove();
  device.prefersColorScheme = 'light';
});

/** The least contrast of a text with what is behind it (WCAG 2, 1.4.3). */
const READABLE = 4.5;
/** The least contrast of what marks a control with what is beside it (WCAG 2, 1.4.11). */
const VISIBLE = 3;

/** The contrast of two colours, `#rgb` or `#rrggbb` (WCAG 2, relative luminance). */
function contrast(one: string, other: string): number {
  const luminance = (colour: string) => {
    expect(colour).toMatch(/^#(?:[\da-f]{3}){1,2}$/u);
    const digits = colour.length === 4 ? colour.replace(/[\da-f]/gu, '$&$&') : colour;
    const [red = 0, green = 0, blue = 0] = [1, 3, 5].map((at) => {
      const part = Number.parseInt(digits.slice(at, at + 2), 16) / 255;
      return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const [dark = 0, light = 0] = [luminance(one), luminance(other)].sort((a, b) => a - b);
  return (light + 0.05) / (dark + 0.05);
}

/** The background that the page draws behind what is transparent in an image. */
function pageBehind(image: Element): string {
  for (let at: Element | null = image; at !== null; at = at.parentElement) {
    const { backgroundColor } = window.getComputedStyle(at);
    if (backgroundColor !== '' && backgroundColor !== 'transparent') {
      return backgroundColor;
    }
  }
  throw new Error('Nothing is behind the image');
}

/** How thick the border is that shows around an element, in pixels. */
function shownBorder(element: Element): number {
  const { borderTopColor, borderTopStyle, borderTopWidth } = window.getComputedStyle(element);
  return borderTopStyle === 'none' || borderTopColor === 'transparent'
    ? 0
    : Number.parseFloat(borderTopWidth);
}

/** An attribute of a tag as the notation writes it. */
const attribute = (tag: string, name: string) => tag.split(` ${name}="`)[1]?.split('"')[0];

/** The colours of the name in the picture of a figure, and the colour that is behind the figure. */
function readPicture(image: HTMLImageElement) {
  const source = decodeURIComponent(image.src.replace(/^data:image\/svg\+xml;charset=utf-8,/u, ''));
  // Read tag by tag, with the fill that each open element gives its texts.
  const tags = source.match(/<[^>]*>/gu) ?? [];
  const names: string[] = [];
  const fills: string[] = [];
  for (const tag of tags) {
    if (tag.startsWith('</')) {
      fills.pop();
      continue;
    }
    const fill = attribute(tag, 'fill') ?? fills.at(-1) ?? '';
    if (tag.startsWith('<text ')) {
      names.push(fill);
    }
    if (!tag.endsWith('/>')) {
      fills.push(fill);
    }
  }
  // A background of the picture's own covers all of it, and lets nothing through.
  const [svg = '', first = ''] = tags;
  const area = ['x', 'y', 'width', 'height'].map((name) => attribute(first, name)).join(' ');
  const own =
    first.startsWith('<rect ') &&
    area === attribute(svg, 'viewBox') &&
    ['opacity', 'fill-opacity'].every((name) => attribute(first, name) === undefined)
      ? attribute(first, 'fill')
      : undefined;
  return { names, behind: own ?? pageBehind(image) };
}

async function show(element: ReactElement): Promise<HTMLElement> {
  const { container } = renderWithProviders(
    <EditingProvider modelId={fixtures.MODEL_ID} canEdit>
      {element}
    </EditingProvider>,
  );
  await readsSettled();
  return container;
}

const shown = { defaults: fixtures.model.appearance, version: fixtures.model.version };

/** The touch shell's choice of a figure for every element class that has two, with the second chosen. */
function styleOfFigures(readOnly: boolean): ReactElement {
  return (
    <>
      {FIGURE_CLASSES.map((elementClass) => (
        <StyleField
          key={elementClass}
          modelId={fixtures.MODEL_ID}
          readOnly={readOnly}
          control={{
            kind: 'figure',
            id: 'figure',
            label: 'Figure:',
            elementClass,
            value: 1,
            options: [
              { value: 0, label: 'The box' },
              { value: 1, label: 'The figure' },
            ],
            onValue: () => undefined,
          }}
        />
      ))}
    </>
  );
}

/** The places that show both figures of every element class that has two. */
const FIGURES: readonly { readonly place: string; readonly element: ReactElement }[] = [
  {
    place: "the touch shell's settings of the model",
    element: <AppearanceDefaultsSection shown={shown} canEdit />,
  },
  { place: "the touch shell's Style", element: styleOfFigures(false) },
  { place: "the classic shell's Figures tab", element: <FiguresTab {...shown} /> },
];

/** The same places for a reader, whose figures cannot be chosen. */
const READ_FIGURES: typeof FIGURES = [
  {
    place: "the touch shell's settings of the model, for a reader",
    element: <AppearanceDefaultsSection shown={shown} canEdit={false} />,
  },
  { place: "the touch shell's Style, for a reader", element: styleOfFigures(true) },
];

/** The places that show an image of the model, which may be transparent and drawn in black. */
const IMAGES: readonly { readonly place: string; readonly element: ReactElement }[] = [
  {
    place: "an image in the touch shell's Style",
    element: (
      <StyleField
        modelId={fixtures.MODEL_ID}
        control={{
          kind: 'image',
          id: 'image',
          label: 'Image:',
          path: 'images/own.svg',
          disabled: false,
          preview: { shown: 'images/own.svg' },
          onImage: () => undefined,
        }}
      />
    ),
  },
  {
    place: "the preview of an image in the classic shell's Properties",
    element: (
      <WorkbenchProvider access={OWNER} modelId={fixtures.MODEL_ID}>
        <ImageChooser
          label="Image:"
          path="images/own.svg"
          preview={{ shown: 'images/own.svg' }}
          onImage={() => undefined}
        />
      </WorkbenchProvider>
    ),
  },
  { place: 'the icon of a specialization', element: <MenuIcon icon={`${IMAGE_ICON}/own.svg`} /> },
];

describe.each(['light', 'dark'])('in the %s theme', (scheme) => {
  beforeEach(() => {
    device.prefersColorScheme = scheme;
  });

  it('is tested with the colours of the theme', async () => {
    // The check of the test itself: the stylesheets are in the document, and ask for the theme.
    const container = await show(<p>Text</p>);
    expect(pageBehind(container)).toBe(scheme === 'light' ? '#f6f7f9' : '#151922');
  });

  it.each(FIGURES)('shows the names of the figures in $place', async ({ element }) => {
    const container = await show(element);
    const images = [...container.querySelectorAll<HTMLImageElement>('[role="radio"] img')];
    expect(images).toHaveLength(FIGURE_CLASSES.length * 2);
    for (const [index, image] of images.entries()) {
      const elementClass = FIGURE_CLASSES[Math.floor(index / 2)] ?? '';
      const { names, behind } = readPicture(image);
      expect(names).not.toEqual([]);
      for (const name of names) {
        expect(contrast(name, behind), elementClass).toBeGreaterThanOrEqual(READABLE);
        expect(contrast(name, defaultFillColour(elementClass))).toBeGreaterThanOrEqual(READABLE);
      }
    }
  });

  it.each([...FIGURES, ...READ_FIGURES])(
    'marks the chosen figure in $place by more than a colour',
    async ({ element }) => {
      const container = await show(element);
      const choices = container.querySelectorAll('[role="radiogroup"]');
      expect(choices).toHaveLength(FIGURE_CLASSES.length);
      for (const choice of choices) {
        const [chosen, ...others] = choice.querySelectorAll('[aria-checked="true"]');
        const other = choice.querySelector('[aria-checked="false"]');
        if (chosen === undefined || other === null) {
          throw new Error('not one figure of two is chosen');
        }
        expect(others).toEqual([]);
        expect(shownBorder(chosen)).toBeGreaterThanOrEqual(shownBorder(other) + 2);
        const { borderTopColor } = window.getComputedStyle(chosen);
        expect(contrast(borderTopColor, pageBehind(chosen))).toBeGreaterThanOrEqual(VISIBLE);
        // The chosen figure takes as much room, so that nothing moves as another one is chosen.
        const [inChosen, inOther] = [chosen, other].map((each) => {
          const { borderTopWidth, paddingTop } = window.getComputedStyle(each);
          return Number.parseFloat(borderTopWidth) + Number.parseFloat(paddingTop);
        });
        expect(inChosen).toBe(inOther);
      }
    },
  );

  it.each(IMAGES)('shows what is black in $place, or its name', async ({ element }) => {
    const image = (await show(element)).querySelector('img');
    if (image === null) {
      throw new Error('no image');
    }
    expect(contrast('#000000', pageBehind(image))).toBeGreaterThanOrEqual(READABLE);
    // The browser writes the name of an image that it cannot show in the colour of the text.
    if (image.alt !== '') {
      const { color } = window.getComputedStyle(image);
      expect(contrast(color, pageBehind(image))).toBeGreaterThanOrEqual(READABLE);
    }
  });
});
