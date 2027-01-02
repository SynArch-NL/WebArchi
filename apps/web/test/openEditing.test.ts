// Which editing an answer that comes after the end of another one is handed over to, and what the editings
// of a model share of when it was edited last (#423).

import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';

import { AddedObjects } from '../src/editing/addedObjects.ts';
import { ModelEdits } from '../src/editing/modelEdits.ts';
import {
  lastEditsOf,
  openEditing,
  opensModel,
  type OpenEditing,
} from '../src/editing/openEditing.ts';

const editing = (): OpenEditing => ({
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

describe('when a model was edited last', () => {
  it('is known to every editing of that model and that client, also to one that begins later', () => {
    const client = new QueryClient();
    const edits = () => new ModelEdits(() => () => undefined, lastEditsOf(client, 'one'));
    const objects = () => new AddedObjects(lastEditsOf(client, 'one'));
    const [open, openObjects] = [edits(), objects()];
    edits().answered(5);
    objects().changed();
    for (const each of [open, edits()]) {
      expect(each.shownBy(4)).toBe(false);
      expect(each.shownBy(6)).toBe(true);
    }
    for (const each of [openObjects, objects()]) {
      expect(each.changedSince(0)).toBe(true);
    }
    for (const last of [lastEditsOf(client, 'other'), lastEditsOf(new QueryClient(), 'one')]) {
      expect(new ModelEdits(() => () => undefined, last).shownBy(0)).toBe(true);
      expect(new AddedObjects(last).changedSince(0)).toBe(false);
    }
  });
});
