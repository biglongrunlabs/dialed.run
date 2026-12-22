/**
 * The validation corpus' inputs (design 385): what the app may send each
 * operation, written by hand, at both sides of every rule. The verdicts
 * are not written here: `validation-corpus.test.ts` asks the operation's
 * own schemas for them and writes both to
 * `openapi/validation-corpus.json`, which the Swift client's tests replay.
 *
 * Lengths are where the two languages part. zod counts code points, and
 * Swift's `String.count` counts what a reader sees, so a flag is two here
 * and one there: Swift has to count `unicodeScalars`.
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

const EMAIL = "runner@example.com";
const PASSWORD = "correct horse";

/**
An address of `length` characters, its domain in labels a host may have.
*/
function emailOf(length: number): string {
  const domain = `@${"d".repeat(60)}.${"d".repeat(60)}.${"d".repeat(60)}.example.com`;
  return `${"a".repeat(length - domain.length)}${domain}`;
}

/**
 * Whole inputs, by name.
 */
function whole(
  part: CorpusPart,
  inputs: Readonly<Record<string, CorpusInput["input"]>>,
): readonly CorpusInput[] {
  return Object.entries(inputs).map(([name, input]) => ({ name, part, input }));
}

/**
 * One member's values, by name, each sent beside the rest of an input the
 * row accepts.
 */
function valuesOf(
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

const signInInputs = [
  ...whole("body", {
    "an address and a password": { email: EMAIL, password: PASSWORD },
    "no address": { password: PASSWORD },
    "no password": { email: EMAIL },
    nothing: {},
    "a member the row does not name": {
      email: EMAIL,
      password: PASSWORD,
      rememberMe: true,
    },
  }),
  ...valuesOf(
    "body",
    "email",
    { password: PASSWORD },
    {
      "an address with a tag": "runner+dialed@example.com",
      "the longest address": emailOf(254),
      "an address one character too long": emailOf(255),
      "an empty address": "",
      "an address with no domain": "runner",
      "an address with no top-level domain": "runner@example",
      "an address with a space before it": ` ${EMAIL}`,
      "an address with two dots together": "run..ner@example.com",
      "an address with an accented letter": "rünner@example.com",
      "an address that is a number": 7,
    },
  ),
  ...valuesOf(
    "body",
    "password",
    { email: EMAIL },
    {
      "a password of one character": "x",
      "a password of a space": " ",
      "the longest password": "x".repeat(128),
      "a password one character too long": "x".repeat(129),
      "the longest password in emoji": "🏃".repeat(128),
      "a password one emoji too long": "🏃".repeat(129),
      "the longest password in flags": "🇫🇷".repeat(64),
      "a password one flag too long": "🇫🇷".repeat(65),
      "an empty password": "",
      "a password that is a number": 7,
    },
  ),
];

const closetInputs = [
  ...whole("query", {
    "no filter": {},
    "every filter": {
      category: "top",
      minTempC: "-5",
      maxTempC: "12.5",
      windResistant: "true",
      waterResistant: "false",
      performance: "most_dialed",
      includeRetired: "true",
    },
    "the coldest above the warmest": { minTempC: "20", maxTempC: "5" },
    "two refused at once": { category: "hat", performance: "best" },
    "a parameter the row does not name": { color: "blue" },
    "a flag written as a number": { windResistant: "1" },
    "a flag in capitals": { waterResistant: "TRUE" },
    "an empty flag": { includeRetired: "" },
    "a bucket that is not one": { performance: "best" },
    "the warmest it takes": { maxTempC: "150" },
    "warmer than it takes": { maxTempC: "150.01" },
  }),
  ...valuesOf(
    "query",
    "category",
    {},
    {
      "a category that is not one": "hat",
      "a category in capitals": "Top",
      "an empty category": "",
      "a parameter given twice": ["top", "bottom"],
    },
  ),
  ...valuesOf(
    "query",
    "minTempC",
    {},
    {
      "the coldest it takes": "-150",
      "colder than it takes": "-150.01",
      "a temperature to the hundredth": "4.25",
      "a temperature to the thousandth": "4.255",
      "a temperature with a decimal comma": "4,5",
      "a temperature with a plus sign": "+4",
      "a temperature with an exponent": "1e1",
      "an empty temperature": "",
    },
  ),
];

const photoInputs = whole("query", {
  "no version": {},
  "the longest version": { v: "v".repeat(40) },
  "a version one character too long": { v: "v".repeat(41) },
  "a parameter the row does not name": { size: "card" },
});

/**
Each operation's inputs, by its `operationId`.
*/
export const corpusInputs: Readonly<Record<string, readonly CorpusInput[]>> = {
  "sign-in": signInInputs,
  closet: closetInputs,
  closetPhoto: photoInputs,
};
