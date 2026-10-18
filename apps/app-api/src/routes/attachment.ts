// The Content-Disposition of the downloads of the app-api.

import { encodeIriSegment } from '@webarchi/model-rdf';

/**
 * A Content-Disposition for a download, with an ASCII fallback and the UTF-8 name (RFC 6266).
 * The UTF-8 name keeps only the unreserved characters of RFC 3986, which RFC 8187 allows; `'`
 * separates the parts of that value, so it must be encoded.
 */
export function attachment(fileName: string): string {
  const ascii = fileName.replace(/[^\x20-\x7e]|["\\]/g, '_');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeIriSegment(fileName)}`;
}
