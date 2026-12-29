// Find/Replace in a view (Archi: DiagramEditorFindReplaceProvider). The view is read whole, so it
// is searched here, in the order of `viewFindCandidates` of @webarchi/core:
// - Find selects the next match after the first selected component, forward or backward, and
//   starts again at the other end (findNextEditPart); Find All selects every match;
// - Replace changes the first selected component when its text matches, and otherwise finds the
//   next one (`replaceSelection` is off in Archi); Replace All changes every match, as one
//   "Replace Text", and selects them;
// - what a replace changes (createCommand): the content of a note, or the name that the component
//   shows: its concept's, the view's of a view reference (DiagramModelReference.setName), or its
//   own. A concept that the view shows more than once is renamed once.
// A replace reads the versions of the concepts and views that the components show, then the view
// again, so that it changes the texts as they are, not as they were when the view was read, and a
// rename by someone else after the versions were read conflicts instead of being overwritten
// (ADR-0014).

import type { ObjectVersion, Operation, ViewContent } from '@webarchi/app-api-client';
import {
  findNext,
  matchesInView,
  modelTreeSelection,
  replacedText,
  viewFindCandidates,
  type AnyDiagramModel,
  type ViewFindCandidate,
  type ViewFindSource,
} from '@webarchi/core';
import { useQueryClient } from '@tanstack/react-query';
import { componentIn } from '@webarchi/editing';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { readVersions } from '../editing/operations.ts';
import {
  MAX_REPLACE_ALL,
  setFindProvider,
  type FindParameters,
  type FindProvider,
} from '../model/findReplace.ts';
import { forAnEdit } from '../session/session.ts';

/** An operation of a compound edit. */
type Step = Extract<Operation, { type: 'compound' }>['operations'][number];

/** What a replace changes of a component: a field of its concept, of its view, or of itself. */
export interface Replacement {
  readonly target: { readonly kind: 'concept' | 'view' | 'component'; readonly id: string };
  readonly field: 'name' | 'content';
  readonly value: string;
}

const TEXT_CLASSES = new Set(['DiagramModelNote', 'SketchModelSticky']);

const textOf = (component: Readonly<Record<string, unknown>>, name: string) =>
  typeof component[name] === 'string' ? component[name] : undefined;

const optionsOf = (parameters: FindParameters) => ({
  caseSensitive: parameters.caseSensitive,
  wholeWord: parameters.wholeWord,
});

/**
 * The changes that a replace makes of the components `ids` of a view, as far as their text
 * matches and changes, each target once.
 */
export function viewReplacements(
  view: AnyDiagramModel,
  ids: readonly string[],
  source: ViewFindSource,
  parameters: FindParameters,
): Replacement[] {
  const candidates = new Map(
    viewFindCandidates(view, source, { includeRelations: true }).map((each) => [each.id, each]),
  );
  const seen = new Set<string>();
  return ids.flatMap((id): Replacement[] => {
    const candidate = candidates.get(id);
    const component = componentIn(view as unknown as Record<string, unknown>, id);
    if (
      candidate === undefined ||
      component === undefined ||
      candidate.text === undefined ||
      !matchesInView(candidate, parameters.text, optionsOf(parameters))
    ) {
      return [];
    }
    const value = replacedText(
      candidate.text,
      parameters.text,
      parameters.replace,
      optionsOf(parameters),
    );
    const concept =
      textOf(component, 'archimateElement') ?? textOf(component, 'archimateRelationship');
    const referenced = textOf(component, 'referencedModel');
    const replacement: Replacement = TEXT_CLASSES.has(String(component.eClass))
      ? { target: { kind: 'component', id }, field: 'content', value }
      : concept !== undefined
        ? { target: { kind: 'concept', id: concept }, field: 'name', value }
        : component.eClass === 'DiagramModelReference' && referenced !== undefined
          ? { target: { kind: 'view', id: referenced }, field: 'name', value }
          : { target: { kind: 'component', id }, field: 'name', value };
    const key = `${replacement.target.kind}:${replacement.target.id}`;
    if (value === candidate.text || seen.has(key)) {
      return [];
    }
    seen.add(key);
    return [replacement];
  });
}

/** What the search of a view reads of a read of it. */
export function findSourceOf(
  content: Pick<ViewContent, 'concepts' | 'views'>,
  hidden?: (connectionId: string) => boolean,
): ViewFindSource {
  const concepts = new Map(content.concepts.map((each) => [each.id, each.name]));
  const views = new Map(content.views.map((each) => [each.id, each.name]));
  return {
    conceptName: (id) => concepts.get(id),
    viewName: (id) => views.get(id),
    ...(hidden === undefined ? {} : { hidden }),
  };
}

/** What a view gives its provider. */
export interface ViewFindHost {
  /** The view as shown, with the source of its search; nothing until it is read. */
  readonly shown: () =>
    { readonly view: AnyDiagramModel; readonly source: ViewFindSource } | undefined;
  /** Whether a replace is not made, with a notice, as an Undo waits (`ViewEdits.refusedForStep`). */
  readonly refusedForStep: () => boolean;
  /** Waits for the Undos and Redos under way, before a replace reads (`ViewEdits.afterSteps`). */
  readonly afterSteps: () => Promise<unknown>;
  /** The view read again, with the versions of its components. */
  readonly readAgain: () => Promise<ViewContent>;
  /** Whether a connection of the view is hidden, as a nested connection is. */
  readonly hidden: (connectionId: string) => boolean;
  /** The selected objects and connections, the first selected first. */
  readonly selection: () => readonly string[];
  /** Selects components and shows the first, as the workbench's selection too. */
  readonly select: (ids: readonly string[]) => void;
  readonly modelId: string;
  readonly run: (label: string, operation: Operation) => Promise<unknown>;
}

/** Registers the provider of a view under `owner` for the Find/Replace dialog. */
export function useViewFind(owner: string, host: ViewFindHost): void {
  const { t } = useTranslation();
  const client = useQueryClient();

  const candidates = (parameters: FindParameters): ViewFindCandidate[] => {
    const shown = host.shown();
    return shown === undefined
      ? []
      : viewFindCandidates(shown.view, shown.source, {
          includeRelations: parameters.includeRelations,
        });
  };
  const matching = (parameters: FindParameters) => (candidate: ViewFindCandidate) =>
    matchesInView(candidate, parameters.text, optionsOf(parameters));

  /** Replaces the text of the components `ids`, as one edit, reading the view again first. */
  const replaceIn = async (parameters: FindParameters, ids: readonly string[]) => {
    if (host.refusedForStep()) {
      return;
    }
    await host.afterSteps();
    // The versions of the concepts and views that the components show are read first, the view
    // after them: a rename by someone else in between makes the edit conflict (409) instead of
    // being overwritten from a name read before it.
    const shown = host.shown();
    const others = shown === undefined ? [] : modelTreeSelection(shown.view, ids);
    const versions =
      others.length === 0
        ? new Map<string, ObjectVersion>()
        : await readVersions(host.modelId, others);
    const content = await host.readAgain();
    const changes = viewReplacements(
      content.view as unknown as AnyDiagramModel,
      ids,
      findSourceOf(content, host.hidden),
      parameters,
    );
    if (changes.length === 0) {
      return;
    }
    if (changes.length > MAX_REPLACE_ALL) {
      throw new Error(t('findReplace.tooMany', { limit: MAX_REPLACE_ALL, total: changes.length }));
    }
    const operations = changes.flatMap((change): Step[] => {
      // A component's version comes with the view read; a concept or view that a component shows
      // only now, as someone else changed the view meanwhile, is left out.
      const expected =
        change.target.kind === 'component'
          ? content.versions[change.target.id]
          : versions.get(change.target.id)?.version;
      if (expected === undefined) {
        return [];
      }
      return [
        change.field === 'content'
          ? { type: 'setContent', target: change.target, content: change.value, expected }
          : { type: 'rename', target: change.target, name: change.value, expected },
      ];
    });
    const [only] = operations;
    const label = t('editing.labels.replaceText');
    if (operations.length === 1 && only !== undefined) {
      await host.run(label, only);
    } else if (operations.length > 1) {
      await host.run(label, { type: 'compound', operations });
    }
  };

  const provider: FindProvider = {
    scope: 'view',
    find: (parameters) => {
      const [from] = host.selection();
      const next = findNext(candidates(parameters), matching(parameters), from, {
        forward: parameters.forward,
        wrap: true,
      });
      if (next !== undefined) {
        host.select([next.id]);
      }
      return Promise.resolve(next !== undefined);
    },
    findAll: (parameters) => {
      const ids = candidates(parameters)
        .filter(matching(parameters))
        .map((each) => each.id);
      host.select(ids);
      return Promise.resolve(ids.length > 0);
    },
    replace: async (parameters) => {
      const [first] = host.selection();
      const candidate =
        first === undefined ? undefined : candidates(parameters).find((each) => each.id === first);
      if (candidate === undefined || !matching(parameters)(candidate)) {
        return provider.find(parameters);
      }
      await forAnEdit(client, replaceIn(parameters, [candidate.id]));
      return true;
    },
    replaceAll: async (parameters) => {
      const ids = candidates(parameters)
        .filter(matching(parameters))
        .map((each) => each.id);
      if (ids.length === 0) {
        return false;
      }
      host.select(ids);
      await forAnEdit(client, replaceIn(parameters, ids));
      return true;
    },
  };
  const latest = useRef(provider);
  latest.current = provider;
  useEffect(() => {
    setFindProvider(owner, {
      scope: 'view',
      find: (parameters) => latest.current.find(parameters),
      findAll: (parameters) => latest.current.findAll(parameters),
      replace: (parameters) => latest.current.replace(parameters),
      replaceAll: (parameters) => latest.current.replaceAll(parameters),
    });
    return () => {
      setFindProvider(owner, undefined);
    };
  }, [owner]);
}
