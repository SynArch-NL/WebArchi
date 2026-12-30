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
  /** The edit or the step that gives it. */
  readonly gives: object;
  /** The edit that this is, or is a step of. */
  readonly of: object;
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
  /** Those of each object, in the order in which the command stack does what gives them (#567). */
  private readonly texts = new Map<string, readonly OwnText[]>();
  /** The one that was stored last of each object, also once what is read shows it. */
  private readonly last = new Map<string, OwnText>();

  /** The texts of an edit that has its place now, as far as they are known. */
  given(edit: object, operation: Operation): void {
    for (const [key, text] of textsOf(operation)) {
      this.texts.set(key, [...this.kept(key), { text, gives: edit, of: edit }]);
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
      this.texts.set(key, [...this.kept(key), { text, gives: step, of: edit }]);
    }
  }

  /**
   * The edit, or the step of it, is sent as this operation, which tells its texts for certain. One that was
   * not known before comes before those that wait behind it.
   */
  sent(gives: object, of: object, operation: Operation): void {
    for (const [key, text] of textsOf(operation)) {
      const kept = this.kept(key);
      const known = kept.find((own) => own.gives === gives);
      const waits = kept.findIndex(({ answeredAt }) => answeredAt === undefined);
      if (known !== undefined) {
        known.text = text;
      } else {
        const at = waits < 0 ? kept.length : waits;
        this.texts.set(key, kept.toSpliced(at, 0, { text, gives, of }));
      }
    }
  }

  /** The edit was made, and its answer came at `at`: a read that begins later shows its texts. */
  made(edit: object, at: number): void {
    for (const [key, kept] of this.texts) {
      for (const own of kept) {
        if (own.gives === edit) {
          own.answeredAt = at;
          this.last.set(key, own);
        }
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

  /**
   * What the last own edit of a text that was stored left, when a read that began at `began` does not hold
   * it: for an edit in its turn, before which all is answered.
   */
  stored(of: Omit<TextOf, 'text'>, began: number | undefined): string | undefined {
    const last = this.last.get(keyOf(of));
    return (began ?? Infinity) < (last?.answeredAt ?? 0) ? last?.text : undefined;
  }

  /** What is read shows those that were answered. */
  forget(): void {
    this.drop((own) => own.answeredAt !== undefined);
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
