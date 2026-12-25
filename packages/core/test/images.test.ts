// Image paths, formats, and adding images, with the cases of Archi's ArchiveManagerTests, and the
// scaled sizes of ImageFactoryTests.

import { describe, expect, it } from 'vitest';

import {
  addImage,
  createImagePath,
  createModel,
  createObject,
  fileNameExtension,
  IMAGE_MEDIA_TYPES,
  imageFormat,
  imagePathsOf,
  imageSize,
  isImageName,
  MAX_IMAGE_BYTES,
  scaledSize,
  type ArchimateModel,
} from '../src/index.ts';
import { readArchiTestData } from './archi-sources.ts';

const IMAGE_1 = readArchiTestData('img/img1.png');
const IMAGE_1_COPY = readArchiTestData('img/img1-copy.png');
const IMAGE_2 = readArchiTestData('img/img2.png');

describe('image names', () => {
  it("recognises Archi's image names", () => {
    expect(isImageName('_ad8YQI9BEfCZHKJivCqCyg.png')).toBe(true);
    expect(isImageName('_ad8YQI9BEfCZHKJivCqCyg')).toBe(true);
    expect(isImageName('_ad8YQI9BEfCZHK+ivCq/yg.jpeg')).toBe(true);
    expect(isImageName('ad8YQI9BEfCZHKJivCqCyg.png')).toBe(false);
    expect(isImageName('_ad8YQI9BEfCZHKJivCqCy')).toBe(false);
    expect(isImageName('_ad8YQI9BEfCZHKJivCq!yg.png')).toBe(false);
    expect(isImageName('1.png')).toBe(false);
    expect(isImageName(undefined)).toBe(false);
  });

  it('takes the extension of a file name in lower case', () => {
    expect(fileNameExtension('photo.PNG')).toBe('.png');
    expect(fileNameExtension('archive.tar.gz')).toBe('.gz');
    expect(fileNameExtension('.hidden')).toBe('');
    expect(fileNameExtension('name.')).toBe('');
    expect(fileNameExtension('name')).toBe('');
  });

  it('creates image paths in the form of Archi', () => {
    const path = createImagePath('Photo.JPG', () => new Uint8Array(16).fill(0xff));
    // 128 bits in 22 characters of 6 bits: the last character carries 2 bits and 4 zero bits.
    expect(path).toBe(`images/_${'_'.repeat(21)}w.jpg`);
    const random = createImagePath('a.png');
    expect(random).toMatch(/^images\/_[A-Za-z0-9_-]{22}\.png$/);
    expect(isImageName(random.slice('images/'.length))).toBe(true);
    expect(createImagePath('a.png')).not.toBe(random);
    expect(
      createImagePath('no-extension', () => Uint8Array.from({ length: 16 }, (_, i) => i)),
    ).toBe('images/_AAECAwQFBgcICQoLDA0ODw');
  });
});

describe('adding images (ArchiveManager.addByteContentEntry)', () => {
  it('keeps the path of bytes that are already there', () => {
    const first = addImage(new Map(), 'images/one.png', IMAGE_1);
    expect(first.path).toBe('images/one.png');
    const again = addImage(first.images, 'images/other.png', IMAGE_1);
    expect(again.path).toBe('images/one.png');
    expect(again.images).toBe(first.images);
    // img1-copy.png has the same bytes as img1.png.
    expect(addImage(first.images, 'images/copy.png', IMAGE_1_COPY).path).toBe('images/one.png');
  });

  it('gives other bytes a new path when the path is in use', () => {
    const first = addImage(new Map(), 'images/one.png', IMAGE_1);
    const second = addImage(first.images, 'images/one.png', IMAGE_2, () => 'images/_new.png');
    expect(second.path).toBe('images/_new.png');
    expect([...second.images.keys()]).toEqual(['images/one.png', 'images/_new.png']);
    expect(first.images.size).toBe(1);
  });

  it('rejects bytes that are not an image Archi can show', () => {
    expect(() =>
      addImage(new Map(), 'images/x.png', readArchiTestData('models/model_zipped.archimate')),
    ).toThrow('Not a supported image file');
  });

  it('recognises the image formats that Archi shows', () => {
    expect(imageFormat(IMAGE_1)).toBe('png');
    expect(imageFormat(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('jpeg');
    expect(imageFormat(new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]))).toBe('gif');
    expect(imageFormat(new Uint8Array([0x42, 0x4d, 0, 0]))).toBe('bmp');
    expect(imageFormat(new Uint8Array([0, 0, 1, 0]))).toBe('ico');
    expect(imageFormat(new Uint8Array([0x49, 0x49, 0x2a, 0]))).toBe('tiff');
    expect(imageFormat(new Uint8Array([0x3c, 0x73, 0x76, 0x67]))).toBeUndefined();
    expect(imageFormat(new Uint8Array(0))).toBeUndefined();
  });
});

describe('SVG images (Archi 5.10 reads them through its image library)', () => {
  const text = (value: string) => new TextEncoder().encode(value);
  const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>';

  it('recognises an SVG image by its root element, after a prolog', () => {
    expect(imageFormat(text(SVG))).toBe('svg');
    expect(imageFormat(text(`<?xml version="1.0" encoding="UTF-8"?>\n${SVG}`))).toBe('svg');
    expect(imageFormat(text(`\uFEFF<!-- drawn by hand -->\n<svg>\n</svg>`))).toBe('svg');
    expect(
      imageFormat(
        text(
          '<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd" [<!ENTITY a "b">]>\n<svg></svg>',
        ),
      ),
    ).toBe('svg');
    expect(imageFormat(text('<svg:svg xmlns:svg="http://www.w3.org/2000/svg"/>'))).toBe('svg');
  });

  it('refuses other text and bytes that are not UTF-8', () => {
    expect(imageFormat(text('<html><svg/></html>'))).toBeUndefined();
    expect(imageFormat(text('<svgx/>'))).toBeUndefined();
    expect(imageFormat(text('plain text'))).toBeUndefined();
    expect(imageFormat(readArchiTestData('models/model_zipped.archimate'))).toBeUndefined();
    expect(imageFormat(new Uint8Array([0x3c, 0x73, 0x76, 0x67, 0x20, 0xff, 0xfe]))).toBeUndefined();
  });

  it('adds an SVG image as Archi adds any image it can read', () => {
    const added = addImage(new Map(), 'images/_drawing.svg', text(SVG));
    expect(added.path).toBe('images/_drawing.svg');
    expect(addImage(added.images, 'images/again.svg', text(SVG)).path).toBe('images/_drawing.svg');
  });

  it('names the media type of every format', () => {
    expect(IMAGE_MEDIA_TYPES.svg).toBe('image/svg+xml');
    expect(IMAGE_MEDIA_TYPES.ico).toBe('image/vnd.microsoft.icon');
    expect(Object.keys(IMAGE_MEDIA_TYPES)).toHaveLength(7);
  });
});

describe('the image paths of a model (ArchiveManager.getImagePaths)', () => {
  it('lists the paths of diagram objects and specializations once, in the order of the model', () => {
    const base = createObject('ArchimateDiagramModel', { id: 'view', name: 'View' });
    const view = {
      ...base,
      children: [
        createObject('DiagramModelImage', { id: 'image', imagePath: 'images/b.png' }),
        createObject('DiagramModelNote', { id: 'note', imagePath: 'images/a.png' }),
        createObject('DiagramModelImage', { id: 'again', imagePath: 'images/b.png' }),
      ],
    };
    const empty = createModel('Images');
    const model: ArchimateModel = {
      ...empty,
      profiles: [
        createObject('Profile', {
          id: 'p',
          name: 'P',
          conceptType: 'BusinessActor',
          imagePath: 'images/c.png',
        }),
      ],
      folders: empty.folders.map((folder) =>
        folder.type === 'diagrams' ? { ...folder, elements: [view] } : folder,
      ),
    };
    expect(imagePathsOf(model)).toEqual(['images/b.png', 'images/a.png', 'images/c.png']);
  });
});

describe('the largest image (decision K)', () => {
  it('is 8 MiB', () => {
    expect(MAX_IMAGE_BYTES).toBe(8_388_608);
  });
});

describe('scaled sizes (ImageFactoryTests)', () => {
  it('getScaledSize', () => {
    expect(scaledSize(800, -1, -1)).toEqual({ width: 0, height: 0 });
    expect(scaledSize(800, 600, 400)).toEqual({ width: 400, height: 300 });
    expect(scaledSize(800, 600, 40)).toEqual({ width: 40, height: 30 });
    expect(scaledSize(790, 600, 60)).toEqual({ width: 60, height: 46 });
    expect(scaledSize(20, 20, 60)).toEqual({ width: 20, height: 20 });
    expect(scaledSize(60, 60, 60)).toEqual({ width: 60, height: 60 });
    expect(scaledSize(61, 61, 60)).toEqual({ width: 60, height: 60 });
  });

  it('getScaledImageSize', () => {
    expect(scaledSize(790, 600, 60)).toEqual({ width: 60, height: 46 });
    expect(scaledSize(800, 600, 40)).toEqual({ width: 40, height: 30 });
  });

  it('fits the previews of Archi: 100 pixels, and 16 in the palette', () => {
    expect(scaledSize(1024, 1024, 100)).toEqual({ width: 100, height: 100 });
    expect(scaledSize(268, 100, 16)).toEqual({ width: 16, height: 6 });
    expect(scaledSize(0, 10, 16)).toEqual({ width: 0, height: 0 });
  });

  it("rounds as Java's Math.round of a float, without rounding the sum to a float", () => {
    // 41 times 16/1312 is 0.49999997 as a float: Java rounds it to 0, not to 1.
    expect(scaledSize(41, 1312, 16)).toEqual({ width: 0, height: 16 });
    expect(scaledSize(1312, 41, 16)).toEqual({ width: 16, height: 0 });
    expect(scaledSize(47, 1504, 16)).toEqual({ width: 0, height: 16 });
  });
});

describe('the natural size of an image (imageSize)', () => {
  const png = (width: number, height: number) =>
    Uint8Array.from([
      0x89,
      0x50,
      0x4e,
      0x47,
      0x0d,
      0x0a,
      0x1a,
      0x0a,
      0,
      0,
      0,
      13,
      0x49,
      0x48,
      0x44,
      0x52,
      ...[width, height].flatMap((value) => [
        value >>> 24,
        (value >>> 16) & 255,
        (value >>> 8) & 255,
        value & 255,
      ]),
      8,
      6,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
    ]);
  const jpeg = (width: number, height: number) =>
    Uint8Array.from([
      0xff,
      0xd8,
      // An APP0 segment of 16 bytes, then the frame header.
      0xff,
      0xe0,
      0,
      16,
      0x4a,
      0x46,
      0x49,
      0x46,
      0,
      1,
      1,
      0,
      0,
      1,
      0,
      1,
      0,
      0,
      0xff,
      0xc0,
      0,
      17,
      8,
      height >>> 8,
      height & 255,
      width >>> 8,
      width & 255,
      3,
      1,
      0x22,
      0,
      2,
      0x11,
      1,
      3,
      0x11,
      1,
    ]);
  const text = (svg: string) => new TextEncoder().encode(svg);

  it('reads the headers of PNG, JPEG, GIF, and BMP images', () => {
    expect(imageSize(png(3, 2))).toEqual({ width: 3, height: 2 });
    expect(imageSize(png(640, 480))).toEqual({ width: 640, height: 480 });
    expect(imageSize(jpeg(4, 5))).toEqual({ width: 4, height: 5 });
    expect(imageSize(jpeg(1024, 768))).toEqual({ width: 1024, height: 768 });
    expect(
      imageSize(Uint8Array.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 6, 0, 7, 0, 0, 0, 0])),
    ).toEqual({ width: 6, height: 7 });
    const bmp = new Uint8Array(30);
    bmp.set([0x42, 0x4d]);
    new DataView(bmp.buffer).setUint32(14, 40, true);
    new DataView(bmp.buffer).setInt32(18, 9, true);
    new DataView(bmp.buffer).setInt32(22, -8, true);
    expect(imageSize(bmp)).toEqual({ width: 9, height: 8 });
    // The 12-byte core header of OS/2 holds the size as 16 bits.
    const core = new Uint8Array(30);
    core.set([0x42, 0x4d]);
    new DataView(core.buffer).setUint32(14, 12, true);
    new DataView(core.buffer).setUint16(18, 9, true);
    new DataView(core.buffer).setUint16(20, 8, true);
    expect(imageSize(core)).toEqual({ width: 9, height: 8 });
  });

  it('reads an SVG size in absolute units, and one dimension with the ratio of the viewBox', () => {
    expect(
      imageSize(
        text(
          '<svg xmlns="http://www.w3.org/2000/svg" width="16pt" height="12pt" viewBox="0 0 400 300"/>',
        ),
      ),
    ).toEqual({ width: 21, height: 16 });
    expect(
      imageSize(text('<svg xmlns="http://www.w3.org/2000/svg" width="2in" height="1cm"/>')),
    ).toEqual({
      width: 192,
      height: 38,
    });
    expect(
      imageSize(text('<svg xmlns="http://www.w3.org/2000/svg" width="200" viewBox="0 0 100 50"/>')),
    ).toEqual({ width: 200, height: 100 });
    expect(
      imageSize(text('<svg xmlns="http://www.w3.org/2000/svg" height="30" viewBox="0 0 100 50"/>')),
    ).toEqual({ width: 60, height: 30 });
    expect(
      imageSize(text('<svg xmlns="http://www.w3.org/2000/svg" height="30mm"/>')),
    ).toBeUndefined();
    expect(
      imageSize(text('<svg xmlns="http://www.w3.org/2000/svg" width="10em" height="2em"/>')),
    ).toBeUndefined();
  });

  it('takes the format of the bytes from the caller when it knows it', () => {
    expect(imageSize(png(3, 2), 'png')).toEqual({ width: 3, height: 2 });
    // A format that the bytes are not: read as that format, which gives no size here.
    expect(imageSize(png(3, 2), 'gif')).toBeUndefined();
  });

  it("reads an SVG image's width and height in pixels, or its viewBox", () => {
    expect(
      imageSize(text('<svg xmlns="http://www.w3.org/2000/svg" width="16" height="12px"/>')),
    ).toEqual({ width: 16, height: 12 });
    expect(
      imageSize(
        text(
          '<?xml version="1.0"?>\n<!-- a comment -->\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40.4 30"><rect/></svg>',
        ),
      ),
    ).toEqual({ width: 40, height: 30 });
    expect(
      imageSize(text("<svg xmlns='http://www.w3.org/2000/svg' width='100%' viewBox='0,0,20,10'/>")),
    ).toEqual({ width: 20, height: 10 });
    expect(
      imageSize(text('<svg xmlns="http://www.w3.org/2000/svg" width="100%"/>')),
    ).toBeUndefined();
  });

  it.each([
    ['16', 16],
    [' 16 ', 16],
    ['16.4', 16],
    ['.6', 1],
    ['016', 16],
    ['1.5 IN', 144],
    ['16.', undefined],
    ['1.2.3', undefined],
    ['1 6', undefined],
    ['-16', undefined],
    ['1e2', undefined],
    ['', undefined],
  ])('reads the length %j of an SVG image as %j pixels', (width, pixels) => {
    expect(imageSize(text(`<svg width="${width}" height="8"/>`))?.width).toBe(pixels);
  });

  it('gives no size for the other formats, for bytes that are no image, and for an empty size', () => {
    expect(imageSize(Uint8Array.from([0x00, 0x00, 0x01, 0x00, 1, 0]))).toBeUndefined();
    expect(imageSize(Uint8Array.from([1, 2, 3]))).toBeUndefined();
    expect(imageSize(png(0, 2))).toBeUndefined();
    expect(imageSize(png(3, 2).subarray(0, 20))).toBeUndefined();
  });
});
