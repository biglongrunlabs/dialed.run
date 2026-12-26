/**
 * TCX parser, read as a stream (`xml-events.ts`). Laps carry their own time and
 * distance independent of GPS, so a treadmill export (no `<Position>`) imports
 * as `indoor` with real totals.
 *
 * A run is every lap, not the first: a Garmin export writes one per auto-lap.
 * A lap's `TotalTimeSeconds` stops when the watch is paused, so the laps' sum
 * is moving time (D-111); the run's duration is `elapsedSeconds`.
 */
import { runDraftSchema } from "../../../lib/contracts";
import type { ParseTally, RunDraft, RunSource } from "../../../lib/contracts";
import {
  RunParseError,
  child,
  elevationGainMeters,
  fileMetrics,
  isRecord,
  present,
  readDate,
  readNumber,
  sum,
} from "./shared";
import { isAt, readXml } from "./xml-events";

interface Position {
  lat: number;
  lon: number;
}

function positionOf(point: unknown): Position | undefined {
  if (!isRecord(point) || !isRecord(point.Position)) return undefined;
  const lat = readNumber(point.Position.LatitudeDegrees);
  const lon = readNumber(point.Position.LongitudeDegrees);
  return lat === undefined || lon === undefined ? undefined : { lat, lon };
}

/**
One lap total, or NaN when it is missing, unreadable or negative.

NaN marks the lap, and one marked lap refuses the whole file — the refusal
a single-lap file without a total has always earned — rather than dropping
that lap and importing a run shorter than the one that happened. Zero is a
real total (a lap button pressed twice, a lap spent stood at a crossing)
and adds nothing.
*/
function lapTotal(value: unknown): number {
  const total = readNumber(value) ?? NaN;
  return total >= 0 ? total : NaN;
}

interface LapReading {
  seconds: number;
  metres: number;
  position: Position | undefined;
  // The lap's own StartTime, in epoch milliseconds, where it is readable.
  startMs: number | undefined;
  // Every trackpoint's altitude, in order, where it has one.
  altitudes: number[];
}

/**
 * A lap as the file gave it, before its totals are judged.
 */
interface LapFound {
  startTime: string | undefined;
  // Every `TotalTimeSeconds` and `DistanceMeters` directly under the lap.
  // One of each is a total; none, or more than one, is not.
  seconds: unknown[];
  metres: unknown[];
  // The first trackpoint position in the lap, and every altitude.
  position: Position | undefined;
  altitudes: number[];
}

const ACTIVITY = ["TrainingCenterDatabase", "Activities", "Activity"] as const;
const LAP = [...ACTIVITY, "Lap"] as const;
const LAP_SECONDS = [...LAP, "TotalTimeSeconds"] as const;
const LAP_METRES = [...LAP, "DistanceMeters"] as const;
const TRACKPOINT = [...LAP, "Track", "Trackpoint"] as const;

/**
 * The most laps a TCX's activity may hold. A watch laps a mile or a
 * kilometre at a time, or each lap of a track, so a day-long race is a few
 * hundred; past this the file is refused.
 */
export const MAX_TCX_LAPS = 2000;

/**
 * The laps of the file's first activity, in order. Only the first
 * activity is read: v1 imports one run per file, and a multi-activity
 * export (a multisport session, say) is out of scope rather than summed.
 *
 * A lap's two totals and each of its trackpoints are built whole, read,
 * and let go; nothing else in the file is kept.
 */
function lapsIn(bytes: ArrayBuffer, tally: ParseTally): LapFound[] {
  const laps: LapFound[] = [];
  let activities = 0;
  // The lap being read. A total's path and a trackpoint's run through
  // their lap's, so one is always open by the time either arrives.
  let lap: LapFound;
  readXml(
    bytes,
    "tcx",
    {
      open(path, attributes) {
        if (isAt(path, ACTIVITY)) activities += 1;
        if (activities !== 1) return false;
        if (isAt(path, LAP)) {
          if (laps.length >= MAX_TCX_LAPS) {
            throw new RunParseError(
              `tcx: more than ${String(MAX_TCX_LAPS)} laps`,
            );
          }
          lap = {
            startTime: attributes.StartTime,
            seconds: [],
            metres: [],
            position: undefined,
            altitudes: [],
          };
          laps.push(lap);
        }
        return (
          isAt(path, TRACKPOINT) ||
          isAt(path, LAP_SECONDS) ||
          isAt(path, LAP_METRES)
        );
      },
      value(path, node) {
        if (isAt(path, LAP_SECONDS)) lap.seconds.push(node);
        else if (isAt(path, LAP_METRES)) lap.metres.push(node);
        else {
          lap.position ??= positionOf(node);
          const altitude = readNumber(child(node, "AltitudeMeters"));
          lap.altitudes.push(...present(altitude));
        }
      },
    },
    tally,
  );
  return laps;
}

/**
 * The one value of a list, or nothing when it holds none or several.
 */
function only(values: readonly unknown[]): unknown {
  return values.length === 1 ? values[0] : undefined;
}

function readLap(lap: LapFound): LapReading {
  return {
    seconds: lapTotal(only(lap.seconds)),
    metres: lapTotal(only(lap.metres)),
    position: lap.position,
    startMs: readDate(lap.startTime)?.getTime(),
    altitudes: lap.altitudes,
  };
}

/**
 * Elapsed seconds from the run's start to the latest lap end, never less than
 * the laps' timer time. A lap ends at its own `StartTime` plus its timer time.
 *
 * Read off the laps, not the trackpoints: one point with a bad clock would set
 * the whole duration, and no cap tells that from a real pause.
 *
 * A pause between laps is counted, because the next lap starts after it. One
 * inside the last lap is not, so this can under-read elapsed time but never
 * invents it.
 */
function elapsedSeconds(
  readings: readonly LapReading[],
  startMs: number,
  lapSeconds: number,
): number {
  let elapsedS = lapSeconds;
  for (const reading of readings) {
    if (reading.startMs === undefined) continue;
    const lapEndS = (reading.startMs - startMs) / 1000 + reading.seconds;
    elapsedS = Math.max(elapsedS, lapEndS);
  }
  return elapsedS;
}

export const tcxSource: RunSource = {
  kind: "tcx",
  async parse(bytes: ArrayBuffer, tally: ParseTally = {}): Promise<RunDraft> {
    // The reader is synchronous; see gpx.ts for why this stays async.
    await Promise.resolve();
    const laps = lapsIn(bytes, tally);
    const firstLap = laps[0];
    if (firstLap === undefined) {
      throw new RunParseError("tcx: no Lap element found", {
        problem: "no-track",
      });
    }

    // For the refusals below, which name the lap they found wrong.
    const count = String(laps.length);
    const startedAtDate = readDate(firstLap.startTime);
    if (startedAtDate === undefined)
      throw new RunParseError(
        `tcx: lap 1 of ${count} has no readable StartTime`,
        { problem: "no-track" },
      );

    const readings = laps.map((lap) => readLap(lap));
    const unusable = readings.findIndex(
      (reading) =>
        Number.isNaN(reading.seconds) || Number.isNaN(reading.metres),
    );
    if (unusable !== -1)
      throw new RunParseError(
        `tcx: lap ${String(unusable + 1)} of ${count} has no usable TotalTimeSeconds/DistanceMeters`,
        { problem: "no-track" },
      );

    const lapSeconds = sum(readings.map((reading) => reading.seconds));
    const distanceM = sum(readings.map((reading) => reading.metres));
    if (!(lapSeconds > 0 && distanceM > 0))
      throw new RunParseError(
        `tcx: ${count} lap(s) sum to zero TotalTimeSeconds or DistanceMeters`,
        { problem: "no-track" },
      );

    // Where the run started is the first fix in any lap: a watch still
    // acquiring through the whole first lap has not made the run indoor.
    const position = readings.find(
      (reading) => reading.position !== undefined,
    )?.position;

    const startMs = startedAtDate.getTime();
    const elapsedS = elapsedSeconds(readings, startMs, lapSeconds);

    const isIndoor = position === undefined;
    const altitudes = readings.flatMap((reading) => reading.altitudes);
    const parsed = runDraftSchema().safeParse({
      startedAt: Math.floor(startMs / 1000),
      // Rounded once, after summing: rounding each lap would drift by up
      // to half a second a lap.
      durationS: Math.round(elapsedS),
      distanceM,
      indoor: isIndoor,
      title: "Imported run",
      ...(position && { lat: position.lat, lng: position.lon }),
      ...fileMetrics(isIndoor, lapSeconds, elevationGainMeters(altitudes)),
    });
    if (!parsed.success)
      throw new RunParseError("tcx: assembled draft failed runDraftSchema", {
        cause: parsed.error,
      });
    return parsed.data;
  },
};
