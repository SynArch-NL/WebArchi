// The helper that the mail tests search the real logger's line through (#384): it leaves out only
// what the logger adds of its own, so that a leak written into an error still reaches the search.

import { describe, expect, it } from 'vitest';

import { loggedError } from './logged-error.ts';

/** An error whose stack holds frames in the runtime's two forms and lines that only look like one. */
function errorWithStack(): Error {
  const error = new Error('the code could not be mailed');
  error.stack = [
    'Error: the code could not be mailed',
    '    at reducedMailError (/srv/app/src/mail/mailer.ts:197:10)',
    '    at async Promise.all (index 0)',
    '    at file:///srv/app/src/mail/mailer.ts:244:15',
    '    at <550 5.1.1 kim.typed@example.org>',
    '    at RCPT TO:<kim@example.org> 550',
  ].join('\n');
  return error;
}

describe('loggedError', () => {
  it('leaves out the frames that the runtime writes and keeps every other line of a stack', () => {
    const line = loggedError(errorWithStack());
    const stack = (JSON.parse(line) as { err: { stack: string } }).err.stack;

    expect(stack.split('\n')).toEqual([
      'Error: the code could not be mailed',
      '    at async Promise.all (index 0)',
      '    at <550 5.1.1 kim.typed@example.org>',
      '    at RCPT TO:<kim@example.org> 550',
    ]);
    expect(line).not.toContain('mailer.ts');
  });

  it('leaves out the fields that the logger writes on every line', () => {
    const written = JSON.parse(loggedError(new Error('refused'))) as Record<string, unknown>;

    expect(written).not.toHaveProperty('time');
    expect(written).not.toHaveProperty('pid');
    expect(written).not.toHaveProperty('hostname');
    expect(written).toMatchObject({
      msg: 'the code could not be mailed',
      err: { message: 'refused' },
    });
  });
});
