import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  ELEMENT_TYPES,
  RELATIONSHIP_TYPES,
  VIEWPOINTS,
} from '../../packages/core/src/generated/metamodel.ts';
import { hintBody, parseHintRegistrations, parseProperties, readHints } from './archi-hints.mjs';
import { REPO_ROOT } from './healthydata.mjs';

describe('the parts of a hint', () => {
  it('reads the registrations and their titles', () => {
    expect(
      parseHintRegistrations(
        '<hint className="ArchimateDiagramModel" file="hints/vp_product.html" key="product" title="%hint.title.69"></hint>',
      ),
    ).toEqual([
      {
        className: 'ArchimateDiagramModel',
        file: 'hints/vp_product.html',
        key: 'product',
        title: '%hint.title.69',
      },
    ]);
    expect(parseProperties('# comment\nhint.title = Business Actor\nhint.title.0=Role\n')).toEqual(
      new Map([
        ['hint.title', 'Business Actor'],
        ['hint.title.0', 'Role'],
      ]),
    );
  });

  it('keeps the body of a page with its simple tags, and refuses anything else', () => {
    expect(
      hintBody(
        '<html><body>\n  <p>A <b>Business Actor</b> &amp; more.</p>\n  <h2>Category:</h2>\n</body></html>',
        'a.html',
      ),
    ).toBe('<p>A <b>Business Actor</b> &amp; more.</p><h2>Category:</h2>');
    expect(() => hintBody('<body><script>x</script></body>', 'b.html')).toThrow(/script/);
    expect(() => hintBody('<body><p onclick="x">y</p></body>', 'c.html')).toThrow(/onclick/);
    expect(() => hintBody('<body><a href="x">y</a></body>', 'd.html')).toThrow(/<a href/);
    expect(() => hintBody('<p>no body</p>', 'e.html')).toThrow(/no body/);
  });
});

describe("Archi's hints", () => {
  const hints = new Map(
    readHints(join(REPO_ROOT, 'archi-master')).map((hint) => [hint.lookup, hint]),
  );

  it('cover every concept, the folder, the model, and the views with each viewpoint', () => {
    for (const lookup of [
      ...ELEMENT_TYPES,
      ...RELATIONSHIP_TYPES,
      'Folder',
      'ArchimateModel',
      'ArchimateDiagramModel',
      'SketchModel',
      ...VIEWPOINTS.map((viewpoint) => `ArchimateDiagramModel${viewpoint.id}`),
    ]) {
      expect(hints.get(lookup)?.html, lookup).toMatch(/^<p>/);
    }
  });

  it('have the titles of plugin.properties', () => {
    expect(hints.get('BusinessActor')?.title).toBe('Business Actor');
    expect(hints.get('ArchimateDiagramModellayered')?.title).toMatch(/Layered/);
  });
});
