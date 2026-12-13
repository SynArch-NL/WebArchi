// The arrangement of a view's objects shows what each edit leaves at once (#448): Reset Image
// Aspect Ratio, which the view tests reach no image for, hands its edit over with the scene that
// a read of the view gives after the app-api stored it.

import type { Operation } from '@webarchi/app-api-client';
import type { Diagram } from '@webarchi/diagram';
import {
  APPROXIMATE_MEASURE,
  buildScene,
  type Scene,
  type SceneImage,
  type ViewInput,
} from '@webarchi/notation';
import { describe, expect, it } from 'vitest';

import { startI18n } from '../src/i18n/index.ts';
import { arrangeEdits } from '../src/views/arrangeEdits.ts';
import type { OwnScene } from '../src/views/ownScene.ts';

const IMAGES: ReadonlyMap<string, SceneImage> = new Map([
  ['images/wide.png', { href: 'wide.png', width: 200, height: 100 }],
]);

/** A group holding an image object of 120 by 120, whose image is twice as wide as high. */
function stored(size: { width: number; height: number } = { width: 120, height: 120 }): ViewInput {
  return {
    id: 'v',
    children: [
      {
        eClass: 'DiagramModelGroup',
        id: 'g',
        name: 'Group',
        bounds: { x: 10, y: 20, width: 400, height: 300 },
        children: [
          {
            eClass: 'DiagramModelImage',
            id: 'i',
            imagePath: 'images/wide.png',
            bounds: { x: 30, y: 40, ...size },
          },
        ],
      },
    ],
  };
}

const build = (view: ViewInput): Scene =>
  buildScene(view, new Map(), APPROXIMATE_MEASURE, { images: IMAGES });

describe('Reset Image Aspect Ratio (#448)', () => {
  it('hands its edit over with the scene that the stored edit gives', () => {
    const scene = build(stored());
    const engine: Pick<Diagram, 'scene' | 'selection'> = {
      scene: () => scene,
      selection: () => ({ ids: ['i'], primary: 'i' }),
    };
    const handed: { operation: Operation; after: OwnScene }[] = [];
    const arrange = arrangeEdits({
      viewId: 'v',
      edits: {
        runShown: (_label, operation, after) => {
          handed.push({ operation, after });
          return Promise.resolve(undefined);
        },
        versionOf: () => 'read',
        storedSizeOf: () => ({ width: 120, height: 120 }),
        storedRouter: () => 0,
        whenNewShown: (_label, run) => {
          run(new Set());
        },
      },
      diagram: { current: engine as Diagram },
      t: startI18n().t,
    });
    arrange.resetAspectRatio();
    expect(handed).toHaveLength(1);
    const [{ operation, after }] = handed as [(typeof handed)[number]];
    expect(operation).toEqual({
      type: 'setBounds',
      changes: [
        {
          target: { kind: 'component', id: 'i' },
          expected: 'read',
          bounds: { x: 30, y: 40, width: 120, height: 60 },
        },
      ],
    });
    const object = (each: Scene) => each.objects.find((one) => one.id === 'i');
    const expected = object(build(stored({ width: 120, height: 60 })));
    expect(object(after.scene)?.bounds).toEqual(expected?.bounds);
    expect(object(after.scene)?.figure).toEqual(expected?.figure);
  });
});
