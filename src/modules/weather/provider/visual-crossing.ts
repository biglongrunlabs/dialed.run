/**
 * Visual Crossing Timeline API adapter — the only `WeatherProvider`
 * implementation (docs/architecture.md: "Weather is an adapter"). Every
 * consumed field is zod-parsed (trust boundary); every call carries
 * `AbortSignal.timeout` (CLAUDE.md resilience law 4). `observation` and
 * `forecast` share one Timeline query — the API serves both past and
 * future dates from the same endpoint shape.
 *
 * **No retries here, by law 3.** Every call is one attempt, and the retry
 * lives where the state does: an observation that fails leaves the run's
 * `weather_status` at `pending`, and the hourly `weather-retry` cron
 * (`ops/desk/crons.ts`) re-drives it; a normals read that fails degrades to the
 * latitude heuristic, because a starter list only orders rows and is not
 * worth a second ten-second wait on a signup.
 */
import { z } from "zod";

import { isTimeZone } from "../../../lib/dates";
import { UpstreamError } from "../../../lib/errors";
import { readCappedText } from "../../../lib/read-capped";
import { LAST_SECOND, celsius, textUpTo } from "../../../lib/sized";
import {
  ZONE_NAME_MAX,
  weatherObservationSchema,
  type ClimatePlace,
  type WeatherObservation,
  type WeatherProvider,
} from "../../../lib/contracts";

const TIMEOUT_MS = 10_000;

/**
 * Thrown for an adapter failure: a request that failed or timed out, a
 * non-2xx, a missing key, an answer too large or failing its schema. A body
 * that breaks off while it is read, or is not JSON, throws its own error
 * instead. `attachObservation` treats any of them as retryable (law 5).
 */
export class WeatherUnavailableError extends UpstreamError {
  constructor(message: string, options?: { cause?: unknown }) {
    super("WeatherUnavailableError", message, options);
  }
}

/**
 * The most of an answer that is read: a megabyte, many times one record
 * with its day's summary.
 */
export const ANSWER_MAX_BYTES = 1_048_576;

/**
 * The most a reading in an answer is taken to be, a million of its unit,
 * and the longest its words for the sky. Both are past anything the
 * provider sends: what an hour's weather may be is `weatherObservationSchema`'s
 * to say, and it reads everything this lets through.
 */
export const READING_MAX = 1_000_000;
export const CONDITIONS_MAX = 2000;

const visualCrossingHourSchema = z.object({
  datetimeEpoch: z.number().int().lte(LAST_SECOND),
  temp: z.number().lte(READING_MAX),
  feelslike: z.number().lte(READING_MAX),
  humidity: z.number().lte(READING_MAX),
  windspeed: z.number().lte(READING_MAX),
  precip: z.number().lte(READING_MAX).nullable().optional(),
  conditions: textUpTo(CONDITIONS_MAX),
});

/**
 * A single-datetime Timeline answer with `include=current`: the conditions
 * at the requested moment (Visual Crossing picks the nearest hour) under
 * `currentConditions`. It also sends the day's summary under `days`, which
 * nothing here reads.
 *
 * **One record, where a day is twenty-four** (OPS-6): without the include, a
 * datetime query costs 24. Verified against the live API on 2026-09-26
 * (`queryCost: 1`).
 */
const visualCrossingCurrentSchema = z.object({
  currentConditions: visualCrossingHourSchema,
  /**
   * The location's IANA zone, at the response root (R-96). Text too long for
   * a zone's name, or not text, is dropped here, and one `Intl` refuses is
   * dropped when the observation is built: a bad label must not fail the
   * whole observation.
   */
  timezone: textUpTo(ZONE_NAME_MAX).optional().catch(undefined),
});

/**
 * `include=stats` adds a `normal` block whose every field is a
 * `[min, mean, max]` triple over the provider's statistical period
 * (verified live, 2026-09-11). Only the mean is read, for two fields.
 *
 * The include value is **`stats`**: `normals` is accepted and silently
 * returns nothing. An `elements=` filter strips the block (`timelineUrl`).
 */
const normalTripleSchema = z.tuple([celsius(), celsius(), celsius()]);
const normalDaySchema = z.object({
  normal: z.object({
    tempmin: normalTripleSchema,
    tempmax: normalTripleSchema,
  }),
});

const visualCrossingStatsSchema = z.object({
  // One day is asked for and one is the answer. A tuple, not
  // `array().length(1)`, because only a tuple types `days[0]` as present, so
  // reading it needs no unreachable guard.
  days: z.tuple([normalDaySchema]),
});

const MEAN = 1;

/**
 * A Timeline URL, for both reads.
 *
 * **No `elements=` filter, on either read**: on the stats read it silently
 * strips the `normal` block (see `normalTripleSchema`).
 */
function timelineUrl(
  location: string,
  date: string,
  include: "current" | "stats",
  apiKey: string,
): URL {
  const url = new URL(
    `https://weather.visualcrossing.com/VisualCrossingWebServices/rest/services/timeline/${location}/${date}`,
  );
  url.searchParams.set("unitGroup", "metric");
  url.searchParams.set("include", include);
  url.searchParams.set("contentType", "json");
  url.searchParams.set("key", apiKey);
  return url;
}

/**
 * The path segment the Timeline endpoint resolves a place from: `lat,lng`
 * verbatim, or a typed label, which it geocodes upstream (verified
 * 2026-09-16: `Omaha,NE` answers as 41.26, −95.94 with the same `normal`
 * block as the coordinates do).
 *
 * The label is a runner's own text landing in a URL path, so it is
 * encoded rather than trusted — a `/` in it would otherwise be read as a
 * second segment and the date as a third.
 */
function locationPath(place: ClimatePlace): string {
  return place.kind === "coordinates"
    ? `${String(place.lat)},${String(place.lng)}`
    : labelPath(place.label);
}

function labelPath(label: string): string {
  return encodeURIComponent(label);
}

/**
 * One Timeline request, parsed or refused. Every read goes through here, so
 * none can miss the timeout or the parse (law 4).
 */
async function timelineJson<TSchema extends z.ZodType>(
  url: URL,
  schema: TSchema,
  what: string,
  fetchImpl: typeof fetch,
): Promise<z.output<TSchema>> {
  const response = await timelineFetch(url, what, fetchImpl);
  return await timelineBody(response, schema, what);
}

/**
 * The request itself, under the timeout, with a failure named for what it
 * was. The rejection is named by its kind alone (`TypeError`,
 * `TimeoutError`) and is not kept as the cause: a rejection's message can
 * carry the request's URL, and the URL carries the key.
 */
async function timelineFetch(
  url: URL,
  what: string,
  fetchImpl: typeof fetch,
): Promise<Response> {
  try {
    return await fetchImpl(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (error) {
    const kind = error instanceof Error ? error.name : typeof error;
    throw new WeatherUnavailableError(
      `Visual Crossing ${what} request failed: ${kind}`,
    );
  }
}

/**
 * The second half of every read: refuse a non-2xx, take the body as
 * `unknown`, no more of it than `ANSWER_MAX_BYTES`, parse it.
 */
async function timelineBody<TSchema extends z.ZodType>(
  response: Response,
  schema: TSchema,
  what: string,
): Promise<z.output<TSchema>> {
  if (!response.ok) {
    throw new WeatherUnavailableError(
      `Visual Crossing ${what} responded ${String(response.status)}`,
    );
  }
  const answer = await readCappedText(
    response,
    ANSWER_MAX_BYTES,
    (detail) =>
      new WeatherUnavailableError(`Visual Crossing ${what} response ${detail}`),
  );
  const body: unknown = JSON.parse(answer);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new WeatherUnavailableError(
      `Visual Crossing ${what} response failed validation`,
      { cause: parsed.error },
    );
  }
  return parsed.data;
}

async function fetchTimeline(
  lat: number,
  lng: number,
  at: Date,
  apiKey: string | undefined,
  fetchImpl: typeof fetch,
): Promise<WeatherObservation> {
  if (apiKey === undefined || apiKey === "") {
    throw new WeatherUnavailableError(
      "VISUAL_CROSSING_API_KEY is not configured",
    );
  }
  // Epoch seconds, not a local date-time: Timeline reads
  // `yyyy-MM-ddTHH:mm:ss` in the location's own zone, which the adapter
  // does not know until the answer names it. Epoch seconds are UTC by
  // definition, so the moment asked about is the moment meant.
  const moment = String(Math.floor(at.getTime() / 1000));
  const parsed = await timelineJson(
    timelineUrl(
      locationPath({ kind: "coordinates", lat, lng }),
      moment,
      "current",
      apiKey,
    ),
    visualCrossingCurrentSchema,
    "observation",
    fetchImpl,
  );
  const hour = parsed.currentConditions;
  const mapped = {
    tempC: hour.temp,
    feelsLikeC: hour.feelslike,
    humidity: hour.humidity,
    windKph: hour.windspeed,
    precipMm: hour.precip ?? 0,
    condition: hour.conditions,
    // Degrade, don't fail (law 5): an unusable zone costs the run its
    // local date, not its weather. Spread rather than `timeZone:
    // undefined`, which `exactOptionalPropertyTypes` would reject.
    ...(isTimeZone(parsed.timezone) && { timeZone: parsed.timezone }),
  };
  const observation = weatherObservationSchema.safeParse(mapped);
  if (!observation.success) {
    throw new WeatherUnavailableError(
      "Visual Crossing hour mapped to an invalid observation",
      { cause: observation.error },
    );
  }
  return observation.data;
}

/**
 * Mid-January and mid-July of whatever year it is.
 *
 * **The year does not change the answer** (measured 2026-09-16): `normal` is
 * a statistic keyed by day of year, the same for a past, near or far date.
 *
 * The hemisphere is not switched: the two dates give the cold end and the
 * warm end of the year on either side of the equator, and the caller takes
 * the min and the max. "Winter" and "summer" are northern shorthand.
 */
const WINTER_PROBE_DAY = "01-15";
const SUMMER_PROBE_DAY = "07-15";

/**
 * How many provider requests one normals read makes: one per probe day.
 * The budget counts each (`modules/weather/normals.ts`).
 */
export const NORMALS_REQUESTS = [WINTER_PROBE_DAY, SUMMER_PROBE_DAY].length;

function probeDate(now: Date, monthDay: string): string {
  return `${String(now.getUTCFullYear())}-${monthDay}`;
}

async function fetchNormalDay(
  location: string,
  date: string,
  apiKey: string,
  fetchImpl: typeof fetch,
): Promise<{ lowC: number; highC: number }> {
  const parsed = await timelineJson(
    timelineUrl(location, date, "stats", apiKey),
    visualCrossingStatsSchema,
    "stats",
    fetchImpl,
  );
  const [day] = parsed.days;
  return { lowC: day.normal.tempmin[MEAN], highC: day.normal.tempmax[MEAN] };
}

/**
 * Builds the live adapter. `fetchImpl` is injectable so unit tests never
 * touch the network (default is the ambient global `fetch`), and `now` so
 * a test can pin which year the normals probes ask for.
 */
export function createVisualCrossingProvider(
  apiKey: string | undefined,
  fetchImpl: typeof fetch = fetch,
  now: () => Date = () => new Date(),
): WeatherProvider {
  return {
    async climateNormals(place) {
      if (apiKey === undefined || apiKey === "") {
        throw new WeatherUnavailableError(
          "VISUAL_CROSSING_API_KEY is not configured",
        );
      }
      // Sequential, not parallel: a failure on the first makes the second
      // pointless, and the caller degrades either way.
      const location = locationPath(place);
      const today = now();
      const winter = await fetchNormalDay(
        location,
        probeDate(today, WINTER_PROBE_DAY),
        apiKey,
        fetchImpl,
      );
      const summer = await fetchNormalDay(
        location,
        probeDate(today, SUMMER_PROBE_DAY),
        apiKey,
        fetchImpl,
      );
      return {
        winterLowC: Math.min(winter.lowC, summer.lowC),
        summerHighC: Math.max(winter.highC, summer.highC),
      };
    },
    observation(lat, lng, at) {
      return fetchTimeline(lat, lng, at, apiKey, fetchImpl);
    },
    forecast(lat, lng, at) {
      return fetchTimeline(lat, lng, at, apiKey, fetchImpl);
    },
  };
}
