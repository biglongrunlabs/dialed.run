/**
 * The corpus' inputs for the app's reads: each a query, whose values are
 * all text.
 */
import { type CorpusInput, valuesOf, whole } from "./input";

const AN_ID = "01KB3WZ5R0A1B2C3D4E5F6G7H8";

/**
A parameter no row takes.
*/
const UNKNOWN = { color: "blue" };

const callInputs = [
  ...whole("query", {
    "no hour asked for": {},
    "a day, a quarter hour and an effort": {
      day: "tomorrow",
      at: "06:15",
      effort: "workout",
    },
    "a parameter the row does not name": UNKNOWN,
  }),
  ...valuesOf(
    "query",
    "day",
    {},
    {
      "a day further on": "saturday",
      "a day in capitals": "Today",
      "an empty day": "",
    },
  ),
  ...valuesOf(
    "query",
    "at",
    {},
    {
      now: "now",
      "the first quarter hour": "00:00",
      "the last quarter hour": "23:45",
      "a time between quarter hours": "06:20",
      "an hour of one digit": "6:15",
      "midnight as 24:00": "24:00",
      "a time with seconds": "06:15:00",
      "an empty time": "",
    },
  ),
  ...valuesOf(
    "query",
    "effort",
    {},
    { "an effort that is not one": "tempo", "an empty effort": "" },
  ),
];

const removalInputs = [
  ...whole("query", {
    "every removal": {},
    "a parameter the row does not name": UNKNOWN,
  }),
  ...valuesOf(
    "query",
    "since",
    {},
    {
      "an instant": "2026-11-02T07:00:00Z",
      "an instant with an offset": "2026-11-02T07:00:00-06:00",
      "an instant with a fraction": "2026-11-02T07:00:00.250Z",
      "a date": "2026-11-02",
      "an instant with no zone": "2026-11-02T07:00:00",
      "a date no month has": "2026-02-30",
      "seconds since 1970": "1794294000",
      "an empty instant": "",
    },
  ),
];

/**
A band by its floor, as each row that asks for one takes it.
*/
const bandInputs = [
  ...whole("query", {
    "no band": {},
    "a parameter the row does not name": { bandFloorC: "5", ...UNKNOWN },
  }),
  ...valuesOf(
    "query",
    "bandFloorC",
    {},
    {
      "a band": "5",
      "a band below zero": "-10",
      "a band's floor to the hundredth": "4.44",
      "a band's floor to the thousandth": "4.444",
      "a band colder than it takes": "-155",
      "a band with a unit": "5C",
      "an empty band": "",
    },
  ),
];

const bandHistoryInputs = [
  ...bandInputs,
  ...valuesOf(
    "query",
    "excludeKitId",
    { bandFloorC: "5" },
    {
      "a kit to leave out": AN_ID,
      "a kit's id in lower case": AN_ID.toLowerCase(),
      "a kit's id one character short": AN_ID.slice(1),
      "a kit's id one character long": `${AN_ID}0`,
      "a kit's id with a letter no id has": `${AN_ID.slice(1)}U`,
      "an empty kit's id": "",
    },
  ),
];

/**
 * A cursor is the API's own and the app only hands it back, so what
 * matters is that one the API did not write is refused.
 */
const feedInputs = [
  ...whole("query", {
    "the first page": {},
    "a parameter the row does not name": UNKNOWN,
  }),
  ...valuesOf(
    "query",
    "cursor",
    {},
    {
      "a cursor the API wrote":
        "MTc5NDI5NDAwMC4wMUtCM1daNVIwQTFCMkMzRDRFNUY2RzdIOA",
      "a cursor cut short": "MTc5NDI5NDAwMC4wMUtCM1daNVIwQTFCMkMzRDRFNUY2RzdI",
      "an id in place of a cursor": AN_ID,
      "an empty cursor": "",
    },
  ),
];

const placeInputs = [
  ...whole("query", {
    "a place": { lat: "41.88", lng: "-87.63" },
    "no place": {},
    "half a place": { lat: "41.88" },
    "the place furthest north and east": { lat: "90", lng: "180" },
    "a parameter the row does not name": {
      lat: "41.88",
      lng: "-87.63",
      ...UNKNOWN,
    },
  }),
  ...valuesOf(
    "query",
    "lat",
    { lng: "-87.63" },
    {
      "further north than it goes": "90.01",
      "a latitude finer than the hundredth": "41.881",
      "an empty latitude": "",
    },
  ),
  ...valuesOf(
    "query",
    "lng",
    { lat: "41.88" },
    {
      "further west than it goes": "-180.01",
      "a longitude finer than the hundredth": "-87.629",
      "an empty longitude": "",
    },
  ),
];

/**
Each read's inputs, by its `operationId`.
*/
export const readInputs: Readonly<Record<string, readonly CorpusInput[]>> = {
  call: callInputs,
  runRemovals: removalInputs,
  kitSignals: bandInputs,
  bandRuns: bandHistoryInputs,
  bandVerdicts: bandHistoryInputs,
  closetPieceWear: bandInputs,
  feed: feedInputs,
  feedConditions: placeInputs,
};
