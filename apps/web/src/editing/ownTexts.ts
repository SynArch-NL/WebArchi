// The names and the contents that the user's own edits give and that what is read may not show yet
// (#663). Where a text is edited again meanwhile, as at a double tap on the figure whose text was just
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
  readonly edit?: object;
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
  private readonly texts = new Map<string, OwnText>();

  /** Keeps a text that the user stored, until the answer ends that: its edit has ended by then. */
  asked(of: TextOf, text: string): () => void {
    const [key, own] = [keyOf(of), { text }];
    this.texts.set(key, own);
    return () => {
      // The one of its edit, or a later one of the same object, stays.
      if (this.texts.get(key) === own) {
        this.texts.delete(key);
      }
    };
  }

  /** Keeps the texts of an edit handed over. */
  handedOver(edit: object, operation: Operation): void {
    for (const [key, text] of textsOf(operation)) {
      this.texts.set(key, { text, edit });
    }
  }

  /** The edit was made, and its answer came at `at`: a read that begins later shows its texts. */
  made(edit: object, at: number): void {
    for (const [, own] of this.givenBy(edit)) {
      own.answeredAt = at;
    }
  }

  /** The edit was not made, so what is stored is not what it gives. */
  notMade(edit: object): void {
    for (const [key] of this.givenBy(edit)) {
      this.texts.delete(key);
    }
  }

  /**
   * What an own edit gives last, unless a read that began at `began`, in the order of events, holds it,
   * or what someone else made of it since.
   */
  of(text: TextOf, began: number | undefined): string | undefined {
    const own = this.texts.get(keyOf(text));
    const isRead = own?.answeredAt !== undefined && began !== undefined && began > own.answeredAt;
    return isRead ? undefined : own?.text;
  }

  /** What is read shows those handed over, or an Undo or a Redo may have changed them. */
  forget(): void {
    for (const [key, { edit }] of this.texts) {
      if (edit !== undefined) {
        this.texts.delete(key);
      }
    }
  }

  /** The texts of an edit but those that a later one of the same object took the place of. */
  private givenBy(edit: object): (readonly [string, OwnText])[] {
    return [...this.texts].filter(([, own]) => own.edit === edit);
  }
}
