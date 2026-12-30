// The licence texts of the packages in the web's bundle that ship none themselves (#666, ADR-0023).
// Each was read at its source, which the served file names beside the text. The build
// (`plugin.ts`) fails when a package comes into the bundle without a text, and when one listed here
// ships its own, declares another licence, or is in the bundle no more: the list holds only what is
// needed, and a changed licence is read again.

/** A licence text for packages that ship none. */
export interface ListedLicence {
  readonly packages: readonly string[];
  /** The licence that the packages declare in their `package.json`. */
  readonly licence: string;
  /** Where the text was read, at a fixed version. */
  readonly source: string;
  readonly text: string;
}

export const LISTED: readonly ListedLicence[] = [
  {
    // Both packages name this repository, whose root has the file that they do not ship.
    packages: ['@headless-tree/core', '@headless-tree/react'],
    licence: 'MIT',
    source:
      'https://github.com/lukasbach/headless-tree/blob/e62031dc5a91ba605f8cf54c317f85cbcabc1836/LICENSE',
    text: `MIT License

Copyright (c) 2023 Lukas Bach

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
`,
  },
];
