import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { ELEMENT_TYPES, RELATIONSHIP_TYPES } from '../../packages/core/src/generated/metamodel.ts';
import { parseImageConstants, parseProvider, readClassIcons } from './archi-icons.mjs';
import { REPO_ROOT } from './healthydata.mjs';

describe('the image constants of an image interface', () => {
  it('resolves concatenated paths', () => {
    const constants = parseImageConstants(`
      String IMGPATH = "img/"; //$NON-NLS-1$
      String ARCHIMATE_IMGPATH = IMGPATH + "archimate/"; //$NON-NLS-1$
      String ICON_ACTOR = ARCHIMATE_IMGPATH + "actor.png";
    `);
    expect(constants.get('ICON_ACTOR')).toBe('img/archimate/actor.png');
  });

  it('refuses a constant it cannot resolve', () => {
    expect(() => parseImageConstants('String ICON_X = UNKNOWN + "x.png";')).toThrow(/UNKNOWN/);
  });
});

describe('a UI provider', () => {
  it('gives its class and the default image of getImage', () => {
    const provider = parseProvider(`
    @Override
    public EClass providerFor() {
        return IArchimatePackage.eINSTANCE.getDiagramModelNote();
    }

    @Override
    public Image getImage() {
        return isLegend() ? IArchiImages.ImageFactory.getImage(IArchiImages.ICON_LEGEND) : IArchiImages.ImageFactory.getImage(IArchiImages.ICON_NOTE);
    }
`);
    expect(provider).toEqual({
      className: 'DiagramModelNote',
      imageInterface: 'IArchiImages',
      constant: 'ICON_NOTE',
    });
  });

  it('gives nothing for an abstract provider', () => {
    expect(parseProvider('public abstract class AbstractUIProvider {}')).toBeUndefined();
  });
});

describe("Archi's icons", () => {
  const icons = new Map(
    readClassIcons(join(REPO_ROOT, 'archi-master')).map((icon) => [icon.className, icon]),
  );

  it('cover every concept, folder, model, and kind of view, with a @2x image each', () => {
    const classes = [
      ...ELEMENT_TYPES,
      ...RELATIONSHIP_TYPES,
      'Folder',
      'ArchimateModel',
      'ArchimateDiagramModel',
      'SketchModel',
      'CanvasModel',
    ];
    for (const className of classes) {
      expect(icons.get(className)?.hidpiSource, className).toBeDefined();
    }
  });

  it('are the images that Archi names for them', () => {
    expect(icons.get('BusinessActor')).toEqual({
      className: 'BusinessActor',
      file: 'archimate/business-actor.png',
      source: 'com.archimatetool.editor/img/archimate/business-actor.png',
      hidpiSource: 'com.archimatetool.editor/img/archimate/business-actor@2x.png',
    });
    expect(icons.get('Folder')?.file).toBe('folder-default.png');
    expect(icons.get('ArchimateModel')?.file).toBe('models.png');
    expect(icons.get('Junction')?.file).toBe('archimate/and-junction.png');
    expect(icons.get('CanvasModel')?.source).toBe('com.archimatetool.canvas/img/canvas.png');
    expect(icons.get('CanvasModel')?.file).toBe('canvas/canvas.png');
  });
});
