/**
 * The depth at which an edit leaves the objects of a stored model (issue #360). A model file
 * nests at most `MAX_XML_DEPTH` elements deep, and every object with an ID lies at most at
 * `MAX_OBJECT_DEPTH`, a level above, so that the parts that it may get there (its bounds,
 * bendpoints, properties, features, and documentation) still fit: the export of any model that the
 * edits build opens again. A file that is imported keeps to it too (`deepestObject` of
 * `archimate-io`).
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
  /** The objects that the change puts in a container, by the container they get. */
  readonly placed: ReadonlyMap<string, string>;
  /** What the change puts in each container. */
  readonly #placedIn = new Map<string, string[]>();
  readonly #owns = new Map<string, Promise<readonly StoredTriple[]>>();
  readonly #after = new Map<string, number>();
  readonly #before = new Map<string, number>();

  constructor(model: string, change: TripleChange, reads: NestingReads) {
    this.#model = model;
    this.#reads = reads;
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
   * The depth of a resource after the change, or before it. A resource without a container that
   * is not the model has none that the check can tell; a chain that is longer than a file may
   * nest, or that turns round, is infinite.
   */
  async depthOf(subject: string, changed: boolean): Promise<number> {
    const known = changed ? this.#after : this.#before;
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
      if (path.length > MAX_XML_DEPTH) {
        base = Number.POSITIVE_INFINITY;
        break;
      }
      path.push(current);
      current = await this.containerOf(current, changed);
    }
    path.forEach((item, index) => {
      known.set(item, base + path.length - index);
    });
    return known.get(subject) ?? base;
  }

  /**
   * Whether a container after the change lies deeper than another one before it, told by their
   * chains up to the first container that both have; none when the chains do not meet, or pass
   * an object that the change moves as well, whose own move the check follows instead.
   */
  async liesDeeper(to: string, from: string): Promise<boolean | undefined> {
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
   * The first of what an object contains after the change, a level deeper each: what it held and
   * holds still, and what the change puts in it. Read down to the last level, or to as many levels
   * as an object can lie below the model.
   */
  async levelsWithin(subject: string): Promise<string[]> {
    const firsts: string[] = [];
    let level = [subject];
    while (firsts.length < MAX_OBJECT_DEPTH) {
      const graphs = (
        await Promise.all(chunked(level).map((chunk) => this.#reads.within(chunk)))
      ).flat();
      level = [
        ...graphs
          .map((graph) => graph.subject)
          .filter((child) => refOf(this.#model, child) !== undefined && !this.placed.has(child)),
        ...level.flatMap((item) => this.#placedIn.get(item) ?? []),
      ];
      const [first] = level;
      if (first === undefined) {
        break;
      }
      firsts.push(first);
    }
    return firsts;
  }
}

/**
 * The first object that a change leaves deeper than `MAX_OBJECT_DEPTH`, or none.
 *
 * `moved` names the stored objects that the change moves to another container, each with its
 * container before the change: what they contain moves along without a triple of the change. A
 * moved object that lies no deeper than before leaves what it contains no deeper either. Whether
 * it does is told by the chains of its two containers up to the first container that they share,
 * as a view or a top-level folder near them, so that a move within a view reads no folders; only
 * a move to a deeper place reads the depth of its destination, and what the object contains.
 */
export async function objectLeftTooDeep(
  model: string,
  change: TripleChange,
  moved: ReadonlyMap<string, string>,
  reads: NestingReads,
): Promise<TooDeep | undefined> {
  const depths = new ChangeDepths(model, change, reads);
  for (const [subject, container] of depths.placed) {
    const from = moved.get(subject);
    if (from === undefined || from === '') {
      const depth = await depths.depthOf(subject, true);
      if (depth > MAX_OBJECT_DEPTH) {
        return { subject, depth };
      }
      continue;
    }
    const deeper = await depths.liesDeeper(container, from);
    if (deeper === false) {
      continue;
    }
    // Its depth and what it contains, read at once.
    const [depth, within, was] = await Promise.all([
      depths.depthOf(subject, true),
      depths.levelsWithin(subject),
      deeper === true ? Promise.resolve(Number.NEGATIVE_INFINITY) : depths.depthOf(from, false),
    ]);
    if (depth > MAX_OBJECT_DEPTH) {
      return { subject, depth };
    }
    const first = depth > was + 1 ? within[MAX_OBJECT_DEPTH - depth] : undefined;
    if (first !== undefined) {
      return { subject: first, depth: MAX_OBJECT_DEPTH + 1 };
    }
  }
  return undefined;
}
