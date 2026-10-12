// Reads outside a component (api/queries.ts): a read that a newer read of the same query cancelled
// is read again, as happens when a panel refetches a folder that the model tree reads after an
// edit (iteration 10, workset 6). A read under way when the model is written is started again, so
// that no read keeps the state before the write (iteration 10, workset 12).

import { CancelledError, QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';

import { readAgain, uncancelled } from '../src/api/queries.ts';

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('reading a query outside a component', () => {
  it('reads again after a cancellation, and gives up after three', async () => {
    let calls = 0;
    const flaky = () => {
      calls += 1;
      return calls < 3 ? Promise.reject(new CancelledError()) : Promise.resolve('read');
    };
    await expect(uncancelled(flaky)).resolves.toBe('read');
    expect(calls).toBe(3);

    calls = 0;
    await expect(
      uncancelled(() => {
        calls += 1;
        return Promise.reject(new CancelledError());
      }),
    ).rejects.toBeInstanceOf(CancelledError);
    expect(calls).toBe(3);
  });

  it('passes on any other failure at once', async () => {
    let calls = 0;
    await expect(
      uncancelled(() => {
        calls += 1;
        return Promise.reject(new Error('refused'));
      }),
    ).rejects.toThrow('refused');
    expect(calls).toBe(1);
  });

  it('gets the answer of a read that a refetch of the same query replaced', async () => {
    const client = new QueryClient();
    let answer = 0;
    const options = {
      queryKey: ['folder'],
      queryFn: async () => {
        answer += 1;
        const mine = answer;
        await new Promise((resolve) => setTimeout(resolve, 20));
        return mine;
      },
    };
    const read = uncancelled(() => client.query(options));
    // A refetch that cancels the read under way, as invalidating an active query does.
    await new Promise((resolve) => setTimeout(resolve, 5));
    void client.refetchQueries({ queryKey: ['folder'] }, { cancelRefetch: true });
    await expect(read).resolves.toBeGreaterThan(0);
    client.clear();
  });
});

describe('reading again after a write', () => {
  const folder = ['models', 'm', 'tree', 'functions'];
  /** A folder read that answers the model as it was when the read began. */
  const reading = (model: { state: string }) => ({
    queryKey: folder,
    queryFn: async () => {
      const seen = model.state;
      await pause(20);
      return seen;
    },
  });

  it('starts a first read under way again, for whoever waits for it and joins it', async () => {
    const client = new QueryClient();
    const model = { state: 'before' };
    const first = uncancelled(() => client.query(reading(model)));
    await pause(5);
    model.state = 'after';
    void readAgain(client, { queryKey: ['models', 'm'] });
    // The read of the tree after the edit joins the read under way.
    const second = uncancelled(() => client.query(reading(model)));
    await expect(first).resolves.toBe('after');
    await expect(second).resolves.toBe('after');
    expect(client.getQueryData(folder)).toBe('after');
    client.clear();
  });

  it('starts a read again of a query that has an answer already', async () => {
    const client = new QueryClient();
    const model = { state: 'first' };
    await client.query(reading(model));
    model.state = 'before';
    const refetch = uncancelled(() => client.query(reading(model)));
    await pause(5);
    model.state = 'after';
    void readAgain(client, { queryKey: ['models', 'm'] });
    const second = uncancelled(() => client.query(reading(model)));
    await expect(refetch).resolves.toBe('after');
    await expect(second).resolves.toBe('after');
    client.clear();
  });

  it('marks a query that is not being read stale, and leaves other queries alone', async () => {
    const client = new QueryClient();
    const model = { state: 'before' };
    await client.query(reading(model));
    client.setQueryData(['models', 'other'], 'kept');
    await readAgain(client, { queryKey: ['models', 'm'] });
    expect(client.getQueryState(folder)?.isInvalidated).toBe(true);
    expect(client.getQueryState(['models', 'other'])?.isInvalidated).toBe(false);
    model.state = 'after';
    await expect(client.query(reading(model))).resolves.toBe('after');
    client.clear();
  });
});
