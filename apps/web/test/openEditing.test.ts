// Which editing an answer that comes after the end of another one is handed over to (#423).

import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';

import { openEditing, opensModel, type OpenEditing } from '../src/editing/openEditing.ts';

const editing = (): OpenEditing => ({
  objectsChanged: () => undefined,
  changed: () => undefined,
  reread: () => undefined,
});

describe('the editing that has a model open now', () => {
  it('is the one of that model and that client, until it ends', () => {
    const client = new QueryClient();
    const [one, other] = [editing(), editing()];
    const closes = opensModel(client, 'one', one);
    opensModel(client, 'other', other);
    expect(openEditing(client, 'one')).toBe(one);
    expect(openEditing(client, 'other')).toBe(other);
    expect(openEditing(new QueryClient(), 'one')).toBeUndefined();
    closes();
    expect(openEditing(client, 'one')).toBeUndefined();
    expect(openEditing(client, 'other')).toBe(other);
  });

  it('is the one that opened the model last, also when one from before ends after that', () => {
    const client = new QueryClient();
    const [before, now] = [editing(), editing()];
    const closes = opensModel(client, 'one', before);
    opensModel(client, 'one', now);
    closes();
    expect(openEditing(client, 'one')).toBe(now);
  });
});
