// @vitest-environment happy-dom

// Copy As Image to Clipboard (ExportAsImageToClipboardAction) needs the browser's clipboard for
// images, which a page has only in a secure context: on the preview over the local network the
// action is disabled.

import { afterEach, describe, expect, it, vi } from 'vitest';

import { canCopyImage } from '../src/workbench/views/exportView.ts';

afterEach(() => {
  vi.unstubAllGlobals();
});

function browser(options: { secure: boolean; clipboard: boolean; clipboardItem: boolean }) {
  vi.stubGlobal('isSecureContext', options.secure);
  vi.stubGlobal('ClipboardItem', options.clipboardItem ? vi.fn() : undefined);
  const navigator = options.clipboard ? { clipboard: { write: () => Promise.resolve() } } : {};
  vi.stubGlobal('navigator', navigator);
}

describe('whether the view can be copied as an image', () => {
  it('can in a secure context with a clipboard for images', () => {
    browser({ secure: true, clipboard: true, clipboardItem: true });
    expect(canCopyImage()).toBe(true);
  });

  it('cannot outside a secure context, where the browser has no clipboard', () => {
    browser({ secure: false, clipboard: false, clipboardItem: true });
    expect(canCopyImage()).toBe(false);
  });

  it('cannot without a clipboard for images', () => {
    browser({ secure: true, clipboard: true, clipboardItem: false });
    expect(canCopyImage()).toBe(false);
    browser({ secure: true, clipboard: false, clipboardItem: true });
    expect(canCopyImage()).toBe(false);
  });
});
