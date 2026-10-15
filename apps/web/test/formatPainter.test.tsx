// @vitest-environment happy-dom

// The Format Painter of the palette (iteration 13, workset 8), as Archi's FormatPainterToolEntry
// shows it: empty or primed with Archi's labels and descriptions, a double click that clears it;
// and the colour that its cursor takes from its source (FormatPainterInfo).

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createObject } from '@webarchi/core';
import { I18nextProvider } from 'react-i18next';
import { afterEach, describe, expect, it } from 'vitest';

import { startI18n } from '../src/i18n/index.ts';
import {
  painterColour,
  painterSourceOf,
  setPainterSource,
} from '../src/workbench/views/formatPainter.ts';
import { Palette, SELECT_TOOL, type PaletteTool } from '../src/workbench/views/Palette.tsx';

const i18n = startI18n();

afterEach(() => {
  cleanup();
  setPainterSource(undefined);
});

const actor = { eClass: 'DiagramModelArchimateObject', conceptType: 'BusinessActor' } as const;

function renderPalette() {
  const chosen: { tool: PaletteTool; keep: boolean }[] = [];
  render(
    <I18nextProvider i18n={i18n}>
      <Palette
        viewpoint={undefined}
        profiles={[]}
        active={SELECT_TOOL}
        onChoose={(tool, keep) => {
          chosen.push({ tool, keep });
        }}
      />
    </I18nextProvider>,
  );
  return chosen;
}

describe('the Format Painter of the palette (FormatPainterToolEntry)', () => {
  it('follows the marquee tool, empty, with what a click does', () => {
    const chosen = renderPalette();
    const tools = screen.getByRole('group', { name: 'Tools' });
    const names = [...tools.querySelectorAll('button')].map((each) =>
      each.getAttribute('aria-label'),
    );
    expect(names).toEqual(['Select', 'Marquee', 'Format Painter (empty)']);
    const painter = screen.getByRole('button', { name: 'Format Painter (empty)' });
    expect(painter.getAttribute('title')).toBe(
      'Format Painter (empty)\nClick on an element or connection to copy its formatting',
    );
    fireEvent.click(painter);
    expect(chosen).toEqual([{ tool: { kind: 'formatPainter' }, keep: false }]);
  });

  it('shows the format it holds, and a double click clears it', () => {
    renderPalette();
    act(() => {
      setPainterSource(
        painterSourceOf(
          'm1',
          createObject('DiagramModelArchimateObject', { id: 'x' }) as unknown as Record<
            string,
            unknown
          >,
          actor,
        ),
      );
    });
    const painter = screen.getByRole('button', { name: 'Format Painter (primed)' });
    expect(painter.getAttribute('title')).toBe(
      'Format Painter (primed)\nClick on an element to paste the format.\nDouble-click this tool or the canvas to clear',
    );
    fireEvent.doubleClick(painter);
    expect(screen.getByRole('button', { name: 'Format Painter (empty)' })).toBeTruthy();
  });
});

describe('painterColour (FormatPainterInfo.setSourceComponent)', () => {
  it('is an object’s fill colour as shown, or a connection’s line colour', () => {
    expect(painterColour({ component: { fillColor: '#123456' }, kind: actor })).toBe('#123456');
    expect(painterColour({ component: {}, kind: actor })).toBe('#ffffb5');
    expect(
      painterColour({
        component: { lineColor: '#ff0000' },
        kind: { eClass: 'DiagramModelConnection' },
      }),
    ).toBe('#ff0000');
    expect(painterColour({ component: {}, kind: { eClass: 'DiagramModelConnection' } })).toBe(
      '#000000',
    );
  });

  it('keeps a snapshot: a later change of the component does not change the source', () => {
    const component: Record<string, unknown> = { fillColor: '#123456' };
    const source = painterSourceOf('m1', component, actor);
    component.fillColor = '#654321';
    expect(source.component.fillColor).toBe('#123456');
    expect(source.colour).toBe('#123456');
  });
});
