/**
 * The depth at which an edit leaves the objects of a stored model (issue #360). A model file and
 * an Open Exchange file nest at most `MAX_XML_DEPTH` elements deep, and every object with an ID
 * lies at most at `MAX_OBJECT_DEPTH` in its model file, so that it and the parts that it may get
 * there (its bounds, bendpoints, properties, features, and documentation) still fit in both
 * formats: the export of any model that the edits build opens again. A file that is imported keeps
 * to it too (`deepestObject` and `objectMadeTooDeep` of `archimate-io`).
 *
 * The check is made on the change that an edit built, whatever the operation: every object that
 * the change puts in a container, new or moved, lies a level below that container, whose depth is
 * read up through the stored containers to the model. An object that moves deeper takes what it
 * contains along, which is read down, level by level, as far as it would lie too deep.
 */

import { MAX_OBJECT_DEPTH, MAX_XML_DEPTH } from '@webarchi/archimate-io';
import { RDF_TERMS } from '@webarchi/core';
import { refOf } from '@webarchi/model-rdf';

import type { StoredTriple, SubjectGraph, TripleChange } from '../healthydata/client.ts';
import { chunked } from './mapping.ts';

/** The reads of the check, of the model as it was before the edit. */
export interface NestingReads {
  /** The stored triples of a resource. */
  readonly own: (subject: string) => Promise<readonly StoredTriple[]>;
  /** The stored resources in one of the given containers. */
  readonly within: (containers: readonly string[]) => Promise<readonly SubjectGraph[]>;
}

/** The steps of the walks that tell depths from the containers read, counted for the tests. */
export interface NestingSteps {
  steps: number;
}

/** An object that an edit would leave too deep, with its depth in a model file. */
export interface TooDeep {
  readonly subject: string;
  /** Its depth, the model being 1; infinite for one whose containers never reach the model. */
  readonly depth: number;
}

/** The containers of a model before and after a change, and the depths they give. */
class ChangeDepths {
  readonly #model: string;
  readonly #reads: NestingReads;
  readonly #walked: NestingSteps | undefined;
  /** The objects that the change puts in a container, by the container they get. */
  readonly placed: ReadonlyMap<string, string>;
  /** What the change puts in each container. */
  readonly #placedIn = new Map<string, string[]>();
  readonly #owns = new Map<string, Promise<readonly StoredTriple[]>>();
  /** The containers read up from the resources whose depths are asked, after and before. */
  readonly #containersAfter = new Map<string, string | undefined>();
  readonly #containersBefore = new Map<string, string | undefined>();
  readonly #after = new Map<string, number>();
  readonly #before = new Map<string, number>();
  /** Whether a container after the change lies deeper than one before it, by the pair. */
  readonly #deeper = new Map<string, Promise<boolean | undefined>>();

  constructor(
    model: string,
    change: TripleChange,
    reads: NestingReads,
    walked: NestingSteps | undefined,
  ) {
    this.#model = model;
    this.#reads = reads;
    this.#walked = walked;
    // With an ID: the parts without one lie a level below their owner, where they always fit.
    const placed = new Map<string, string>();
    for (const triple of change.insert) {
      if (
        triple.predicate.value === RDF_TERMS.container &&
        triple.object.termType === 'iri' &&
        refOf(model, triple.subject.value) !== undefined
      ) {
        placed.set(triple.subject.value, triple.object.value);
        let within = this.#placedIn.get(triple.object.value);
        if (within === undefined) {
          within = [];
          this.#placedIn.set(triple.object.value, within);
        }
        within.push(triple.subject.value);
      }
    }
    this.placed = placed;
  }

  /** The container of a resource after the change, or before it, each read once. */
  async containerOf(subject: string, changed: boolean): Promise<string | undefined> {
    const given = changed ? this.placed.get(subject) : undefined;
    if (given !== undefined) {
      return given;
    }
    let own = this.#owns.get(subject);
    if (own === undefined) {
      own = this.#reads.own(subject);
      this.#owns.set(subject, own);
    }
    return (await own).find((triple) => triple.predicate === RDF_TERMS.container)?.object;
  }

  /**
   * The depths of some resources after the change, or before it. Their chains are read up
   * together, one level of all of them at a time, each container once, and the depths are then
   * told from the containers read, each chain walked once: so that many objects under one deep
   * container cost the objects and the levels, not the objects times the levels. A resource
   * without a container that is not the model has none that the check can tell; a chain that is
   * longer than a file may nest, or that turns round, is infinite.
   */
  async depthsOf(subjects: readonly string[], changed: boolean): Promise<Map<string, number>> {
    const containers = changed ? this.#containersAfter : this.#containersBefore;
    const known = changed ? this.#after : this.#before;
    const unread = (subject: string | undefined): subject is string =>
      subject !== undefined &&
      subject !== this.#model &&
      !known.has(subject) &&
      !containers.has(subject);
    let level = [...new Set(subjects.filter(unread))];
    // A chain that has no end within as many levels as a file may nest is left unread there.
    for (let step = 0; level.length > 0 && step <= MAX_XML_DEPTH; step++) {
      const found = await Promise.all(level.map((subject) => this.containerOf(subject, changed)));
      const next = new Set<string>();
      level.forEach((subject, index) => {
        const container = found[index];
        containers.set(subject, container);
        if (unread(container)) {
          next.add(container);
        }
      });
      level = [...next];
    }
    return new Map(
      subjects.map((subject) => [subject, this.#depthFrom(subject, containers, known)] as const),
    );
  }

  /** The depth of a resource from the containers read, walked up to one whose depth is known. */
  #depthFrom(
    subject: string,
    containers: ReadonlyMap<string, string | undefined>,
    known: Map<string, number>,
  ): number {
    const path: string[] = [];
    let current: string | undefined = subject;
    let base: number;
    for (;;) {
      if (current === this.#model) {
        base = 1;
        break;
      }
      const found: number | undefined = current === undefined ? undefined : known.get(current);
      if (found !== undefined) {
        base = found;
        break;
      }
      if (current === undefined) {
        base = Number.NEGATIVE_INFINITY;
        break;
      }
      if (path.length > MAX_XML_DEPTH || !containers.has(current)) {
        base = Number.POSITIVE_INFINITY;
        break;
      }
      path.push(current);
      current = containers.get(current);
    }
    if (this.#walked !== undefined) {
      this.#walked.steps += path.length;
    }
    path.forEach((item, index) => {
      known.set(item, base + path.length - index);
    });
    return known.get(subject) ?? base;
  }

  /**
   * Whether a container after the change lies deeper than another one before it, told by their
   * chains up to the first container that both have; none when the chains do not meet, or pass
   * an object that the change moves as well, whose own move the check follows instead. Told once
   * for each pair, which the objects moved between the same two containers share.
   */
  liesDeeper(to: string, from: string): Promise<boolean | undefined> {
    const pair = `${to}\n${from}`;
    let deeper = this.#deeper.get(pair);
    if (deeper === undefined) {
      deeper = this.#chainsCompared(to, from);
      this.#deeper.set(pair, deeper);
    }
    return deeper;
  }

  async #chainsCompared(to: string, from: string): Promise<boolean | undefined> {
    const up = new Map<string, number>();
    const down = new Map<string, number>();
    let next: string | undefined = to;
    let previous: string | undefined = from;
    for (let step = 0; step <= MAX_XML_DEPTH; step++) {
      if (next !== undefined) {
        if (this.placed.has(next)) {
          return undefined;
        }
        up.set(next, step);
        const met = down.get(next);
        if (met !== undefined) {
          return step > met;
        }
        next = next === this.#model ? undefined : await this.containerOf(next, true);
      }
      if (previous !== undefined) {
        if (this.placed.has(previous)) {
          return undefined;
        }
        down.set(previous, step);
        const met = up.get(previous);
        if (met !== undefined) {
          return met > step;
        }
        previous = previous === this.#model ? undefined : await this.containerOf(previous, false);
      }
      if (next === undefined && previous === undefined) {
        return undefined;
      }
    }
    return undefined;
  }

  /**
   * The first of what each of some objects contains after the change, a level deeper each: what
   * it held and holds still, and what the change puts in it. Read for all of them together, one
   * search per level (in chunks at once), down to the last level, or to as many levels as an
   * object can lie below the model.
   */
  async levelsWithin(subjects: readonly string[]): Promise<Map<string, string[]>> {
    const firsts = new Map(subjects.map((subject) => [subject, [] as string[]]));
    // Each object of a level, with the object of `subjects` that it lies within.
    let level = new Map(subjects.map((subject) => [subject, subject]));
    for (let below = 1; level.size > 0 && below <= MAX_OBJECT_DEPTH; below++) {
      const graphs = (
        await Promise.all(chunked([...level.keys()]).map((chunk) => this.#reads.within(chunk)))
      ).flat();
      const next = new Map<string, string>();
      const add = (child: string, container: string | undefined) => {
        const root = container === undefined ? undefined : level.get(container);
        if (root !== undefined && !next.has(child)) {
          next.set(child, root);
          const ofRoot = firsts.get(root);
          if (ofRoot !== undefined && ofRoot.length < below) {
            ofRoot.push(child);
          }
        }
      };
      for (const graph of graphs) {
        if (refOf(this.#model, graph.subject) !== undefined && !this.placed.has(graph.subject)) {
          add(
            graph.subject,
            graph.triples.find((triple) => triple.predicate === RDF_TERMS.container)?.object,
          );
        }
      }
      for (const item of level.keys()) {
        for (const child of this.#placedIn.get(item) ?? []) {
          add(child, item);
        }
      }
      level = next;
    }
    return firsts;
  }
}

/**
 * The first object that a change leaves deeper than `MAX_OBJECT_DEPTH`, or none.
 *
 * `moved` names the stored objects that the change moves to another container, each with its
 * container before the change: what they contain moves along without a triple of the change. A
 * moved object that lies no deeper than before leaves what it contains no deeper either, and is
 * left where it lands, also when a model stored before the limit had it deeper than the limit.
 * That it goes no deeper is told first by the chains of its two containers up to the first
 * container that they share, as a view or a top-level folder near them, so that a move within a
 * view reads no folders. When those chains do not tell it, because they pass another object that
 * the change moves or tell it deeper below a container that another move may take higher, the
 * depths of its destination and of the container that it left tell it. Only a move to a deeper
 * place reads what the object contains.
 *
 * The objects are checked together, so that a change that places or moves many objects costs the
 * levels of the chains and of what the objects contain, not a round trip per object nor a walk of
 * the levels per placed object: their chains are read up together, each container once, and what
 * they contain is read for all of them at once, level by level. The chains of a moved object's two
 * containers are compared once for each pair of containers, which the objects moved between the
 * same two share; objects moved out of many different deep containers walk the levels for each
 * pair, as the builders of such moves already walk each moved object's chain. `walked` counts the
 * steps of the walks that tell the depths from the containers read, for the tests of that cost.
 */
export async function objectLeftTooDeep(
  model: string,
  change: TripleChange,
  moved: ReadonlyMap<string, string>,
  reads: NestingReads,
  walked?: NestingSteps,
): Promise<TooDeep | undefined> {
  const depths = new ChangeDepths(model, change, reads, walked);
  const placed = [...depths.placed].map(([subject, container]) => {
    const from = moved.get(subject);
    return { subject, container, from: from === '' ? undefined : from };
  });
  // Whether each moved object goes deeper, all at once; a new one is checked by its depth alone.
  const deeper = await Promise.all(
    placed.map(({ container, from }) =>
      from === undefined ? Promise.resolve(undefined) : depths.liesDeeper(container, from),
    ),
  );
  const descending = placed
    .filter(({ from }, index) => from !== undefined && deeper[index] !== false)
    .map(({ subject }) => subject);
  // The objects to check: a new one, and a moved one unless its chains tell that it goes no
  // deeper. A moved one is compared with the depth of the container that it left as well: chains
  // that tell it deeper below the first container they share do not tell whether a move of the
  // same change takes that container higher.
  const checked = placed.flatMap(({ subject, from }, index) =>
    from !== undefined && deeper[index] === false
      ? []
      : [{ subject, descends: from !== undefined, left: from }],
  );
  // Their depths, those of the containers left, and what the objects that move deeper contain,
  // read at once.
  const [after, before, within] = await Promise.all([
    depths.depthsOf(
      checked.map(({ subject }) => subject),
      true,
    ),
    depths.depthsOf(
      checked.flatMap(({ left }) => (left === undefined ? [] : [left])),
      false,
    ),
    depths.levelsWithin(descending),
  ]);
  for (const { subject, descends, left } of checked) {
    const depth = after.get(subject) ?? Number.POSITIVE_INFINITY;
    // A moved object that lies no deeper than it lay, a level below the container that it left,
    // is left there, also deeper than the limit in a model stored before it, as are its contents.
    const lay =
      left === undefined
        ? Number.NEGATIVE_INFINITY
        : (before.get(left) ?? Number.NEGATIVE_INFINITY) + 1;
    if (Number.isFinite(lay) && depth <= lay) {
      continue;
    }
    if (depth > MAX_OBJECT_DEPTH) {
      return { subject, depth };
    }
    const first = descends ? within.get(subject)?.[MAX_OBJECT_DEPTH - depth] : undefined;
    if (first !== undefined) {
      return { subject: first, depth: MAX_OBJECT_DEPTH + 1 };
    }
  }
  return undefined;
}
