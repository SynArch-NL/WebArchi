// The file names of the app-api's downloads.

/**
 * A file name without the characters that file systems or headers do not take, or `fallback`
 * when nothing is left of it.
 */
export function safeFileName(name: string, fallback: string): string {
  // eslint-disable-next-line no-control-regex -- control characters are what it removes
  const cleaned = name.replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, '_').trim();
  return cleaned === '' ? fallback : cleaned;
}
