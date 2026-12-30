// The names and the contents that the user's own edits give, with their Undos and Redos, and that what is
// read may not show yet (#663). Where a text is edited again meanwhile, as at a double tap on the figure
// whose text was just stored, the editor begins with the own text: the one before it is not what the user
// left, and an edit over it would meet the own change as someone else's (ADR-0014). A rename in the model
// tree asks whether a name that its row does not show can be the user's own (`mayHaveGiven`, #677).

import type { Operation } from '@webarchi/app-api-client';
import type { LabelEdit } from '@webarchi/editing';

import { forgetAtSessionEnd } from '../browserStorage.ts';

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
  /** It may give any object another name, and does not tell which. */
  untold?: boolean | undefined;
  /** When it was answered, in the order of events that the reads share. */
  answeredAt?: number;
}

/** A text that is given, or nothing for the text as read. */
interface OwnText extends Gives {
  readonly text: string | undefined;
}

/** The names that an edit or a step gave that was answered, at that place in the order of events. */
interface Given extends Pick<Gives, 'untold'> {
  readonly at: number;
  readonly names: ReadonlyMap<string, string>;
}

/** What the answers of the own edits of a model tell (#677). */
interface Answers {
  /** All names that were given, in that order: the model tree may go on showing what it read before. */
  readonly given: Given[];
  /** When an answer was lost last, whose edit may have been made all the same. */
  lostAt: number;
}

/**
 * The answers of each model that the user had open in this page, also in a workbench that is closed: a search
 * shows what it found then until it is read again, and an edit may be answered after its workbench is closed.
 */
const answersOf = new Map<string, Answers>();

// They are the user's own. What is answered after the end of the session comes to nobody.
forgetAtSessionEnd(() => {
  answersOf.clear();
});

/**
 * The operations that do not tell the names that they give: an import, its Undo, and its Redo. Their answers
 * name the objects that they changed, but not those that they add or take away.
 */
const UNTOLD: ReadonlySet<Operation['type']> = new Set([
  'importModel',
  'importCsv',
  'replaceModel',
]);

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
  /** What was answered of the model's own edits. */
  private readonly answers: Answers;

  constructor(modelId: string) {
    this.answers = answersOf.get(modelId) ?? { given: [], lostAt: 0 };
    answersOf.set(modelId, this.answers);
  }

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
        each.untold = UNTOLD.has(operation.type);
      }
    }
  }

  /** It was made, and its answer came at `at`: a read that begins later shows its texts. */
  made(by: object, at: number): void {
    for (const each of this.line) {
      if (each.by === by) {
        each.answeredAt = at;
        each.texts?.forEach((text, key) => this.last.set(key, { text, at }));
        const names = new Map([...(each.texts ?? [])].filter(([key]) => key.endsWith(' name')));
        if (each.untold === true || names.size > 0) {
          this.answers.given.push({ at, names, untold: each.untold });
        }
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

  /** The answer of an edit or a step was lost at `at`, so it is not known what it gave. */
  lost(at: number): void {
    this.answers.lostAt = at;
  }

  /**
   * Whether a read that began at `read` can have found this name by the own edits alone, where a panel
   * shows another one by a read that began at `shown`: for an edit in its turn, before which all is answered.
   * The read holds what was answered before it began, so of that only the last one counts, and it may hold
   * what was answered since. Where an own edit does not tell its names, any name can be its own.
   */
  mayHaveGiven({ target, text }: Omit<TextOf, 'field'>, shown = 0, read: number): boolean {
    if (this.answers.lostAt > shown) {
      return true;
    }
    const key = keyOf({ target, field: 'name' });
    const given = this.answers.given.filter(
      ({ at, names, untold }) => at > shown && (untold === true || names.has(key)),
    );
    const last = given.findLastIndex(({ at }) => at <= read);
    return given
      .slice(Math.max(last, 0))
      .some(({ names, untold }) => untold === true || names.get(key) === text);
  }

  /** What is read shows those that were answered. */
  forget(): void {
    this.line = this.line.filter(({ answeredAt }) => answeredAt === undefined);
  }
}
