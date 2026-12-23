/**
 * The corpus' inputs for the app's writes: each a JSON body, or the query
 * of a row that takes no body. A photo's form is a file, which JSON cannot
 * hold, so it has none here.
 */
import { type CorpusInput, valuesOf, whole } from "./input";

const RUN_ID = "01KB3WZ5R0A1B2C3D4E5F6G7H8";
const PIECE_ID = "01KB3WZ5R0A1B2C3D4E5F6G7J9";

/**
The most pieces a kit holds.
*/
const FULL_KIT = Array.from({ length: 40 }, () => PIECE_ID);

const LINK = "https://shop.example.com/tee";

/**
A link of `length` characters.
*/
function linkOf(length: number): string {
  return LINK.padEnd(length, "e");
}

/**
The body of a link's read takes any text: the read says whether it is a link.
*/
const linkInputs = [
  ...whole("body", {
    "a link": { url: LINK },
    nothing: {},
    "a member the row does not name": { url: LINK, title: "Tee" },
  }),
  ...valuesOf(
    "body",
    "url",
    {},
    {
      "words that are no link": "merino tee",
      "an empty link": "",
      "the longest link": linkOf(2048),
      "a link one character too long": linkOf(2049),
      "a link that is a number": 7,
    },
  ),
];

/**
 * One member's values on a top that is otherwise accepted.
 */
function topWith(
  member: string,
  values: Readonly<Record<string, unknown>>,
): readonly CorpusInput[] {
  return whole(
    "body",
    Object.fromEntries(
      Object.entries(values).map(([name, value]) => [
        name,
        { garment: { category: "top", name: "Merino tee", [member]: value } },
      ]),
    ),
  );
}

const pieceInputs = [
  ...whole("body", {
    "a name and a category": {
      garment: { category: "shoes", name: "Daily trainers" },
    },
    "everything a top takes": {
      garment: {
        category: "top",
        name: "Merino tee",
        brand: "Example",
        size: "M",
        color: "Obsidian",
        colorName: "black",
        colorHex: "#1f2a44",
        visibilityLevel: "reflective",
        productUrl: LINK,
        gender: "unisex",
        estTempLowC: -5,
        estTempHighC: 12.5,
        type: "tee",
        layer: "base",
        weight: "light",
        fabric: "merino",
        windResistant: false,
        waterResistant: false,
      },
    },
    nothing: {},
    "a member the row does not name": {
      garment: { category: "shoes", name: "Daily trainers" },
      idempotencyKey: RUN_ID,
    },
    "a garment with no category": { garment: { name: "Merino tee" } },
    "a category that is not one": {
      garment: { category: "hat", name: "Beanie" },
    },
    "a garment with no name": { garment: { category: "top" } },
    "a member another category has": {
      garment: { category: "shoes", name: "Daily trainers", layer: "base" },
    },
    "a type another category has": {
      garment: { category: "bottom", name: "Shorts", type: "tee" },
    },
  }),
  ...topWith("name", {
    "an empty name": "",
    "the longest name": "n".repeat(80),
    "a name one character too long": "n".repeat(81),
    "the longest name in flags": "🇫🇷".repeat(40),
    "a name one flag too long": "🇫🇷".repeat(41),
  }),
  ...topWith("brand", {
    "an empty brand": "",
    "the longest brand": "b".repeat(60),
    "a brand one character too long": "b".repeat(61),
  }),
  ...topWith("size", {
    "the longest size": "s".repeat(20),
    "a size one character too long": "s".repeat(21),
  }),
  ...topWith("color", {
    "the longest color": "c".repeat(30),
    "a color one character too long": "c".repeat(31),
  }),
  ...topWith("colorHex", {
    "a hex in capitals": "#1F2A44",
    "a hex of three digits": "#abc",
    "a hex with no mark": "1f2a44",
  }),
  ...topWith("productUrl", {
    "a link with no scheme": "shop.example.com/tee",
    "a link on http": LINK.replace("https:", "http:"),
    "a link to an app": "javascript:alert(1)",
    "a link as long as one may be": linkOf(2048),
    "a link longer than one may be": linkOf(2049),
  }),
  ...topWith("estTempLowC", {
    "the coldest it is for": -150,
    "colder than it can be for": -150.5,
    "a temperature that is text": "5",
  }),
];

const kitInputs = [
  ...whole("body", {
    "a run and a piece": { runId: RUN_ID, pieceIds: [PIECE_ID] },
    "a run and nothing worn": { runId: RUN_ID, pieceIds: [] },
    nothing: {},
    "a member the row does not name": {
      runId: RUN_ID,
      pieceIds: [PIECE_ID],
      note: "windy",
    },
  }),
  ...valuesOf(
    "body",
    "runId",
    { pieceIds: [PIECE_ID] },
    {
      "a run's id in lower case": RUN_ID.toLowerCase(),
      "a run's id one character short": RUN_ID.slice(1),
      "an empty run's id": "",
    },
  ),
  ...valuesOf(
    "body",
    "pieceIds",
    { runId: RUN_ID },
    {
      "the most pieces": FULL_KIT,
      "one piece too many": [...FULL_KIT, PIECE_ID],
      "one id that is not one": [PIECE_ID, "tee"],
      "a piece that is not in a list": PIECE_ID,
    },
  ),
];

/**
The least a verdict sends.
*/
const VERDICT = {
  verdict: "dialed",
  visibility: "shared",
  tags: [],
  flags: [],
  revision: 0,
};

const verdictInputs = [
  ...whole("body", {
    "a verdict alone": VERDICT,
    "a verdict with all of it": {
      verdict: "a_bit_warm",
      visibility: "private",
      tags: ["overheated_late", "hands_sweaty"],
      flags: [{ pieceId: PIECE_ID, flag: "too_much" }],
      effort: "steady",
      revision: 3,
    },
    nothing: {},
    "a member the row does not name": { ...VERDICT, note: "windy" },
  }),
  ...valuesOf("body", "verdict", VERDICT, {
    "a verdict that is not one": "perfect",
    "a verdict as its number": 0,
  }),
  ...valuesOf("body", "visibility", VERDICT, {
    "a kit for the open web": "public",
    "an audience by its stored name": "runners",
  }),
  ...valuesOf("body", "tags", VERDICT, {
    "a tag that is not one": ["windy"],
    "as many tags as there are": Array.from({ length: 9 }, () => "chafed"),
    "more tags than there are": Array.from({ length: 10 }, () => "chafed"),
  }),
  ...valuesOf("body", "flags", VERDICT, {
    "a flag taken off": [{ pieceId: PIECE_ID }],
    "a flag that is not one": [{ pieceId: PIECE_ID, flag: "itchy" }],
    "a flag on no piece": [{ flag: "too_much" }],
    "a flag's member the row does not name": [
      { pieceId: PIECE_ID, note: "itchy" },
    ],
  }),
  ...valuesOf("body", "effort", VERDICT, {
    "an effort that is not one": "tempo",
  }),
  ...valuesOf("body", "revision", VERDICT, {
    "a revision below zero": -1,
    "half a revision": 1.5,
    "a revision that is text": "3",
  }),
];

/**
The photo to take off, by its version.
*/
const photoRemovalInputs = [
  ...whole("query", {
    "a photo's version": { v: PIECE_ID },
    "no version": {},
    "a parameter the row does not name": { v: PIECE_ID, size: "card" },
  }),
  ...valuesOf(
    "query",
    "v",
    {},
    {
      "a version in lower case": PIECE_ID.toLowerCase(),
      "a version one character short": PIECE_ID.slice(1),
      "a version one character long": `${PIECE_ID}0`,
      "a version with a letter no id has": `${PIECE_ID.slice(1)}U`,
      "an empty version": "",
    },
  ),
];

/**
Each write's inputs, by its `operationId`.
*/
export const writeInputs: Readonly<Record<string, readonly CorpusInput[]>> = {
  startLinkRead: linkInputs,
  addClosetPiece: pieceInputs,
  removePiecePhoto: photoRemovalInputs,
  attachKit: kitInputs,
  submitVerdict: verdictInputs,
};
