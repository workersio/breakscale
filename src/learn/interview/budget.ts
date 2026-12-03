/* ------------------------------------------------------------------ *
 * How many words each piece of a question may use.
 *
 * The simulator does the teaching; words are short, warm and plain. These
 * limits are enforced over the whole course by budget.test.ts. Words are
 * counted by splitting on whitespace, and `{holes}` are taken out of a
 * template first, since a hole is filled with a short measured figure.
 * ------------------------------------------------------------------ */

export const BUDGET = {
  /** A step's banner. */
  banner: 22,
  /** A step's guess question. */
  predictAsk: 12,
  /** One guess choice. */
  choice: 6,
  /** The step's button label. */
  actLabel: 6,
  /** A step's why, with its holes removed. */
  why: 28,
  /** A what-if's button label. */
  whatIfLabel: 7,
  /** A what-if's sentence, with its holes removed. */
  whatIfSay: 25,
  /** The interviewer's question. */
  interviewerAsk: 16,
  /** The short answer hint. */
  interviewerHint: 28,
  /** A step's name, for the strip. */
  stepName: 3,
  /** The question screen: bullets under "does", and words in each. */
  doesBullets: 3,
  doesWords: 12,
  /** The question screen: quoted sizes, and words in each. */
  quotedMax: 2,
  quotedWords: 25,
  /** The question screen: the one big headline number line. */
  headline: 14,
  /** The question screen: how to get from per day to per second. */
  method: 20,
  /** The question screen: what the path is for. */
  framing: 20,
} as const;

/** Words in a text, split on whitespace. */
export function wordCount(text: string): number {
  const t = text.trim();
  return t === '' ? 0 : t.split(/\s+/).length;
}

/** Words in a template once its `{holes}` are taken out. */
export function templateWords(template: string): number {
  return wordCount(template.replace(/\{\w+\}/g, ''));
}
