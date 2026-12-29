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
  /** Its edit is not handed over yet: it waits for a read, or for its turn in its view. */
  readonly waits: boolean;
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
    return this.keepAll([[keyOf(of), text]], true);
  }

  /** Keeps the texts of an edit handed over; the answer lets them go, as the edit was not made. */
  handedOver(operation: Operation): () => void {
    return this.keepAll(textsOf(operation), false);
  }

  /** What an own edit gives last, if what is read may not show it yet. */
  of(text: TextOf): string | undefined {
    return this.texts.get(keyOf(text))?.text;
  }

  /** What is read shows those handed over, or an Undo or a Redo may have changed them. */
  forget(): void {
    for (const [key, { waits }] of this.texts) {
      if (!waits) {
        this.texts.delete(key);
      }
    }
  }

  private keepAll(texts: readonly (readonly [string, string])[], waits: boolean): () => void {
    const kept = texts.map(([key, text]) => [key, { text, waits }] as const);
    for (const [key, own] of kept) {
      this.texts.set(key, own);
    }
    return () => {
      for (const [key, own] of kept) {
        // A later one of the same object stays.
        if (this.texts.get(key) === own) {
          this.texts.delete(key);
        }
      }
    };
  }
}
