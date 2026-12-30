// @vitest-environment happy-dom

// Two quick changes of two parts of one value that is stored as a whole (#570), at each place of both
// shells that changes such a part: the ARM settings and the appearance defaults of the model, the options
// of a legend, the line and the arrows of a plain connection, and the font with its colour. The app-api of
// this test keeps the values as they are stored and refuses an edit that expects another version, as the
// real one does; the test holds back its answers and its reads, so that the second change is made before the
// first one is answered, or before it is read. Then the two that the comment of the issue adds: a default
// colour chosen over a change by someone else, and a text of a property from before a change that is not
// read yet, which takes that change back, as a figure, an alignment, or an image chosen again does.

import { focusManager, useQuery } from '@tanstack/react-query';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Operation, OperationRequest } from '@webarchi/app-api-client';
import {
  componentKindOf,
  readFormat,
  writeFormats,
  type FormatName,
  type Formats,
} from '@webarchi/core';
import { http, HttpResponse } from 'msw';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';

import { viewQuery } from '../src/api/queries.ts';
import { EditingProvider } from '../src/editing/EditingContext.tsx';
import { Notices, UndoRedo } from '../src/editing/EditingControls.tsx';
import { ModelDetails } from '../src/touch/ObjectDetails.tsx';
import { PropertyList } from '../src/touch/PropertyList.tsx';
import { StyleDetails } from '../src/touch/StyleFields.tsx';
import { ComponentDetails } from '../src/touch/ViewDetails.tsx';
import { findComponent } from '../src/views/componentEdits.ts';
import { PropertiesPanel } from '../src/workbench/properties/PropertiesPanel.tsx';
import {
  useWorkbench,
  WorkbenchProvider,
  type Selected,
} from '../src/workbench/WorkbenchContext.tsx';
import * as fixtures from './fixtures/archisurance.ts';
import * as recorded from './fixtures/operations.ts';
import { gate, type Gate } from './gate.ts';
import { OWNER, readsSettled, renderWithProviders, server, useFixtureServer } from './render.tsx';

useFixtureServer();
afterEach(() => {
  cleanup();
  focusManager.setFocused(undefined);
});

const MODEL = fixtures.MODEL_ID;
const LAYERED = '4056';
const CLIENT = '1337';
/** The object of Client in the Layered View. */
const FIGURE = '4071';

type Single = Exclude<Operation, { type: 'compound' }>;
interface Property {
  readonly key: string;
  readonly value: string;
}
type Fields = Record<string, unknown>;

/** The model, the Layered View with two legends and a plain connection, and Client, as stored. */
function appApi() {
  const view = structuredClone(fixtures.views[LAYERED]);
  const client = fixtures.concepts[CLIENT];
  if (view === undefined || client === undefined) {
    throw new Error('The fixtures lack the Layered View or Client.');
  }
  const legend = (id: string, value: string, x: number) => ({
    eClass: 'DiagramModelNote',
    id,
    name: 'Legend',
    features: [{ eClass: 'Feature', name: 'legend', value }],
    bounds: { eClass: 'Bounds', x, y: 20, width: 210, height: 320 },
  });
  (view.view as unknown as { children: Fields[] }).children.push(
    legend('legend-1', 'display=13,rows=10,offset=5,color=2,sort=0', 900),
    legend('legend-2', 'display=15,rows=15,offset=0,color=1,sort=1', 1200),
    {
      eClass: 'DiagramModelNote',
      id: 'note-1',
      content: 'A note',
      features: [],
      bounds: { eClass: 'Bounds', x: 1500, y: 20, width: 185, height: 80 },
      sourceConnections: [
        {
          eClass: 'DiagramModelConnection',
          id: 'plain-1',
          source: 'note-1',
          target: FIGURE,
          type: 0,
          features: [],
          bendpoints: [],
        },
      ],
    },
    {
      eClass: 'DiagramModelImage',
      id: 'image-1',
      imagePath: 'images/small.png',
      features: [],
      bounds: { eClass: 'Bounds', x: 1800, y: 20, width: 200, height: 150 },
    },
  );
  const stored = {
    model: { arm: fixtures.model.arm, appearance: fixtures.model.appearance },
    properties: [{ key: 'Owner', value: 'Sales' }] as readonly Property[],
    /** How often someone else changed something else of the object that the test edits. */
    elsewhere: 0,
  };
  const componentOf = (id: string): Fields => {
    const found = findComponent(view.view, id);
    if (found === undefined) {
      throw new Error(`No component ${id}`);
    }
    return found;
  };
  const kindOf = (id: string) =>
    componentKindOf(componentOf(id), id === FIGURE ? 'BusinessActor' : undefined);

  /** The version of an object follows from its content, so an Undo gives it the earlier one again. */
  const versions = new Map<string, string>();
  const versionOf = (target: { readonly kind: string; readonly id?: string }): string => {
    const text = JSON.stringify([
      target,
      stored.elsewhere,
      target.kind === 'model'
        ? stored.model
        : target.kind === 'concept'
          ? stored.properties
          : // The components inside it have versions of their own.
            { ...componentOf(target.id ?? ''), children: undefined },
    ]);
    const known = versions.get(text) ?? `version ${String(versions.size + 1)}`;
    versions.set(text, known);
    return known;
  };

  /** Stores an operation; the answer is its inverse, without the version that it expects. */
  const store = (operation: Single): Record<string, unknown> => {
    switch (operation.type) {
      case 'setArmSettings': {
        const { arm } = stored.model;
        stored.model = { ...stored.model, arm: operation.settings };
        return { settings: arm };
      }
      case 'setAppearanceDefaults': {
        const { appearance } = stored.model;
        stored.model = { ...stored.model, appearance: operation.defaults };
        return { defaults: appearance };
      }
      case 'setFormat': {
        const component = componentOf(operation.target.id);
        const kind = kindOf(operation.target.id);
        const names = Object.keys(operation.formats) as FormatName[];
        const formats = Object.fromEntries(
          names.map((name) => [name, readFormat(component, kind, name)]),
        );
        const next = writeFormats({ ...component }, kind, operation.formats as Formats);
        for (const key of Object.keys(component)) {
          if (!(key in next)) {
            Reflect.deleteProperty(component, key);
          }
        }
        Object.assign(component, next);
        return { formats, restore: true };
      }
      case 'setProperty': {
        const before = stored.properties[operation.index];
        const { key, value } = { ...before, ...operation } as Property;
        stored.properties = stored.properties.map((each, index) =>
          index === operation.index ? { key, value } : each,
        );
        return { ...before };
      }
      default:
        throw new Error(`The test stores no ${operation.type}`);
    }
  };

  const api = {
    stored,
    /** The format of a component as stored. */
    format: <Name extends FormatName>(id: string, name: Name) =>
      readFormat(componentOf(id), kindOf(id), name),
    /** The label of each edit is the shell's; what was sent, and the answers other than a success. */
    sent: [] as Operation[],
    refusals: [] as number[],
    /** What the answers to come wait for, one each. */
    answers: [] as Gate[],
    /** What the reads to come wait for. */
    reads: undefined as Gate | undefined,
    /** Someone else gives the object back what the last edit changed. */
    giveBack: () => undefined as unknown,
    /** Someone else changes another part of every object. */
    byAnother: () => {
      stored.elsewhere += 1;
    },
    /** The next edit is refused for what it holds, whatever version it expects. */
    refuseNext: false,
    /** The next edit gets no answer, and is stored or not. */
    loseNext: undefined as 'stored' | 'not stored' | undefined,
  };
  const targetOf = (operation: Single) =>
    'target' in operation
      ? (operation.target as { readonly kind: string; readonly id?: string })
      : { kind: 'model' };
  const read = async (body: () => Record<string, unknown>) => {
    await api.reads?.passed;
    return HttpResponse.json(body());
  };
  server.use(
    http.get(`*/api/models/${MODEL}`, () =>
      read(() => ({ ...fixtures.model, ...stored.model, version: versionOf({ kind: 'model' }) })),
    ),
    http.get(`*/api/models/${MODEL}/concepts/${CLIENT}`, () =>
      read(() => ({
        ...client,
        properties: stored.properties,
        version: versionOf({ kind: 'concept', id: CLIENT }),
      })),
    ),
    http.get(`*/api/models/${MODEL}/views/${LAYERED}`, () =>
      read(() => ({
        ...view,
        versions: {
          ...view.versions,
          ...Object.fromEntries(
            [FIGURE, 'legend-1', 'legend-2', 'note-1', 'plain-1', 'image-1'].map((id) => [
              id,
              versionOf({ kind: 'component', id }),
            ]),
          ),
        },
      })),
    ),
    http.get('*/api/models/:modelId/views/:viewId/label-preview', () =>
      HttpResponse.json({ label: '' }),
    ),
    http.get(`*/api/models/${MODEL}/images`, () =>
      HttpResponse.json({
        items: ['images/small.png', 'images/large.svg'].map((path, index) => ({
          path,
          bytes: index + 1,
          used: true,
        })),
      }),
    ),
    http.get(`*/api/models/${MODEL}/image`, () => new HttpResponse(null, { status: 404 })),
    http.get(`*/api/models/${MODEL}/property-keys`, () =>
      HttpResponse.json({ keys: ['Contact', 'Owner', 'Status'] }),
    ),
    http.post(`*/api/models/${MODEL}/operations`, async ({ request }) => {
      const { operation } = (await request.json()) as OperationRequest;
      api.sent.push(operation);
      await api.answers.shift()?.passed;
      if (api.refuseNext) {
        api.refuseNext = false;
        api.refusals.push(400);
        return HttpResponse.json(recorded.fixedFolderError, { status: 400 });
      }
      const lost = api.loseNext;
      api.loseNext = undefined;
      if (lost === 'not stored') {
        return HttpResponse.error();
      }
      const singles = operation.type === 'compound' ? operation.operations : [operation];
      // The first object that is not as expected, as the app-api names it.
      const conflict = singles
        .map((single) => ({
          target: targetOf(single),
          expected: (single as { expected?: string }).expected,
          version: versionOf(targetOf(single)),
        }))
        .find(({ expected, version }) => expected !== version);
      if (conflict !== undefined) {
        api.refusals.push(409);
        return HttpResponse.json(
          { ...recorded.conflictError, conflicts: [conflict] },
          { status: 409 },
        );
      }
      const targets = singles.map((single) => targetOf(single));
      const before = targets.map((target) => versionOf(target));
      const inverses = singles.map((single) => ({ ...single, ...store(single) }));
      if (lost === 'stored') {
        return HttpResponse.error();
      }
      api.giveBack = () => inverses.map((inverse) => store(inverse));
      const after = targets.map((target) => versionOf(target));
      const back = inverses.map((inverse, index) => ({ ...inverse, expected: after[index] }));
      return HttpResponse.json({
        ...recorded.renameResult,
        changed: after.some((version, index) => version !== before[index]),
        versions: targets.map((target, index) => ({ target, version: after[index] })),
        inverse: back.length === 1 ? back[0] : { type: 'compound', operations: back },
      });
    }),
  );
  return api;
}

type Api = ReturnType<typeof appApi>;

function Choose({ selection }: { selection: readonly Selected[] }) {
  const { select } = useWorkbench();
  return (
    <button
      type="button"
      onClick={() => {
        select(selection);
      }}
    >
      Choose
    </button>
  );
}

const model: Selected = { id: MODEL, kind: 'model', type: 'ArchimateModel', label: 'A' };
const client: Selected = {
  id: CLIENT,
  kind: 'element',
  type: 'BusinessActor',
  label: 'Client',
};
const clientInView: Selected = { ...client, component: { viewId: LAYERED, id: FIGURE } };
const component = (id: string, type: string): Selected => ({
  id,
  kind: 'component',
  type,
  label: id,
  component: { viewId: LAYERED, id },
});

/** Opens a tab of the classic shell's properties for a selection, and gives what reads everything again. */
async function classic(tab: string, ...selection: Selected[]) {
  const { client: queries } = renderWithProviders(
    <WorkbenchProvider access={OWNER} modelId={MODEL}>
      <UndoRedo />
      <Notices />
      <Choose selection={selection} />
      <PropertiesPanel />
    </WorkbenchProvider>,
  );
  act(() => {
    fireEvent.click(screen.getByRole('button', { name: 'Choose' }));
  });
  fireEvent.click(await screen.findByRole('tab', { name: tab }));
  await readsSettled();
  return () => queries.invalidateQueries();
}

/** Opens details of the touch shell, and gives what reads everything again. */
async function touch(details: ReactNode) {
  const { client: queries } = renderWithProviders(
    <EditingProvider modelId={MODEL} canEdit>
      <UndoRedo />
      <Notices />
      {details}
    </EditingProvider>,
  );
  await readsSettled();
  return () => queries.invalidateQueries();
}

const modelDetails = <ModelDetails modelId={MODEL} canEdit />;
const propertyList = (
  <PropertyList
    modelId={MODEL}
    object={{ id: CLIENT, kind: 'element', type: 'BusinessActor', label: 'Client' }}
    canEdit
  />
);

function Style({ id }: { id: string }) {
  const { data } = useQuery(viewQuery(MODEL, LAYERED));
  return data === undefined ? null : <StyleDetails modelId={MODEL} content={data} ids={[id]} />;
}

const check = (name: string | RegExp, group?: string) => {
  const place = group === undefined ? screen : within(screen.getByRole('group', { name: group }));
  // The touch shell has two boxes with one name for a legend, that of the concepts first.
  const [box] = place.getAllByRole('checkbox', { name });
  if (box !== undefined) {
    fireEvent.click(box);
  }
};
const choose = (name: string, value: number) => {
  fireEvent.change(screen.getByRole('combobox', { name }), { target: { value: String(value) } });
};
const press = (name: string | RegExp) => {
  fireEvent.click(screen.getByRole('button', { name }));
};
const pickerOf = (label: string | RegExp) => {
  const picker = screen
    .getAllByLabelText<HTMLInputElement>(label)
    .find((each) => each.type === 'color');
  if (picker === undefined) {
    throw new Error(`No colour ${String(label)}`);
  }
  return picker;
};
/** Chooses a colour in a picker, as the browser reports it when it closes. */
const pick = (label: string | RegExp, colour: string) => {
  fireEvent.change(pickerOf(label), { target: { value: colour } });
};
/** The one picker of the classic tab, for the item that is chosen in its list. */
const ITEM_COLOUR = /^Choose the colour of/;
/** Chooses the default colour of an item in the classic tab. */
const pickItem = (item: string, colour: string) => {
  fireEvent.click(screen.getByRole('option', { name: item }));
  pick(ITEM_COLOUR, colour);
};
/** Makes the font bold in the font dialog, and leaves the rest of it as it shows it. */
const makeBold = (open: string | RegExp) => {
  press(open);
  const dialog = screen.getByRole('dialog');
  fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Bold' }));
  fireEvent.click(within(dialog).getByRole('button', { name: 'OK' }));
};
const DERIVED = /^Derive element line colours/;
const NESTED = 'Enable implicit connections in Views for nested elements';
const MOVED = 'Offer to create new relation when moving an element to a new parent element';
const OFFERED = 'Relation types offered when creating new relations:';

/** A place that changes a part of a value: how it opens, its two changes, and what it leaves stored. */
interface Place {
  readonly name: string;
  readonly open: (api: Api) => Promise<() => Promise<void>>;
  readonly first: () => void;
  readonly second: () => void;
  /** The parts that the two changes set, as stored. */
  readonly parts: (api: Api) => readonly [unknown, unknown];
  readonly before: readonly [unknown, unknown];
  readonly after: readonly [unknown, unknown];
}

const colours = {
  parts: (api: Api) =>
    [
      api.stored.model.appearance.fillColours.BusinessActor,
      api.stored.model.appearance.fillColours.BusinessRole,
    ] as const,
  before: [undefined, undefined],
  after: ['#123456', '#654321'],
} as const;
const derived = {
  parts: (api: Api) =>
    [
      api.stored.model.appearance.fillColours.BusinessActor,
      api.stored.model.appearance.deriveElementLineColours,
    ] as const,
  before: [undefined, true],
  after: ['#123456', false],
} as const;
const OWN = '#999999';
/** The second of the default colours goes back to Archi's: it is the model's own at first. */
const setBack = {
  parts: colours.parts,
  before: [undefined, OWN],
  after: ['#123456', undefined],
} as const;
const withOwnColour = (api: Api) => {
  const { appearance } = api.stored.model;
  api.stored.model = {
    ...api.stored.model,
    appearance: { ...appearance, fillColours: { BusinessRole: OWN } },
  };
};
const twoFigures = {
  parts: (api: Api) =>
    [
      api.stored.model.appearance.figures.BusinessActor,
      api.stored.model.appearance.figures.BusinessRole,
    ] as const,
  before: [undefined, undefined],
  after: [1, 1],
} as const;
const lineAndFigure = {
  parts: (api: Api) =>
    [
      api.stored.model.appearance.elementLineColour,
      api.stored.model.appearance.figures.BusinessActor,
    ] as const,
  before: [null, undefined],
  after: ['#123456', 1],
} as const;
const arm = {
  parts: (api: Api) =>
    [
      api.stored.model.arm.newRelationsTypes.includes('FlowRelationship'),
      api.stored.model.arm.newRelationsTypes.includes('ServingRelationship'),
    ] as const,
  before: [false, false],
  after: [true, true],
} as const;
const armFlags = {
  parts: (api: Api) =>
    [
      api.stored.model.arm.createRelationWhenMovingElement,
      api.stored.model.arm.useNestedConnections,
    ] as const,
  before: [true, true],
  after: [false, false],
} as const;
const legend = {
  parts: (api: Api) => {
    const options = api.format('legend-1', 'legend');
    return [options?.relations, options?.sortMethod] as const;
  },
  before: [false, 0],
  after: [true, 1],
} as const;
const connection = {
  parts: (api: Api) => {
    const type = api.format('plain-1', 'connectionStyle') ?? 0;
    return [type & 6, type & 81] as const;
  },
  before: [0, 0],
  after: [2, 1],
} as const;
const font = {
  parts: (api: Api) => [api.format(FIGURE, 'fontColor'), api.format(FIGURE, 'font')] as const,
  before: [null, null],
  after: ['#123456', expect.stringMatching(/\|1\|/)],
} as const;
/** The default colours of the business elements in the touch shell, whose groups open one at a time. */
const businessColours = async () => {
  const readAll = await touch(modelDetails);
  press('Business elements');
  return readAll;
};

/** Chooses one of the two default figures of an element class. */
const chooseFigure = (elementClass: string, figure: 0 | 1) => {
  const which = figure === 0 ? 'The box with an icon' : 'The figure of the element type';
  fireEvent.click(screen.getByRole('radio', { name: `${elementClass}: ${which}` }));
};

const places: readonly Place[] = [
  {
    name: 'the default colours, classic',
    open: () => classic('Colours', model),
    first: () => {
      pickItem('Business Actor', '#123456');
    },
    second: () => {
      pickItem('Business Role', '#654321');
    },
    ...colours,
  },
  {
    name: 'the default colours, touch',
    open: businessColours,
    first: () => {
      pick('Business Actor', '#123456');
    },
    second: () => {
      pick('Business Role', '#654321');
    },
    ...colours,
  },
  {
    name: 'a default colour and the derived line colours, classic',
    open: () => classic('Colours', model),
    first: () => {
      pickItem('Business Actor', '#123456');
    },
    second: () => {
      check(DERIVED);
    },
    ...derived,
  },
  {
    name: 'a default colour and the derived line colours, touch',
    open: businessColours,
    first: () => {
      pick('Business Actor', '#123456');
    },
    second: () => {
      check(DERIVED);
    },
    ...derived,
  },
  {
    name: 'a default colour and another set back, classic',
    open: (api) => {
      withOwnColour(api);
      return classic('Colours', model);
    },
    first: () => {
      pickItem('Business Actor', '#123456');
    },
    second: () => {
      fireEvent.click(screen.getByRole('option', { name: 'Business Role *' }));
      press('Reset');
    },
    ...setBack,
  },
  {
    name: 'a default colour and another set back, touch',
    open: (api) => {
      withOwnColour(api);
      return businessColours();
    },
    first: () => {
      pick('Business Actor', '#123456');
    },
    second: () => {
      press('Default Business Role');
    },
    ...setBack,
  },
  {
    name: 'two default figures, classic',
    open: () => classic('Figures', model),
    first: () => {
      chooseFigure('Business Actor', 1);
    },
    second: () => {
      chooseFigure('Business Role', 1);
    },
    ...twoFigures,
  },
  {
    name: 'a default line colour and a default figure, touch',
    open: () => touch(modelDetails),
    first: () => {
      pick('Element line colour', '#123456');
    },
    second: () => {
      chooseFigure('Business Actor', 1);
    },
    ...lineAndFigure,
  },
  {
    name: 'two types of one list of the ARM settings, classic',
    open: () => classic('ARM', model),
    first: () => {
      check('Flow relation', OFFERED);
    },
    second: () => {
      check('Serving relation', OFFERED);
    },
    ...arm,
  },
  {
    name: 'two types of one list of the ARM settings, touch',
    open: () => touch(modelDetails),
    first: () => {
      check('Flow relation');
    },
    second: () => {
      check('Serving relation');
    },
    ...arm,
  },
  {
    name: 'two of the ARM settings, classic',
    open: () => classic('ARM', model),
    first: () => {
      check(MOVED);
    },
    second: () => {
      check(NESTED);
    },
    ...armFlags,
  },
  {
    name: 'two of the ARM settings, touch',
    open: () => touch(modelDetails),
    first: () => {
      check(MOVED);
    },
    second: () => {
      check(NESTED);
    },
    ...armFlags,
  },
  {
    name: 'the options of a legend, classic',
    open: () => classic('Legend', component('legend-1', 'DiagramModelLegend')),
    first: () => {
      check('Relationships', 'Concepts');
    },
    second: () => {
      choose('Sort', 1);
    },
    ...legend,
  },
  {
    name: 'the options of a legend, touch',
    open: () =>
      touch(
        <ComponentDetails
          modelId={MODEL}
          viewId={LAYERED}
          componentId="legend-1"
          canEdit
          onOpenView={() => undefined}
        />,
      ),
    first: () => {
      check('Relationships');
    },
    second: () => {
      choose('Sort', 1);
    },
    ...legend,
  },
  {
    name: 'the line and an arrow of a plain connection, classic',
    open: () => classic('Appearance', component('plain-1', 'DiagramModelConnection')),
    first: () => {
      choose('Line Style', 1);
    },
    second: () => {
      choose('Head Arrow', 1);
    },
    ...connection,
  },
  {
    name: 'the line and an arrow of a plain connection, touch',
    open: () => touch(<Style id="plain-1" />),
    first: () => {
      choose('Line Style', 1);
    },
    second: () => {
      choose('Head Arrow', 1);
    },
    ...connection,
  },
  {
    name: 'the font colour and the font dialog, classic',
    open: () => classic('Appearance', clientInView),
    first: () => {
      pick('Choose Font Colour', '#123456');
    },
    second: () => {
      makeBold('Choose the font');
    },
    ...font,
  },
  {
    name: 'the font colour and the font dialog, touch',
    open: () => touch(<Style id={FIGURE} />),
    first: () => {
      pick('Font Colour', '#123456');
    },
    second: () => {
      makeBold(/^Font: /);
    },
    ...font,
  },
];

/** Waits until this many edits, Undos, and Redos have reached the app-api, and none is under way. */
const answered = async (api: Api, sent: number) => {
  await waitFor(() => {
    expect(api.sent).toHaveLength(sent);
    expect(screen.queryByRole('status', { name: /saving/i })).toBeNull();
  });
};

const step = (name: 'Undo' | 'Redo') => {
  press(new RegExp(`^${name}`));
};

/** The reads are held back, so that whatever follows is made on what was read before. */
const holdReads = (api: Api) => {
  const reads = gate();
  api.reads = reads;
  return () => {
    reads.open();
    api.reads = undefined;
  };
};

describe.each(places)(
  'two quick changes: $name',
  ({ open, first, second, parts, before, after }) => {
    const holds = (api: Api, expected: readonly [unknown, unknown]) =>
      waitFor(() => {
        expect(parts(api)).toEqual(expected);
      });
    const [neither, onlyFirst, onlySecond] = [
      before,
      [after[0], before[1]],
      [before[0], after[1]],
    ] as const;

    it.each(['answered', 'read'] as const)(
      'are both stored when the first is not %s yet, and Undo takes them back one by one',
      async (until) => {
        const api = appApi();
        await open(api);
        expect(parts(api)).toEqual(neither);
        const answer = gate();
        if (until === 'answered') {
          api.answers.push(answer);
        }
        const readAgain = holdReads(api);
        first();
        if (until === 'read') {
          await holds(api, onlyFirst);
        }
        second();
        answer.open();
        await holds(api, after);

        // Before any read, and one edit each.
        await answered(api, 2);
        step('Undo');
        await holds(api, onlyFirst);
        step('Undo');
        await holds(api, neither);
        readAgain();
        await readsSettled();
        step('Redo');
        await holds(api, onlyFirst);
        step('Redo');
        await holds(api, after);
        expect(api.refusals).toEqual([]);
        expect(screen.queryByRole('alert')).toBeNull();
      },
    );

    it('are both stored when the second is made again right after its Undo', async () => {
      const api = appApi();
      await open(api);
      const readAgain = holdReads(api);
      first();
      second();
      await holds(api, after);
      step('Undo');
      await holds(api, onlyFirst);
      second();
      await holds(api, after);
      expect(api.refusals).toEqual([]);
      readAgain();
    });

    it('leave the second alone when the first is refused while it waits', async () => {
      const api = appApi();
      await open(api);
      const answer = gate();
      api.answers.push(answer);
      api.refuseNext = true;
      const readAgain = holdReads(api);
      first();
      second();
      answer.open();
      await holds(api, onlySecond);
      expect(api.refusals).toEqual([400]);
      step('Undo');
      await holds(api, neither);
      readAgain();
    });

    it.each(['stored', 'not stored'] as const)(
      'take nothing back when the first gets no answer and is %s',
      async (outcome) => {
        const api = appApi();
        await open(api);
        const answer = gate();
        api.answers.push(answer);
        api.loseNext = outcome;
        const readAgain = holdReads(api);
        first();
        second();
        answer.open();
        await answered(api, 2);
        // Stored, the second meets it as a change that the control did not show.
        await holds(api, outcome === 'stored' ? onlyFirst : onlySecond);
        expect(api.refusals).toEqual(outcome === 'stored' ? [409] : []);
        readAgain();
        await readsSettled();
      },
    );

    it('are both kept when the first is taken back by an Undo that got no answer', async () => {
      const api = appApi();
      await open(api);
      first();
      await holds(api, onlyFirst);
      await answered(api, 1);
      await readsSettled();
      api.loseNext = 'stored';
      step('Undo');
      await holds(api, neither);
      await answered(api, 2);
      await readsSettled();
      second();
      await holds(api, onlySecond);
      expect(api.refusals).toEqual([]);
    });

    it('meet a change of the same object by someone else between them as a conflict', async () => {
      const api = appApi();
      await open(api);
      const readAgain = holdReads(api);
      first();
      await holds(api, onlyFirst);
      api.byAnother();
      second();
      await waitFor(() => {
        expect(api.refusals).toEqual([409]);
      });
      expect(parts(api)).toEqual(onlyFirst);
      expect(await screen.findByRole('alert')).toBeTruthy();
      // It is read again, and then made on what is stored.
      readAgain();
      await readsSettled();
      second();
      await holds(api, after);
      expect(api.stored.elsewhere).toBe(1);
    });

    it('go on after one conflict when someone else gave the object back what it held', async () => {
      const api = appApi();
      const readAll = await open(api);
      first();
      await holds(api, onlyFirst);
      await answered(api, 1);
      // The object has the version again that the first change replaced.
      api.giveBack();
      await act(readAll);
      await readsSettled();
      second();
      await waitFor(() => {
        expect(api.refusals).toEqual([409]);
      });
      await answered(api, 2);
      await readsSettled();
      second();
      await holds(api, onlySecond);
      expect(api.refusals).toEqual([409]);
    });
  },
);

it('the options of several legends each get both changes, on the options of the one that shows', async () => {
  const api = appApi();
  await classic(
    'Legend',
    component('legend-1', 'DiagramModelLegend'),
    component('legend-2', 'DiagramModelLegend'),
  );
  const readAgain = holdReads(api);
  check('Relationships', 'Concepts');
  choose('Sort', 1);
  const both = { ...api.format('legend-1', 'legend'), relations: true, sortMethod: 1 };
  await waitFor(() => {
    expect(api.format('legend-1', 'legend')).toEqual(both);
    expect(api.format('legend-2', 'legend')).toEqual(both);
  });
  expect(api.refusals).toEqual([]);
  readAgain();
});

describe.each<[string, Place['open'], string | RegExp, () => void]>([
  [
    'classic',
    () => classic('Colours', model),
    ITEM_COLOUR,
    () => {
      fireEvent.click(screen.getByRole('option', { name: 'Business Actor' }));
    },
  ],
  ['touch', businessColours, 'Business Actor', () => undefined],
])('a default colour, %s', (_shell, open, label, choose_) => {
  it('conflicts with a change by someone else that the swatch did not show when the choice began', async () => {
    const api = appApi();
    const readAll = await open(api);
    choose_();
    fireEvent.input(pickerOf(label), { target: { value: '#111111' } });
    api.byAnother();
    await act(readAll);
    await readsSettled();
    pick(label, '#123456');
    await waitFor(() => {
      expect(api.refusals).toEqual([409]);
    });
    expect(api.stored.model.appearance.fillColours).toEqual({});
    expect(await screen.findByRole('alert')).toBeTruthy();
    await readsSettled();
    // The next choice begins on what is shown now.
    pick(label, '#123456');
    await waitFor(() => {
      expect(api.stored.model.appearance.fillColours).toEqual({ BusinessActor: '#123456' });
    });
  });
});

const texts = {
  key: { changed: 'Holder', before: 'Owner' },
  value: { changed: 'Marketing', before: 'Sales' },
} as const;
type Part = keyof typeof texts;
/** The field of the name or the value of the one property, opened in the classic table. */
const cellOf = {
  classic: (part: Part) => {
    const at = part === 'key' ? 1 : 2;
    const cell = screen.getByRole('table').querySelectorAll('tbody tr td')[at];
    if (cell === undefined) {
      throw new Error(`No cell of the ${part}`);
    }
    fireEvent.doubleClick(cell);
    return screen.getByRole('combobox', {
      name: part === 'key' ? 'Property name' : 'Property value',
    });
  },
  touch: (part: Part) =>
    screen.getByRole('combobox', {
      name: part === 'key' ? 'Name of property 1' : 'Value of Owner',
    }),
};
const openProperties = {
  classic: () => classic('Properties', client),
  touch: () => touch(propertyList),
};

it.each<[Part, keyof typeof cellOf]>([
  ['value', 'touch'],
  ['key', 'touch'],
  ['value', 'classic'],
  ['key', 'classic'],
])(
  'the %s of a property from before a change that is not read yet takes that change back, %s',
  async (part, shell) => {
    const { changed, before } = texts[part];
    const api = appApi();
    await openProperties[shell]();
    const readAgain = holdReads(api);
    const type = (text: string) => {
      const cell = cellOf[shell](part);
      // The classic cell opens with the text as read, so that the same text is typed over it.
      fireEvent.change(cell, { target: { value: '' } });
      fireEvent.change(cell, { target: { value: text } });
      fireEvent.keyDown(cell, { key: 'Enter' });
    };
    const holds = (text: string) =>
      waitFor(() => {
        expect(api.stored.properties[0]?.[part]).toBe(text);
      });
    type(changed);
    await holds(changed);
    type(before);
    await holds(before);
    await answered(api, 2);
    step('Undo');
    await holds(changed);
    readAgain();
    await readsSettled();
    expect(api.refusals).toEqual([]);
  },
);

it('a cell of the classic table that shows the text from before a change takes nothing back untouched, and is no edit when that text was typed again at rest', async () => {
  const api = appApi();
  await openProperties.classic();
  const enter = (...typed: string[]) => {
    const cell = cellOf.classic('value');
    for (const value of typed) {
      fireEvent.change(cell, { target: { value } });
    }
    fireEvent.keyDown(cell, { key: 'Enter' });
  };
  enter('Marketing', 'Sales');
  const readAgain = holdReads(api);
  enter('Marketing');
  await answered(api, 1);
  enter();
  readAgain();
  await readsSettled();
  expect(api.sent).toHaveLength(1);
  expect(api.stored.properties[0]?.value).toBe('Marketing');
});

/** A control with a choice of several, which shows the first of `values` as stored. */
interface Choice {
  readonly name: string;
  readonly open: () => Promise<unknown>;
  readonly choose: (at: 0 | 1) => Promise<void> | void;
  readonly value: (api: Api) => unknown;
  readonly values: readonly [unknown, unknown];
}

const figureOfClass = {
  choose: (at: 0 | 1) => {
    chooseFigure('Business Actor', at);
  },
  value: (api: Api) => api.stored.model.appearance.figures.BusinessActor ?? 0,
  values: [0, 1],
} as const;
const figureOfObject = {
  choose: (at: 0 | 1) => {
    const chosen = screen.getAllByRole('radio')[at];
    if (chosen !== undefined) {
      fireEvent.click(chosen);
    }
  },
  value: (api: Api) => api.format(FIGURE, 'figure') ?? 0,
  values: [0, 1],
} as const;
const alignment = {
  choose: (at: 0 | 1) => {
    const group = within(screen.getByRole('group', { name: 'Text Alignment' }));
    fireEvent.click(group.getByRole('button', { name: at === 0 ? 'Centre' : 'Left' }));
  },
  value: (api: Api) => api.format(FIGURE, 'textAlignment') ?? 2,
  values: [2, 1],
} as const;
const image = (open: string) => ({
  choose: async (at: 0 | 1) => {
    press(open);
    const gallery = within(await screen.findByRole('dialog', { name: 'My Images' }));
    fireEvent.doubleClick(await gallery.findByRole('option', { name: image(open).values[at] }));
  },
  value: (api: Api) => api.format('image-1', 'imagePath'),
  values: ['images/small.png', 'images/large.svg'] as const,
});

describe.each<Choice>([
  {
    name: 'a default figure, classic',
    open: () => classic('Figures', model),
    ...figureOfClass,
  },
  { name: 'a default figure, touch', open: () => touch(modelDetails), ...figureOfClass },
  {
    name: 'the figure of an object, classic',
    open: () => classic('Figure', clientInView),
    ...figureOfObject,
  },
  {
    name: 'the figure of an object, touch',
    open: () => touch(<Style id={FIGURE} />),
    ...figureOfObject,
  },
  {
    name: 'the alignment of a text, classic',
    open: () => classic('Appearance', clientInView),
    ...alignment,
  },
  {
    name: 'the alignment of a text, touch',
    open: () => touch(<Style id={FIGURE} />),
    ...alignment,
  },
  {
    name: 'an image, classic',
    open: () => classic('Main', component('image-1', 'DiagramModelImage')),
    ...image('Choose an image'),
  },
  {
    name: 'an image, touch',
    open: () => touch(<Style id="image-1" />),
    ...image('Choose…'),
  },
])('a quick choice: $name', ({ open, choose: chosen, value, values }) => {
  const holds = (api: Api, expected: unknown) =>
    waitFor(() => {
      expect(value(api)).toEqual(expected);
    });

  it('is taken back by the one from before it, also before it is read', async () => {
    const api = appApi();
    await open();
    expect(value(api)).toEqual(values[0]);
    const readAgain = holdReads(api);
    await chosen(1);
    await holds(api, values[1]);
    await chosen(0);
    await holds(api, values[0]);
    await answered(api, 2);
    step('Undo');
    await holds(api, values[1]);
    readAgain();
    await readsSettled();
    expect(api.refusals).toEqual([]);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('of what is stored already leaves nothing to undo, and no message', async () => {
    const api = appApi();
    await open();
    await chosen(0);
    await answered(api, 1);
    await readsSettled();
    expect(value(api)).toEqual(values[0]);
    expect(api.refusals).toEqual([]);
    expect(screen.getByRole('button', { name: 'Undo' })).toHaveProperty('disabled', true);
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

it('an image chosen while a connection is selected with the image object is set on that alone (#567)', async () => {
  const api = appApi();
  await classic(
    'Main',
    component('image-1', 'DiagramModelImage'),
    component('plain-1', 'DiagramModelConnection'),
  );
  await image('Choose an image').choose(1);
  await answered(api, 1);
  expect(api.sent).toMatchObject([
    { type: 'setFormat', target: { id: 'image-1' }, formats: { imagePath: 'images/large.svg' } },
  ]);
});

it.each([
  ['classic', () => classic('Main', component('image-1', 'DiagramModelImage')), 'Choose an image'],
  ['touch', () => touch(<Style id="image-1" />), 'Choose…'],
] as const)(
  'the gallery takes an image that the model holds alone, not the missing one of its object: %s',
  async (_shell, open, button) => {
    const api = appApi();
    server.use(
      http.get(`*/api/models/${MODEL}/images`, () =>
        HttpResponse.json({ items: [{ path: 'images/large.svg', bytes: 2, used: true }] }),
      ),
    );
    await open();
    press(button);
    const gallery = within(await screen.findByRole('dialog', { name: 'My Images' }));
    const other = await gallery.findByRole('option', { name: 'images/large.svg' });
    const ok = gallery.getByRole('button', { name: 'OK' });
    expect(ok).toHaveProperty('disabled', true);
    fireEvent.keyDown(gallery.getByRole('slider'), { key: 'Enter' });
    expect(api.sent).toEqual([]);
    fireEvent.click(other);
    fireEvent.click(ok);
    await waitFor(() => {
      expect(api.format('image-1', 'imagePath')).toBe('images/large.svg');
    });
  },
);
