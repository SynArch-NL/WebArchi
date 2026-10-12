// Reads outside a component (api/queries.ts): a read that a newer read of the same query cancelled
// is read again, as happens when a panel refetches a folder that the model tree reads after an
// edit (iteration 10, workset 6).

import { CancelledError, QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';

import { uncancelled } from '../src/api/queries.ts';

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
