// @vitest-environment happy-dom

// What a control shows around an edit of its value (`model/appliedValue.ts`, #305, #573): one rule,
// asked here of the three controls that hold it, the colour picker behind a swatch, the number field,
// and the text field, against an app-api whose answers and reads the test holds back. That each shell's
// own controls follow it is in appearance.test.tsx and touchStyle.test.tsx. Then what a text field has of
// its own (`model/draft.ts`): a refusal that reads nothing again leaves the text.

import { useQuery } from '@tanstack/react-query';
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import type { OperationRequest } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { useRef, useState, type ComponentType } from 'react';
import { afterEach, describe, expect, it } from 'vitest';

import { conceptQuery, queryKeys } from '../src/api/queries.ts';
import {
  EditingProvider,
  useEditingActions,
  useEditingRest,
  useEditingStatus,
} from '../src/editing/EditingContext.tsx';
import { useColourPicker } from '../src/model/colourPicker.ts';
import { useDraft } from '../src/model/draft.ts';
import { Place } from '../src/model/leaving.ts';
import { useNumberField } from '../src/model/numberField.ts';
import { documentationEdit, useEditSelection } from '../src/model/propertyEdits.ts';
import { useFormatDraft } from '../src/views/componentEdits.ts';
import * as fixtures from './fixtures/archisurance.ts';
import * as recorded from './fixtures/operations.ts';
import { gate } from './gate.ts';
import { readsSettled, renderWithProviders, server, useFixtureServer } from './render.tsx';

useFixtureServer();
afterEach(() => {
  cleanup();
});

const MODEL = fixtures.MODEL_ID;
const CLIENT = '1337';

interface ControlProps {
  readonly stored: string;
  /** The version of the object with the stored value. */
  readonly version: string;
  /** Applies a value, at the version of what the control showed when it was begun, where it tells one. */
  readonly onValue: (value: string, version?: string) => void;
}

function Swatch({ stored, onValue }: ControlProps) {
  const picker = useColourPicker('Value', stored, onValue);
  return <input ref={picker} type="color" aria-label="Value" defaultValue={stored} />;
}

function NumberControl({ stored, version, onValue }: ControlProps) {
  const draft = useFormatDraft({ components: [], versions: { [CLIENT]: version }, viewId: '' });
  const { text, change, commit, leave } = useNumberField('Value', Number(stored), {
    min: 0,
    max: 255,
    onStart: draft.start,
    onValue: (value) => {
      onValue(String(value), draft.versions()[CLIENT]);
    },
  });
  return (
    <input
      type="number"
      aria-label="Value"
      value={text}
      onChange={(event) => {
        change(event.currentTarget.value);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          commit(event.currentTarget.value);
        }
      }}
      onBlur={(event) => {
        leave(event.currentTarget.value);
      }}
    />
  );
}

function TextControl({ stored, version, onValue }: ControlProps) {
  const { draft, change, commit, leave, giveUp } = useDraft('Value', stored, version, onValue);
  return (
    <input
      aria-label="Value"
      value={draft}
      onChange={(event) => {
        change(event.currentTarget.value);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          commit();
        } else if (event.key === 'Escape') {
          giveUp();
        }
      }}
      onBlur={leave}
    />
  );
}

/** How an operation is answered: made and stored, made but overtaken by another's, refused, or not. */
type Outcome = 'made' | 'overtaken' | 'refused' | 'conflict' | 'unknown';

/** The version that Client has with a value stored. */
const versionOf = (stored: string) => `v of ${stored}`;

/** The value that the controls show is the documentation of Client. */
function appApi(stored: string) {
  const api = {
    stored,
    /** The values sent, `other` for an edit of something else. */
    sent: [] as string[],
    /** The versions that the edits of the value expected. */
    expected: [] as string[],
    /** The outcomes of the operations to come, each after its gate; `made` when none is left. */
    outcomes: [] as { readonly outcome: Outcome; readonly after?: Promise<void> }[],
    reads: 0,
    /** What the reads to come wait for. */
    readsAfter: undefined as Promise<void> | undefined,
  };
  server.use(
    http.get(`*/api/models/${MODEL}/concepts/${CLIENT}`, async () => {
      api.reads += 1;
      await api.readsAfter;
      return HttpResponse.json({
        ...fixtures.concepts[CLIENT],
        documentation: api.stored,
        version: versionOf(api.stored),
      });
    }),
    http.post(`*/api/models/${MODEL}/operations`, async ({ request }) => {
      const { operation } = (await request.json()) as OperationRequest;
      const value = operation.type === 'setDocumentation' ? operation.documentation : undefined;
      api.sent.push(value ?? 'other');
      if (operation.type === 'setDocumentation') {
        api.expected.push(operation.expected);
      }
      const { outcome, after } = api.outcomes.shift() ?? { outcome: 'made' };
      await after;
      if (outcome === 'refused') {
        return HttpResponse.json(recorded.fixedFolderError, { status: 400 });
      }
      if (outcome === 'conflict') {
        return HttpResponse.json(recorded.conflictError, { status: 409 });
      }
      if (outcome === 'unknown') {
        return HttpResponse.error();
      }
      const before = api.stored;
      if (outcome === 'made' && value !== undefined) {
        api.stored = value;
      }
      return HttpResponse.json({
        ...recorded.renameResult,
        inverse: { ...operation, ...(value === undefined ? {} : { documentation: before }) },
      });
    }),
  );
  return api;
}

/** How the control of a test hands its value over. */
type Way = 'run' | 'selection' | 'report';

function Panel({
  Control,
  way,
  byDefault,
}: {
  Control: ComponentType<ControlProps>;
  way: Way;
  /** What the button Default sets, as the one beside a swatch does. */
  byDefault: string;
}) {
  const { run, undo, report, hold, notice, queueBehind } = useEditingActions();
  const ends = useRef<(() => void)[]>([]);
  const edit = useEditSelection({
    modelId: MODEL,
    selection: [{ id: CLIENT, kind: 'element', type: 'BusinessActor', label: 'Client' }],
    canEdit: false,
  });
  const { data } = useQuery(conceptQuery(MODEL, CLIENT));
  const [shown, setShown] = useState(0);
  /** How often the user went to something else, which takes the control away. */
  const [went, setWent] = useState(0);
  if (data === undefined) {
    return null;
  }
  const set = (documentation: string, expected = data.version) => {
    const target = { kind: 'concept', id: CLIENT } as const;
    void run('Value', { type: 'setDocumentation', target, documentation, expected });
  };
  const onValue = (documentation: string, version?: string) => {
    if (way === 'selection') {
      edit('Value', data.version, documentationEdit(documentation));
    } else if (way === 'report') {
      report('Value', new Error('The edit could not begin.'));
    } else {
      set(documentation, version);
    }
  };
  return (
    <>
      <Place at={`${went}`}>
        <Control key={shown} stored={data.documentation} version={data.version} onValue={onValue} />
      </Place>
      <button
        type="button"
        onClick={() => {
          setWent(went + 1);
          setShown(shown + 1);
        }}
      >
        Go on
      </button>
      <button
        type="button"
        onClick={() => {
          setShown(shown + 1);
        }}
      >
        Show the control again
      </button>
      <output aria-label="Stored">{data.documentation}</output>
      <button
        type="button"
        onClick={() => {
          const target = { kind: 'concept', id: '1368' } as const;
          void run('Other', { type: 'rename', target, name: 'Insurant', expected: 'v-1' });
        }}
      >
        Edit another
      </button>
      <button
        type="button"
        onClick={() => {
          // As one of a view, which takes no turn behind what waits in another one.
          const target = { kind: 'concept', id: '1368' } as const;
          const rename = { type: 'rename', target, name: 'Insurant', expected: 'v-1' } as const;
          void run('Other', rename, undefined, undefined, 'view:other');
        }}
      >
        Edit in another view
      </button>
      <button
        type="button"
        onClick={() => {
          set(byDefault);
        }}
      >
        Default
      </button>
      <button type="button" onClick={() => void undo()}>
        Undo
      </button>
      <button
        type="button"
        onClick={() => {
          // A gesture of a view that waits before its edit reaches the stack, until it is let go.
          const come = new Promise<void>((resolve) => {
            ends.current.push(resolve);
          });
          ends.current.push(queueBehind({}, () => ({ come, end: () => undefined })));
        }}
      >
        Wait in a view
      </button>
      <button
        type="button"
        onClick={() => {
          for (const end of ends.current.splice(0)) {
            end();
          }
        }}
      >
        Wait no more
      </button>
      <button type="button" onClick={hold}>
        Hold the reads
      </button>
      <button
        type="button"
        onClick={() => {
          notice('Something');
        }}
      >
        Tell something
      </button>
    </>
  );
}

function Rests() {
  return <output aria-label="Rests">{useEditingRest()}</output>;
}

function Notices() {
  return useEditingStatus().notices.map(({ id, text }) => (
    <p key={id} role="alert">
      {text}
    </p>
  ));
}

/** The picker moves to the value, or it is typed, over another one first. */
function typeIn(field: HTMLInputElement, value: string) {
  for (const each of [field.type === 'color' ? '#eeeeee' : '1', value]) {
    fireEvent.input(field, { target: { value: each } });
  }
}

/** The picker closes, or Enter is pressed. */
function applyIn(field: HTMLInputElement) {
  if (field.type === 'color') {
    fireEvent.change(field);
  } else {
    fireEvent.keyDown(field, { key: 'Enter' });
  }
}

/** Waits until a value is stored and read. */
async function storedAndRead(value: string) {
  await waitFor(() => {
    expect(screen.getByLabelText('Stored').textContent).toBe(value);
  });
}

/** What is chosen or typed comes to nothing: Escape in the picker or a text, or Enter on no whole number. */
function giveUpIn(field: HTMLInputElement) {
  if (field.type === 'color') {
    const opened = field.value;
    fireEvent.click(field);
    typeIn(field, opened);
  } else if (field.type === 'text') {
    typeIn(field, 'Who');
    fireEvent.keyDown(field, { key: 'Escape' });
  } else {
    typeIn(field, '1.9');
    applyIn(field);
  }
}

interface ShowOptions {
  readonly canEdit?: boolean;
  readonly way?: Way;
}

/** Shows a control with a stored value. */
async function showControl(
  Control: ComponentType<ControlProps>,
  stored: string,
  { canEdit = true, way = 'run' }: ShowOptions = {},
) {
  const api = appApi(stored);
  const { client } = renderWithProviders(
    <EditingProvider modelId={MODEL} canEdit={canEdit}>
      <Panel Control={Control} way={way} byDefault={stored} />
      <Rests />
      <Notices />
    </EditingProvider>,
  );
  const field = await screen.findByLabelText<HTMLInputElement>('Value');
  /** Every value that the control was given to show, however short it showed. */
  const given: string[] = [];
  const own = Object.getOwnPropertyDescriptor(field, 'value');
  Object.defineProperty(field, 'value', {
    configurable: true,
    get: () => own?.get?.call(field) as string,
    set: (value: string) => {
      given.push(value);
      own?.set?.call(field, value);
    },
  });
  const rests = () => Number(screen.getByLabelText('Rests').textContent);
  const type = (value: string) => {
    typeIn(field, value);
  };
  const apply = () => {
    applyIn(field);
  };
  return {
    api,
    field,
    given,
    type,
    apply,
    choose: (value: string) => {
      type(value);
      apply();
    },
    press: (name: string) => {
      fireEvent.click(screen.getByRole('button', { name }));
    },
    sent: async (...values: string[]) => {
      await waitFor(() => {
        expect(api.sent).toEqual(values);
      });
    },
    /** Holds the reads back, and answers what lets them go and waits until the editing rests. */
    holdReads: () => {
      const held = gate();
      api.readsAfter = held.passed;
      const reads = api.reads;
      return {
        begun: () =>
          waitFor(() => {
            expect(api.reads).toBeGreaterThan(reads);
          }),
        end: async () => {
          const before = rests();
          api.readsAfter = undefined;
          held.open();
          await waitFor(() => {
            expect(rests()).toBeGreaterThan(before);
          });
          // The control follows in an effect of that render, which ends with this.
          await act(() => Promise.resolve());
        },
      };
    },
    /** Someone else changes the value, and a read brings it. */
    changedElsewhere: async (value: string) => {
      api.stored = value;
      void client.invalidateQueries({ queryKey: queryKeys.concept(MODEL, CLIENT) });
      await waitFor(() => {
        expect(screen.getByLabelText('Stored').textContent).toBe(value);
      });
    },
  };
}

const [A, B, C] = ['Who buys.', 'Who pays.', 'Who asks.'];
const SWATCH = {
  name: 'a swatch',
  Control: Swatch,
  a: '#aaaaaa',
  b: '#bbbbbb',
  c: '#cccccc',
  part: '#dddddd',
};
const NUMBER = {
  name: 'a number field',
  Control: NumberControl,
  a: '10',
  b: '200',
  c: '30',
  part: '20',
};
const TEXT = { name: 'a text field', Control: TextControl, a: A, b: B, c: C, part: 'Who' };
const CONTROLS = [SWATCH, NUMBER, TEXT];
/** Those that show the stored value again after every refusal. */
const VALUES = [SWATCH, NUMBER];
/** Those whose edit expects the version of what they showed when the typing began. */
const TYPED = [NUMBER, TEXT];

describe.each(CONTROLS)('what $name shows around an edit (#305)', ({ Control, a, b, c, part }) => {
  const show = (options?: ShowOptions) => showControl(Control, a, options);

  it('is the value applied until the read after the edit is in, never the one before', async () => {
    const { choose, sent, holdReads, field, given } = await show();
    const reads = holdReads();
    choose(b);
    await sent(b);
    await reads.begun();
    expect(field.value).toBe(b);
    await reads.end();
    expect(field.value).toBe(b);
    expect(given).not.toContain(a);
  });

  it('is the stored value when the read brings the one from before', async () => {
    const { api, choose, holdReads, field } = await show();
    api.outcomes.push({ outcome: 'overtaken' });
    const reads = holdReads();
    choose(b);
    await reads.begun();
    expect(field.value).toBe(b);
    await reads.end();
    expect(field.value).toBe(a);
  });

  it('is what the read brings after a refusal that reads the model again', async () => {
    const { api, choose, field } = await show();
    api.outcomes.push({ outcome: 'conflict' });
    api.stored = c;
    choose(b);
    await waitFor(() => {
      expect(field.value).toBe(c);
    });
  });

  it('is the stored value at once after such a refusal, before its reads end', async () => {
    const { api, choose, holdReads, field } = await show();
    api.outcomes.push({ outcome: 'conflict' });
    api.stored = c;
    const reads = holdReads();
    choose(b);
    await screen.findByRole('alert');
    await reads.begun();
    await waitFor(() => {
      expect(field.value).toBe(a);
    });
    await reads.end();
    expect(field.value).toBe(c);
  });

  it('is the value applied until the reads end when the outcome of its edit is not known', async () => {
    const { api, choose, holdReads, field, given } = await show();
    api.outcomes.push({ outcome: 'unknown' });
    api.stored = b;
    const reads = holdReads();
    choose(b);
    await screen.findByRole('alert');
    await reads.begun();
    expect(field.value).toBe(b);
    await reads.end();
    expect(field.value).toBe(b);
    expect(given).not.toContain(a);
  });

  it('is the value applied last after something given up before the read, and follows later reads', async () => {
    const { api, choose, sent, holdReads, changedElsewhere, field } = await show();
    const reads = holdReads();
    choose(b);
    await sent(b);
    giveUpIn(field);
    expect(field.value).toBe(b);
    await reads.end();
    await changedElsewhere(c);
    expect(field.value).toBe(c);
    expect(api.sent).toEqual([b]);
  });

  it('applies as the user goes on, also when it is the value from before an edit that is not read yet (#571)', async () => {
    const { choose, type, press, sent, holdReads } = await show();
    const reads = holdReads();
    choose(b);
    await sent(b);
    type(a);
    press('Go on');
    await sent(b, a);
    await reads.end();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('is not told as dropped when it was applied already (#571)', async () => {
    const { api, choose, type, press, sent, holdReads } = await show();
    const reads = holdReads();
    choose(b);
    await sent(b);
    type(b);
    press('Show the control again');
    expect(screen.queryByRole('alert')).toBeNull();
    await reads.end();
    expect(api.sent).toEqual([b]);
  });

  it('is told of when it is dropped, also when it is the value from before such an edit (#571)', async () => {
    const { api, choose, type, press, sent, holdReads } = await show();
    const reads = holdReads();
    choose(b);
    await sent(b);
    type(a);
    press('Show the control again');
    expect(screen.getByRole('alert').textContent).toContain(`Value "${a}"`);
    await reads.end();
    expect(api.sent).toEqual([b]);
  });

  it('is what is being typed or chosen while an edit is refused, and the refused value can be sent again', async () => {
    const { api, choose, type, apply, sent, field } = await show();
    const answer = gate();
    api.outcomes.push({ outcome: 'refused', after: answer.passed });
    choose(b);
    await sent(b);
    type(part);
    answer.open();
    await screen.findByRole('alert');
    expect(field.value).toBe(part);
    type(b);
    apply();
    await sent(b, b);
  });

  it('is the newer value while an older edit is refused', async () => {
    const { api, choose, sent, field, given } = await show();
    const answer = gate();
    api.outcomes.push({ outcome: 'refused' }, { outcome: 'made', after: answer.passed });
    choose(b);
    choose(c);
    await screen.findByRole('alert');
    await sent(b, c);
    expect(field.value).toBe(c);
    answer.open();
    await waitFor(() => {
      expect(screen.getByLabelText('Stored').textContent).toBe(c);
    });
    expect(field.value).toBe(c);
    expect(given).not.toContain(a);
  });

  it('is still the value of an edit that was made when the refusal of another reads the model again', async () => {
    const { api, choose, press, sent, holdReads, field, given } = await show();
    api.outcomes.push({ outcome: 'made' }, { outcome: 'conflict' });
    const reads = holdReads();
    choose(b);
    press('Edit another');
    await sent(b, 'other');
    await screen.findByRole('alert');
    expect(field.value).toBe(b);
    await reads.end();
    expect(field.value).toBe(b);
    expect(given).not.toContain(a);
  });

  it('is the stored value after an undo before the read', async () => {
    const { choose, press, sent, holdReads, field } = await show();
    const reads = holdReads();
    choose(b);
    await sent(b);
    press('Undo');
    await sent(b, a);
    await reads.end();
    expect(field.value).toBe(a);
  });

  it("is another user's value once it is read, but not over what is being typed or chosen", async () => {
    const { changedElsewhere, type, apply, sent, field } = await show();
    await changedElsewhere(c);
    expect(field.value).toBe(c);
    type(b);
    await changedElsewhere(a);
    expect(field.value).toBe(b);
    apply();
    await sent(b);
  });

  it('is an edit again for the value from before, before the read after the edit', async () => {
    const { choose, apply, sent, holdReads, field } = await show();
    const reads = holdReads();
    choose(b);
    // The value applied last is not an edit again, whether the browser reports it once more, as after
    // Enter, or the user types or chooses it again.
    apply();
    choose(b);
    await sent(b);
    choose(a);
    expect(field.value).toBe(a);
    await sent(b, a);
    await reads.end();
    expect(field.value).toBe(a);
  });

  it('is an edit again for the value applied last when another edit of it came in between', async () => {
    const { choose, press, sent, holdReads, field } = await show();
    const reads = holdReads();
    choose(b);
    press('Default');
    choose(b);
    await sent(b, a, b);
    await reads.end();
    expect(field.value).toBe(b);
  });

  it('is an edit also for the value read last, in a control shown before the read after an edit', async () => {
    const { choose, press, sent, holdReads } = await show();
    const reads = holdReads();
    choose(b);
    await reads.begun();
    press('Show the control again');
    const again = screen.getByLabelText<HTMLInputElement>('Value');
    expect(again.value).toBe(a);
    typeIn(again, a);
    applyIn(again);
    await sent(b, a);
    await reads.end();
    expect(again.value).toBe(a);
  });

  it('is no edit for the stored value once the editing is at rest', async () => {
    const { choose, sent, holdReads } = await show();
    const reads = holdReads();
    choose(a);
    choose(b);
    await reads.begun();
    await reads.end();
    choose(b);
    choose(c);
    await sent(b, c);
  });

  it('is the value applied while its edit waits for its turn behind a gesture (#510)', async () => {
    const { api, choose, press, sent, field, given, holdReads } = await show();
    press('Wait in a view');
    choose(b);
    // Another edit is refused meanwhile, or a message comes: each time the editing comes to rest.
    press('Tell something');
    await screen.findByRole('alert');
    await act(() => Promise.resolve());
    expect(field.value).toBe(b);
    expect(api.sent).toEqual([]);
    const reads = holdReads();
    press('Wait no more');
    await sent(b);
    await reads.begun();
    await reads.end();
    expect(field.value).toBe(b);
    expect(given).not.toContain(a);
  });

  it('is an edit again after another edit of it, while all of them wait behind a gesture (#510)', async () => {
    const { choose, press, sent, field } = await show();
    press('Wait in a view');
    choose(b);
    press('Default');
    choose(b);
    press('Wait no more');
    await sent(b, a, b);
    await waitFor(() => {
      expect(screen.getByLabelText('Stored').textContent).toBe(b);
    });
    expect(field.value).toBe(b);
  });

  it('is the value that waits behind a gesture, and not another one that is read meanwhile (#510)', async () => {
    const { choose, press, sent, field, changedElsewhere } = await show();
    press('Wait in a view');
    choose(b);
    await changedElsewhere(c);
    expect(field.value).toBe(b);
    press('Wait no more');
    await sent(b);
  });

  it('is the value applied while a gesture holds the read after the edit back', async () => {
    const { choose, press, sent, field } = await show();
    press('Hold the reads');
    choose(b);
    await sent(b);
    // A message that comes after the edit, which is not read yet.
    press('Tell something');
    await screen.findByRole('alert');
    expect(field.value).toBe(b);
  });

  it('is an edit again after an Undo of it, while both wait behind a gesture (#573)', async () => {
    const { choose, press, sent, field } = await show();
    press('Wait in a view');
    choose(b);
    press('Undo');
    choose(b);
    press('Wait no more');
    await sent(b, a, b);
    await storedAndRead(b);
    expect(field.value).toBe(b);
  });

  it('is the value applied while its edit waits, and another edit is stored and read (#573)', async () => {
    const { api, choose, press, sent, field, given } = await show();
    press('Wait in a view');
    choose(b);
    press('Edit in another view');
    await sent('other');
    await waitFor(() => {
      expect(api.reads).toBe(2);
    });
    await readsSettled();
    expect(field.value).toBe(b);
    // Leaving the field once more is no second edit.
    fireEvent.focus(field);
    fireEvent.blur(field);
    press('Wait no more');
    await sent('other', b);
    await storedAndRead(b);
    expect(field.value).toBe(b);
    expect(given).not.toContain(a);
  });

  it('is the value applied also when the editing came to rest just before (#573)', async () => {
    const { type, apply, press, sent, holdReads, field, given } = await show();
    type(b);
    const reads = holdReads();
    act(() => {
      press('Tell something');
      apply();
    });
    await sent(b);
    await reads.begun();
    await reads.end();
    expect(field.value).toBe(b);
    expect(given).not.toContain(a);
  });

  it("is another user's value over the one applied and read only once the edits that wait are done", async () => {
    const { choose, press, sent, changedElsewhere, field } = await show();
    choose(b);
    press('Wait in a view');
    press('Edit another');
    await storedAndRead(b);
    await changedElsewhere(c);
    expect(field.value).toBe(b);
    press('Wait no more');
    await sent(b, 'other');
    await waitFor(() => {
      expect(field.value).toBe(c);
    });
  });
});

describe.each(VALUES)('what $name shows after no edit (#305)', ({ Control, a, b }) => {
  const show = (options?: ShowOptions) => showControl(Control, a, options);

  it('is the stored value after a refusal that reads nothing again; the same can be sent again', async () => {
    const { api, choose, sent, field } = await show();
    api.outcomes.push({ outcome: 'refused' });
    choose(b);
    await waitFor(() => {
      expect(field.value).toBe(a);
    });
    expect(api.reads).toBe(1);
    choose(b);
    await sent(b, b);
  });

  it.each([
    { edit: "a reader's edit", canEdit: false, way: 'run' as const },
    { edit: "a reader's edit of the selection", canEdit: false, way: 'selection' as const },
    { edit: 'an edit that could not begin', canEdit: true, way: 'report' as const },
  ])('is the stored value after $edit, which never reached the stack', async ({ canEdit, way }) => {
    const { api, choose, field } = await show({ canEdit, way });
    choose(b);
    await screen.findByRole('alert');
    await waitFor(() => {
      expect(field.value).toBe(a);
    });
    expect(api.sent).toEqual([]);
  });
});

describe.each(TYPED)(
  'the version that an edit of $name expects (#573)',
  ({ Control, a, b, c, part }) => {
    it('is that of the value shown, so that a change of another user that was not shown conflicts', async () => {
      const { api, choose, press, sent, changedElsewhere, field } = await showControl(Control, a);
      api.outcomes.push({ outcome: 'conflict' }, { outcome: 'conflict' });
      press('Wait in a view');
      choose(b);
      await changedElsewhere(c);
      // The typing goes on from the value that waits, and not from the one read.
      expect(field.value).toBe(b);
      choose(part);
      press('Wait no more');
      await sent(b, part);
      expect(api.expected).toEqual([versionOf(a), versionOf(a)]);
      await waitFor(() => {
        expect(field.value).toBe(c);
      });
      // And from here on it is the one read.
      choose(b);
      await sent(b, part, b);
      expect(api.expected.at(-1)).toBe(versionOf(c));
    });

    it('is that of the value applied once this is read back, also while another edit waits', async () => {
      const { api, choose, press, sent, field } = await showControl(Control, a);
      choose(b);
      press('Wait in a view');
      press('Edit another');
      await storedAndRead(b);
      expect(field.value).toBe(b);
      choose(part);
      press('Wait no more');
      await sent(b, 'other', part);
      expect(api.expected).toEqual([versionOf(a), versionOf(b)]);
    });
  },
);

describe('a number field by itself (#305)', () => {
  /** Shows the field with a number stored, between 0 and 255. */
  async function showNumber(stored: string) {
    const api = appApi(stored);
    const { client } = renderWithProviders(
      <EditingProvider modelId={MODEL} canEdit>
        <Panel Control={NumberControl} way="run" byDefault={stored} />
      </EditingProvider>,
    );
    return { api, client, field: await screen.findByLabelText<HTMLInputElement>('Value') };
  }

  it('follows the stored number again when it was typed back to what it was and left', async () => {
    const { api, client, field } = await showNumber('10');
    typeIn(field, '10');
    fireEvent.blur(field);
    api.stored = '30';
    void client.invalidateQueries({ queryKey: queryKeys.concept(MODEL, CLIENT) });
    await waitFor(() => {
      expect(field.value).toBe('30');
    });
    expect(api.sent).toEqual([]);
  });

  it('shows the nearest bound for a number beyond it, also when that is the stored number', async () => {
    const { api, field } = await showNumber('255');
    typeIn(field, '300');
    expect(field.value).toBe('300');
    applyIn(field);
    expect(field.value).toBe('255');
    expect(api.sent).toEqual([]);
  });
});

describe('a text field by itself (#573)', () => {
  /** Shows the field with an edit applied that will be refused for a reason that reads nothing again. */
  const showRefused = async () => {
    const shown = await showControl(TextControl, A);
    const answer = gate();
    shown.api.outcomes.push({ outcome: 'refused', after: answer.passed });
    shown.choose(B);
    await shown.sent(B);
    const refuse = async () => {
      answer.open();
      await screen.findByRole('alert');
      await act(() => Promise.resolve());
      expect(shown.field.value).toBe(B);
    };
    return { ...shown, refuse };
  };

  it('keeps a refused text, which Enter sends again, and leaving the field alone does not', async () => {
    const { api, refuse, apply, sent, field } = await showRefused();
    await refuse();
    expect(api.reads).toBe(1);
    fireEvent.focus(field);
    fireEvent.blur(field);
    apply();
    await sent(B, B);
    await storedAndRead(B);
    expect(field.value).toBe(B);
  });

  it('keeps a refused text until something is read again after an edit, or another text is stored', async () => {
    const { refuse, press, field } = await showRefused();
    await refuse();
    press('Tell something');
    await act(() => Promise.resolve());
    expect(field.value).toBe(B);
    press('Edit another');
    await waitFor(() => {
      expect(field.value).toBe(A);
    });
    cleanup();
    const another = await showRefused();
    await another.refuse();
    await another.changedElsewhere(C);
    expect(another.field.value).toBe(C);
  });

  it.each([
    { how: 'by Enter alone', again: applyIn },
    {
      how: 'typed again and left',
      again: (field: HTMLInputElement) => {
        typeIn(field, B);
        fireEvent.blur(field);
      },
    },
  ])('sends a refused text again $how, also while another edit waits', async ({ again }) => {
    const { refuse, press, sent, field } = await showRefused();
    press('Wait in a view');
    press('Edit another');
    await refuse();
    again(field);
    // One edit, also when the field is left after it.
    fireEvent.focus(field);
    fireEvent.blur(field);
    press('Wait no more');
    await sent(B, 'other', B);
    await storedAndRead(B);
    expect(field.value).toBe(B);
  });

  it('makes no edit by Enter of a stored text that nobody typed, while another edit waits', async () => {
    const { api, apply, press, sent } = await showControl(TextControl, A);
    press('Wait in a view');
    press('Edit another');
    apply();
    press('Wait no more');
    await sent('other');
    await readsSettled();
    expect(api.sent).toEqual(['other']);
  });
});
