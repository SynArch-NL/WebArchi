// An ID in a segment of an address's path (issue #489). The URL standard reads the segments `.` and
// `..` as steps in the path, also when they are percent-encoded (`%2E`, `%2E%2E`), and every
// client that builds its request from a URL resolves them before sending: a browser, `fetch` in
// Node.js, and this client. So the request for view `..` of a model would be the request for the
// model itself, and the request for view `.` the one for `/views/`. An object may hold such an ID
// from a file written by hand (ADR-0007, "Which IDs an object may have"); no address names it, so
// the client refuses to put it into a path, and sends nothing, where it would ask for another
// resource without a word. The Validator lists such an object and gives it a new ID (#459).

import type { Client } from './generated/client/index.ts';

/** Whether a text is a segment that an address reads as a step in its path: `.` or `..`. */
export function isDotSegment(text: string): boolean {
  return text === '.' || text === '..';
}

/**
 * The message of an {@link UnaddressableIdError}. A client with screens gives its own text, as the
 * web gives the one of its catalogue (ADR-0013); this English one is for the other callers.
 */
export type DescribeUnaddressable = (id: string) => string;

const describeInEnglish: DescribeUnaddressable = (id) =>
  `The ID ${id} cannot be named in an address, which reads it as a step in its path; ` +
  "give the object a new ID with the Validator's repair (New ID)";

/** A call that would name an object by an ID that no address can name; nothing was sent. */
export class UnaddressableIdError extends Error {
  /** The parameter of the path that held the ID, such as `viewId`. */
  readonly parameter: string;
  readonly id: string;

  constructor(parameter: string, id: string, describe: DescribeUnaddressable = describeInEnglish) {
    super(describe(id));
    this.name = 'UnaddressableIdError';
    this.parameter = parameter;
    this.id = id;
  }
}

/**
 * An ID as a segment of a path, percent-encoded as the generated client encodes its parameters,
 * or an {@link UnaddressableIdError} for `.` or `..`, which no address can name.
 */
export function pathSegment(id: string, parameter = 'id'): string {
  if (isDotSegment(id)) {
    throw new UnaddressableIdError(parameter, id);
  }
  return encodeURIComponent(id);
}

/**
 * Makes a generated client refuse a call with `.` or `..` as a parameter of its path, before it
 * builds the request: the call rejects with an {@link UnaddressableIdError}, with the message that
 * `describe` gives, and sends nothing.
 */
export function refuseDotSegments(
  client: Client,
  describe: DescribeUnaddressable = describeInEnglish,
): void {
  client.setConfig({
    requestValidator: (options: unknown) => {
      const { path } = options as { readonly path?: Readonly<Record<string, unknown>> };
      for (const [parameter, value] of Object.entries(path ?? {})) {
        if (typeof value === 'string' && isDotSegment(value)) {
          return Promise.reject(new UnaddressableIdError(parameter, value, describe));
        }
      }
      return Promise.resolve();
    },
  });
}
