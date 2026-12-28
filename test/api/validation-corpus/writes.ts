/**
 * The corpus' inputs for the app's writes: each a JSON body, or the query
 * of a row that takes no body. A photo's form is a file, which JSON cannot
 * hold, so it has none here.
 */
import {
  RUN_METERS_MAX,
  RUN_SECONDS_MAX,
} from "../../../src/lib/contracts/runs";
import { ROW_ID_MAX } from "../../../src/lib/ids";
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
  ...topWith("estTempHighC", {
    "the warmest it is for": 150,
    "warmer than it can be for": 150.5,
  }),
  ...topWith("productId", {
    "a product's id": PIECE_ID,
    "the longest product's id": "p".repeat(ROW_ID_MAX),
    "a product's id one character too long": "p".repeat(ROW_ID_MAX + 1),
  }),
  ...topWith("colorName", { "a color name that is not one": "obsidian" }),
  ...topWith("visibilityLevel", {
    "a visibility that is not one": "invisible",
  }),
  ...topWith("gender", {
    "a cut for children": "kids",
    "a cut that is not one": "any",
  }),
  ...topWith("layer", { "a layer that is not one": "middle" }),
  ...topWith("weight", { "a weight that is not one": "featherweight" }),
  ...topWith("fabric", { "a fabric that is not one": "chainmail" }),
  ...topWith("windResistant", { "wind resistance in words": "true" }),
  ...topWith("waterResistant", { "water resistance in words": "true" }),
];

/**
Who may see a kit, each word the app sends and one that is stored.
*/
const AUDIENCES = {
  "a kit for its runner alone": "private",
  "a kit for signed-in runners": "shared",
  "a kit for the open web": "public",
  "an audience by its stored name": "runners",
};

/**
A kit's revision, as `GET /v1/kits/{kitId}` said it or not.
*/
const REVISIONS = {
  "a revision below zero": -1,
  "half a revision": 1.5,
  "a revision that is text": "3",
};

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
  ...valuesOf(
    "body",
    "visibility",
    { runId: RUN_ID, pieceIds: [PIECE_ID] },
    AUDIENCES,
  ),
];

/**
A change of a kit's pieces the row accepts: what it needs, and no more.
*/
const PIECES = { pieceIds: [PIECE_ID], revision: 3 };

const kitPiecesInputs = [
  ...whole("body", {
    "a kit's pieces and its revision": PIECES,
    nothing: {},
    "a member the row does not name": { ...PIECES, note: "windy" },
  }),
  ...valuesOf("body", "pieceIds", PIECES, {
    "no piece left": [],
    "the most pieces": FULL_KIT,
    "one piece too many": [...FULL_KIT, PIECE_ID],
    "one id that is not one": [PIECE_ID, "tee"],
    "a piece that is not in a list": PIECE_ID,
  }),
  ...valuesOf("body", "revision", PIECES, REVISIONS),
  ...valuesOf("body", "visibility", PIECES, AUDIENCES),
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
  ...valuesOf("body", "visibility", VERDICT, AUDIENCES),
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
  ...valuesOf("body", "revision", VERDICT, REVISIONS),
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
A workout the row accepts: what it needs, and no more.
*/
const WORKOUT = {
  startedAt: "2026-03-03T06:42:00-05:00",
  durationS: 1800,
  distanceM: 5000,
  externalId: "0f8fad5b-d9cb-469f-a165-70867728950e",
};

/**
 * A workout from Apple Health. The row also refuses a start too far from
 * now, which is the clock's to say and not the schema's, so no input here
 * is about it.
 */
const healthRunInputs = [
  ...whole("body", {
    "what a workout needs": WORKOUT,
    "everything a workout takes": {
      ...WORKOUT,
      indoor: false,
      rpe: 7,
      lat: 44.98,
      lng: -93.27,
    },
    nothing: {},
    "a member the row does not name": { ...WORKOUT, heartRate: 150 },
  }),
  ...valuesOf("body", "startedAt", WORKOUT, {
    "a start in UTC": "2026-03-03T11:42:00Z",
    "a start with a fraction of a second": "2026-03-03T06:42:00.123-05:00",
    "a start with no offset": "2026-03-03T06:42:00",
    "a start with no time": "2026-03-03",
    "a start on a day no month has": "2026-02-30T06:42:00Z",
    "a start in seconds": 1_772_538_120,
  }),
  ...valuesOf("body", "durationS", WORKOUT, {
    "a run of one second": 1,
    "a run of no time": 0,
    "the longest run": RUN_SECONDS_MAX,
    "a run one second too long": RUN_SECONDS_MAX + 1,
    "a part of a second": 1800.5,
    "a duration in words": "1800",
  }),
  ...valuesOf("body", "distanceM", WORKOUT, {
    "a part of a metre": 0.5,
    "no distance": 0,
    "a distance below none": -1,
    "the farthest run": RUN_METERS_MAX,
    "a run one metre too far": RUN_METERS_MAX + 1,
    "a distance in words": "5000",
  }),
  ...valuesOf("body", "indoor", WORKOUT, {
    "a run indoors": true,
    "indoors in words": "true",
  }),
  ...valuesOf("body", "rpe", WORKOUT, {
    "the least effort": 1,
    "less than the least effort": 0,
    "the most effort": 10,
    "more than the most effort": 11,
    "a part of an effort": 6.5,
  }),
  ...valuesOf(
    "body",
    "lat",
    { ...WORKOUT, lng: 0 },
    {
      "the north pole": 90,
      "north of the pole": 90.01,
      "the south pole": -90,
      "south of the pole": -90.01,
    },
  ),
  ...valuesOf(
    "body",
    "lng",
    { ...WORKOUT, lat: 0 },
    {
      "the farthest east": 180,
      "farther east than that": 180.01,
      "the farthest west": -180,
      "farther west than that": -180.01,
    },
  ),
  ...valuesOf("body", "externalId", WORKOUT, {
    "a workout's id in capitals": "0F8FAD5B-D9CB-469F-A165-70867728950E",
    "a workout's id with no hyphens": "0f8fad5bd9cb469fa16570867728950e",
    "a run's own id in its place": RUN_ID,
    "an empty id": "",
  }),
];

/**
Each write's inputs, by its `operationId`.
*/
export const writeInputs: Readonly<Record<string, readonly CorpusInput[]>> = {
  startLinkRead: linkInputs,
  addClosetPiece: pieceInputs,
  removePiecePhoto: photoRemovalInputs,
  attachKit: kitInputs,
  changeKitPieces: kitPiecesInputs,
  healthRun: healthRunInputs,
  submitVerdict: verdictInputs,
};
