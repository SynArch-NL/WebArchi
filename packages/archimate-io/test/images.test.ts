// Image paths and adding images, with the cases of Archi's ArchiveManagerTests.

import { describe, expect, it } from 'vitest';

import {
  addImage,
  createImagePath,
  fileNameExtension,
  imageFormat,
  isImageName,
} from '../src/index.ts';
import { readArchiTestData } from './archi-test-models.ts';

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
