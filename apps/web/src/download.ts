// Saving a file in the browser: a hidden link with the download attribute, as browsers save a
// file that a page made. The file name follows `safeFileName` of `core`, as the app-api's
// downloads do.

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
