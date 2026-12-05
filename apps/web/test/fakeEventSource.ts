// An EventSource that a test drives (ADR-0019): it records every stream opened, hands a message
// to its listeners, and fails as the browser does, connecting again by itself (`CONNECTING`) or
// not (`CLOSED`). The web's tests of the stream and of the workbench share it.

import type { EventSourceLike } from '../src/api/modelEvents.ts';

export class FakeEventSource implements EventSourceLike {
  /** Every stream opened since the test cleared the list. */
  static readonly opened: FakeEventSource[] = [];
  readyState = 0;
  onopen: ((event: Event) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  closed = false;
  readonly url: string;
  private readonly listeners = new Map<string, ((event: MessageEvent<string>) => void)[]>();

  constructor(url: string) {
    this.url = url;
    FakeEventSource.opened.push(this);
  }

  addEventListener(type: string, listener: (event: MessageEvent<string>) => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  close(): void {
    this.closed = true;
    this.readyState = 2;
  }

  /** A message of the stream, with its data as JSON. */
  emit(type: string, data: unknown): void {
    this.send(type, JSON.stringify(data));
  }

  /** A message of the stream, with its data as it is. */
  send(type: string, data: string): void {
    this.readyState = 1;
    for (const listener of this.listeners.get(type) ?? []) {
      listener(new MessageEvent(type, { data }));
    }
  }

  /** An error: `0` the browser connects again by itself, `2` it does not (a refusal). */
  fail(readyState: 0 | 2): void {
    this.readyState = readyState;
    this.onerror?.(new Event('error'));
  }
}
