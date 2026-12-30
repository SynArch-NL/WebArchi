// The names and the contents that the user's own edits give, with their Undos and Redos, and that what is
// read may not show yet (#663). Where a text is edited again meanwhile, as at a double tap on the figure
// whose text was just stored, the editor begins with the own text: the one before it is not what the user
// left, and an edit over it would meet the own change as someone else's (ADR-0014).

import type { Operation } from '@webarchi/app-api-client';
import type { LabelEdit } from '@webarchi/editing';

/** A text of an object: its name, or the content of a note. */
export type TextOf = Pick<LabelEdit, 'field' | 'text'> & {
  /** The model has no ID of its own. */
  readonly target: { readonly kind: string; readonly id?: string };
};

/** An edit in the line of the command stack, or a step of one, with the texts that it gives. */
interface Gives {
  /** The edit or the step itself. */
  readonly by: object;
  /** The edit that this is, or is a step of. */
  readonly of: object;
  /** Its texts by their object, once they are known: from when it is asked for, or as it is sent. */
  texts?: ReadonlyMap<string, string> | undefined;
  /** When it was answered, in the order of events that the reads share. */
  answeredAt?: number;
}

/** A text that is given, or nothing for the text as read. */
interface OwnText extends Gives {
  readonly text: string | undefined;
}

const keyOf = ({ target, field }: Omit<TextOf, 'text'>) =>
  `${target.kind} ${target.id ?? ''} ${field}`;

/** The texts that an operation gives, by their object. */
const textsOf = (operation: Operation): ReadonlyMap<string, string> =>
  new Map(
    (operation.type === 'compound' ? operation.operations : [operation]).flatMap((each) =>
      each.type === 'rename'
        ? [[keyOf({ target: each.target, field: 'name' }), each.name] as const]
        : each.type === 'setContent'
          ? [[keyOf({ target: each.target, field: 'content' }), each.content] as const]
          : [],
    ),
  );

export class OwnTexts {
  /** The edits and the steps, in the order in which the command stack does them (#567). */
  private line: readonly Gives[] = [];
  /** The text that was stored last of each object, also once what is read shows it. */
  private readonly last = new Map<string, { readonly text: string; readonly at: number }>();

  /**
   * An edit has its place now, or an Undo or a Redo of the edit `of`, which gives texts as an edit does.
   * `operation` is what it sends, as far as that is known.
   */
  placed(by: object, operation: Operation | undefined, of = by): void {
    this.line = [...this.line, { by, of, texts: operation && textsOf(operation) }];
  }

  /** It is sent as this operation, which tells its texts for certain. */
  sent(by: object, operation: Operation): void {
    for (const each of this.line) {
      if (each.by === by) {
        each.texts = textsOf(operation);
      }
    }
  }

  /** It was made, and its answer came at `at`: a read that begins later shows its texts. */
  made(by: object, at: number): void {
    for (const each of this.line) {
      if (each.by === by) {
        each.answeredAt = at;
        each.texts?.forEach((text, key) => this.last.set(key, { text, at }));
      }
    }
  }

  /** It was not made, unless `made` told that it was: what is stored is not what it gives. */
  notMade(by: object): void {
    this.line = this.line.filter((each) => each.by !== by || each.answeredAt !== undefined);
  }

  /**
   * What the own edits of a text give, the last one last, but those that a read that began at `began`, in
   * the order of events, holds, or what someone else made of them since. A step whose operation is not
   * known yet gives the text from before its edit, or from before the last step of that. That goes by the
   * order as it is now, as an edit before it may tell its texts only as it is sent.
   */
  of(text: TextOf, began: number | undefined): string[] {
    const key = keyOf(text);
    const given: OwnText[] = [];
    for (const each of this.line) {
      const own = each.texts?.get(key);
      const at = each.texts === undefined ? given.findLastIndex(({ of }) => of === each.of) : -1;
      if (own !== undefined || at >= 0) {
        given.push({ ...each, text: own ?? given[at - 1]?.text });
      }
    }
    return given
      .filter(({ answeredAt = Infinity }) => began === undefined || began <= answeredAt)
      .map((own) => own.text ?? text.text);
  }

  /**
   * What the last own edit of a text that was stored left, when a read that began at `began` does not hold
   * it: for an edit in its turn, before which all is answered.
   */
  stored(of: Omit<TextOf, 'text'>, began: number | undefined): string | undefined {
    const last = this.last.get(keyOf(of));
    return (began ?? Infinity) < (last?.at ?? 0) ? last?.text : undefined;
  }

  /** What is read shows those that were answered. */
  forget(): void {
    this.line = this.line.filter(({ answeredAt }) => answeredAt === undefined);
  }
}
