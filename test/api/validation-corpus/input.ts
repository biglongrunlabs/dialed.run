/**
 * What a corpus input is, and the two ways its cases are written: whole,
 * or one member's values beside the rest of an accepted input.
 */

/**
Which of a request's parts an input is.
*/
export type CorpusPart = "query" | "body";

export interface CorpusInput {
  readonly name: string;
  readonly part: CorpusPart;
  readonly input: Readonly<Record<string, unknown>>;
}

/**
 * Whole inputs, by name.
 */
export function whole(
  part: CorpusPart,
  inputs: Readonly<Record<string, CorpusInput["input"]>>,
): readonly CorpusInput[] {
  return Object.entries(inputs).map(([name, input]) => ({ name, part, input }));
}

/**
 * One member's values, by name, each sent beside the rest of an input the
 * row accepts.
 */
export function valuesOf(
  part: CorpusPart,
  member: string,
  rest: CorpusInput["input"],
  values: Readonly<Record<string, unknown>>,
): readonly CorpusInput[] {
  return Object.entries(values).map(([name, value]) => ({
    name,
    part,
    input: { ...rest, [member]: value },
  }));
}
