// The names and the contents that the user's own edits give, with their Undos and Redos, and that what is
// read may not show yet (#663). Where a text is edited again meanwhile, as at a double tap on the figure whose text was just
// stored, the editor begins with the own text: the one before it is not what the user left, and an edit
// over it would meet the own change as someone else's (ADR-0014).

import type { Operation } from '@webarchi/app-api-client';
import type { LabelEdit } from '@webarchi/editing';

/** A text of an object: the name of a concept or a component, or the content of a note. */
export type TextOf = Pick<LabelEdit, 'field'> & {
  readonly target: Pick<LabelEdit['target'], 'kind' | 'id'>;
};

interface OwnText {
  readonly text: string;
  /** The edit that gives it; without one it is not handed over yet: it waits for a read, or its turn. */
  edit?: object;
  /** When that edit was answered, in the order of events that the reads share. */
  answeredAt?: number;
}

const keyOf = ({ target, field }: { target: { kind: string; id?: string }; field: string }) =>
  `${target.kind} ${target.id ?? ''} ${field}`;

/** The texts that an edit gives, by their object. */
const textsOf = (operation: Operation): (readonly [string, string])[] =>
  (operation.type === 'compound' ? operation.operations : [operation]).flatMap((each) =>
    each.type === 'rename'
      ? [[keyOf({ target: each.target, field: 'name' }), each.name] as const]
      : each.type === 'setContent'
        ? [[keyOf({ target: each.target, field: 'content' }), each.content] as const]
        : [],
  );

export class OwnTexts {
  /** Those of each object in the order in which the user asked for them. */
  private readonly texts = new Map<string, readonly OwnText[]>();

  /** Keeps a text that the user stored, until the answer ends that: its edit has ended by then. */
  asked(of: TextOf, text: string): () => void {
    const [key, own]: [string, OwnText] = [keyOf(of), { text }];
    this.texts.set(key, [...this.kept(key), own]);
    return () => {
      // Once it is handed over, its edit says how long it counts.
      this.drop((each) => each === own && each.edit === undefined);
    };
  }

  /**
   * Keeps the texts of an edit handed over. One that was not asked for in place goes before those that
   * still wait: it is sent first, unless it waits behind a gesture as they do (ADR-0014, #567).
   */
  handedOver(edit: object, operation: Operation): void {
    for (const [key, text] of textsOf(operation)) {
      const kept = this.kept(key);
      const asked = kept.find((own) => own.edit === undefined && own.text === text);
      if (asked === undefined) {
        const handed = kept.filter((own) => own.edit !== undefined);
        const waiting = kept.filter((own) => own.edit === undefined);
        this.texts.set(key, [...handed, { text, edit }, ...waiting]);
      } else {
        asked.edit = edit;
      }
    }
  }

  /**
   * An Undo or a Redo is sent, and gives the texts of its operation as an edit does (`made`, `notMade`):
   * after the edits before it, which are all answered, and before those that wait behind it.
   */
  stepSent(step: object, operation: Operation): void {
    for (const [key, text] of textsOf(operation)) {
      const kept = this.kept(key);
      const before = kept.filter((own) => own.answeredAt !== undefined);
      const behind = kept.filter((own) => own.answeredAt === undefined);
      this.texts.set(key, [...before, { text, edit: step }, ...behind]);
    }
  }

  /** The edit was made, and its answer came at `at`: a read that begins later shows its texts. */
  made(edit: object, at: number): void {
    for (const own of [...this.texts.values()].flat()) {
      if (own.edit === edit) {
        own.answeredAt = at;
      }
    }
  }

  /** The edit was not made, so what is stored is not what it gives. */
  notMade(edit: object): void {
    this.drop((own) => own.edit === edit);
  }

  /**
   * What the own edits of a text give, the last one last, but those that a read that began at `began`, in
   * the order of events, holds, or what someone else made of them since.
   */
  of(text: TextOf, began: number | undefined): string[] {
    const isRead = ({ answeredAt }: OwnText) =>
      answeredAt !== undefined && began !== undefined && began > answeredAt;
    return this.kept(keyOf(text))
      .filter((own) => !isRead(own))
      .map((own) => own.text);
  }

  /** What is read shows those handed over. */
  forget(): void {
    this.drop((own) => own.edit !== undefined);
  }

  private kept(key: string): readonly OwnText[] {
    return this.texts.get(key) ?? [];
  }

  private drop(gone: (own: OwnText) => boolean): void {
    for (const [key, kept] of this.texts) {
      const left = kept.filter((own) => !gone(own));
      if (left.length === 0) {
        this.texts.delete(key);
      } else {
        this.texts.set(key, left);
      }
    }
  }
}
