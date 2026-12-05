// Texts by key without an i18n library: the lookup by a dotted key, the `{{name}}` values as
// i18next fills them, the catalogue's own texts, and the escaping that an HTML text needs.

import { describe, expect, it } from 'vitest';

import { en, escapeHtml, interpolate, textOf, translator, type Translate } from '../src/index.ts';

describe('texts by key', () => {
  it('finds a text by its dotted key, and nothing for a key that is not a text', () => {
    expect(textOf(en, 'validator.menuLabel')).toBe('Validator');
    expect(textOf(en, 'validator.categories.error')).toBe('Errors');
    expect(textOf(en, 'validator')).toBeUndefined();
    expect(textOf(en, 'validator.categories.none')).toBeUndefined();
    expect(textOf(en, 'validator.menuLabel.deeper')).toBeUndefined();
  });

  it('fills in the values as i18next does, and leaves a value the call lacks', () => {
    expect(
      interpolate('{{name}} ({{count}} {{unit}})', { name: 'Errors', count: 3, unit: 'items' }),
    ).toBe('Errors (3 items)');
    expect(interpolate('{{ name }} is {{name}}', { name: 'x' })).toBe('x is x');
    expect(interpolate('{{name}} stays', {})).toBe('{{name}} stays');
    expect(interpolate('no values')).toBe('no values');
  });

  it("translates the catalogue's texts, and answers the key for a text it lacks", () => {
    const t = translator(en);
    expect(t('validator.category', { name: 'Warnings', count: 3 })).toBe('Warnings (3 items)');
    // The singular of a text with a count is a text of its own, which the caller chooses (#328).
    expect(t('validator.categoryOne', { name: 'Warnings' })).toBe('Warnings (1 item)');
    expect(t('views.magic.forward.CompositionRelationship')).toBe('Composed of');
    // A key outside the catalogue is refused by the typecheck; at run time it answers itself.
    expect((t as Translate<string>)('no.such.key')).toBe('no.such.key');
  });

  it("types the keys from the catalogue, so that a shell's keys are checked", () => {
    const small = translator({ greeting: { hello: 'Hello {{name}}' }, bye: 'Bye' });
    expect(small('greeting.hello', { name: 'Ada' })).toBe('Hello Ada');
    expect(small('bye')).toBe('Bye');
    // @ts-expect-error -- not a text of the catalogue
    expect(small('greeting')).toBe('greeting');
  });

  it('escapes a value for HTML as i18next does', () => {
    expect(escapeHtml('<i>x</i> & "y" / \'z\'')).toBe(
      '&lt;i&gt;x&lt;&#x2F;i&gt; &amp; &quot;y&quot; &#x2F; &#39;z&#39;',
    );
    expect(escapeHtml('plain')).toBe('plain');
  });
});
