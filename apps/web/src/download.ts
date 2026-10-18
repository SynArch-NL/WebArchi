// Saving a file in the browser: a hidden link with the download attribute, as browsers save a
// file that a page made.

/** A file name without the characters that file systems refuse, or `fallback` for none left. */
export function safeFileName(name: string, fallback: string): string {
  // eslint-disable-next-line no-control-regex -- control characters are what it removes
  const base = name.replace(/[\u0000-\u001f\\/:*?"<>|]/g, '_').trim();
  return base === '' ? fallback : base;
}

/** Hands a file to the browser to save. */
export function download(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  // The browser has read the URL once the download started.
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 10_000);
}
