// The names and the contents that the user's own edits give, with their Undos and Redos, and that what is
// read may not show yet (#663). Where a text is edited again meanwhile, as at a double tap on the figure whose text was just
// stored, the editor begins with the own text: the one before it is not what the user left, and an edit
// over it would meet the own change as someone else's (ADR-0014).

import type { Operation } from '@webarchi/app-api-client';
import type { HistoryEntry, LabelEdit } from '@webarchi/editing';

/** A text of an object: the name of a concept or a component, or the content of a note. */
export type TextOf = Pick<LabelEdit, 'field' | 'text'> & {
  readonly target: Pick<LabelEdit['target'], 'kind' | 'id'>;
};

interface OwnText {
  /** Nothing for the text as read. */
  text: string | undefined;
  /** The edit or the step that gives it; without one it has no place yet, as it waits for a read. */
  gives?: object;
  /** The edit that this is, or is a step of. */
  of?: object;
  /** When it was answered, in the order of events that the reads share. */
  answeredAt?: number;
}

const keyOf = ({
  target,
  field,
}: {
  readonly target: { readonly kind: string; readonly id?: string };
  readonly field: string;
}) => `${target.kind} ${target.id ?? ''} ${field}`;

/** The texts that an operation gives, by their object. */
const textsOf = (operation: Operation): (readonly [string, string])[] =>
  (operation.type === 'compound' ? operation.operations : [operation]).flatMap((each) =>
    each.type === 'rename'
      ? [[keyOf({ target: each.target, field: 'name' }), each.name] as const]
      : each.type === 'setContent'
        ? [[keyOf({ target: each.target, field: 'content' }), each.content] as const]
        : [],
  );

export class OwnTexts {
  /**
   * Those of each object, in the order in which the command stack does what gives them (#567); those without
   * a place come last.
   */
  private readonly texts = new Map<string, readonly OwnText[]>();

  /** Keeps a text that the user stored, until the answer ends that: its edit has ended by then. */
  asked(of: Omit<TextOf, 'text'>, text: string): () => void {
    const [key, own]: [string, OwnText] = [keyOf(of), { text }];
    this.texts.set(key, [...this.kept(key), own]);
    return () => {
      // Once it has a place, its edit says how long it counts.
      this.drop((each) => each === own && each.gives === undefined);
    };
  }

  /** The texts of an edit that has its place now. */
  given(edit: object, operation: Operation): void {
    for (const [key, text] of textsOf(operation)) {
      const asked = this.kept(key).find((own) => own.gives === undefined && own.text === text);
      this.place(key, Object.assign(asked ?? { text }, { gives: edit, of: edit }));
    }
  }

  /**
   * An Undo or a Redo of an edit has its place now, and gives texts as an edit does (`made`, `notMade`):
   * those of the operation that it sends, or, while that is not known, those from before the edit or the
   * last step of it.
   */
  stepAsked(step: object, entry: HistoryEntry<Operation> | undefined): void {
    if (entry === undefined) {
      return;
    }
    const { edit, reverse } = entry;
    const texts: (readonly [string, string | undefined])[] =
      reverse !== undefined
        ? textsOf(reverse)
        : [...this.texts].flatMap(([key, kept]) => {
            const at = kept.findLastIndex((own) => own.of === edit);
            return at < 0 ? [] : [[key, kept[at - 1]?.text] as const];
          });
    for (const [key, text] of texts) {
      this.place(key, { text, gives: step, of: edit });
    }
  }

  /** The step is sent as this operation, which tells its texts for certain. */
  stepSent(step: object, operation: Operation): void {
    for (const [key, text] of textsOf(operation)) {
      for (const own of this.kept(key)) {
        if (own.gives === step) {
          own.text = text;
        }
      }
    }
  }

  /** The edit was made, and its answer came at `at`: a read that begins later shows its texts. */
  made(edit: object, at: number): void {
    for (const own of [...this.texts.values()].flat()) {
      if (own.gives === edit) {
        own.answeredAt = at;
      }
    }
  }

  /** The edit was not made, unless `made` told that it was: what is stored is not what it gives. */
  notMade(edit: object): void {
    this.drop((own) => own.gives === edit && own.answeredAt === undefined);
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
      .map((own) => own.text ?? text.text);
  }

  /** What is read shows those that were answered. */
  forget(): void {
    this.drop((own) => own.answeredAt !== undefined);
  }

  /** Puts a text behind those that have their place. */
  private place(key: string, own: OwnText): void {
    const others = this.kept(key).filter((each) => each !== own);
    this.texts.set(key, [
      ...others.filter(({ gives }) => gives !== undefined),
      own,
      ...others.filter(({ gives }) => gives === undefined),
    ]);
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
