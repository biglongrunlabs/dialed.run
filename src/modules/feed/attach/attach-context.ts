/**
 * What A2 needs to know about the run it is attaching a kit to.
 *
 * **The run's own GPS and time, never the device's.** Round 22 (A2
 * Waiting): *"Location isn't asked here: A2 reads the run's own GPS, never
 * the device's."* The screen used to ask the browser for a position and
 * match against the weather *now*, where the runner was standing — so a
 * run logged at lunch was suggested the kit for a lunchtime that never
 * happened, and a denied prompt left the screen waiting on an answer that
 * was not coming. The run's observation is the band it was run in.
 *
 * Two reads, because they cost differently and the board draws them
 * separately. The context — distance, conditions, the closet grouped and
 * matched — is cheap and backs the screen's first frame: *"the picker, the
 * photo row and the button are A2 at rest, from the first frame."* The
 * suggestion scans up to two hundred of the runner's own entries and is
 * what the screen waits on: *"Only most-likely changes."*
 *
 * A file of its own rather than more of `entries.ts`, which this lane
 * shares with another; the two reads here are A2's and only A2's.
 */
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { outfitEntries, runs } from "../../../db/schema-core";
import { coreDb } from "../../../env";
import type { Audience } from "../../../lib/contracts";
import { ulidSchema } from "../../../lib/ids";
import { pinPrimary } from "../../../lib/sql/d1-session";
import { selectOwnedRow } from "../../../lib/sql/owned";
import { runsWithEntry } from "../../runs/awaiting";
import { captureException } from "../../ops/sentry";
import { type Conditions, conditionsOrNone } from "../conditions";
import { defaultAudienceFor } from "../entries";
import { pickerGroups } from "./picker";
import type { PickerGroup } from "./picker";
import { nearestPriorEntry } from "./prefill";
import type { PrefillCandidate } from "./prefill";

export const attachRunInput = z.object({ runId: ulidSchema });

export interface AttachContext {
  distanceM: number;
  /**
  The run's own conditions, or none — indoor, no location, no weather yet.
  */
  conditions: Conditions | undefined;
  groups: PickerGroup[];
  /**
   * The entry this run already has, when it has one. A2 does not choose a
   * kit for it: `attachKit` never replaces a kit, so a pick here would be
   * dropped without a word. The route sends the runner on to A3 for this
   * entry instead.
   */
  entryId: string | undefined;
  /**
   * The run's weather is still on its way: no conditions yet, and the
   * fetch has not given up (Round 62 · 351, #1107). A2 says the suggestion
   * comes with it, and asks again (`./weather-wait`), rather than "No
   * weather on this run", which is for a run whose fetch failed or that
   * had none to fetch.
   */
  isWeatherPending: boolean;
}

/**
 * The run, if it is this runner's. Scoped in SQL: a run that is someone
 * else's reads exactly as one that is not there, which is the answer both
 * deserve on a screen that only ever shows your own.
 */
async function ownRun(userId: string, runId: string) {
  const [run] = await runsWithEntry(coreDb())
    .where(and(eq(runs.id, runId), eq(runs.userId, userId)))
    .limit(1);
  return run;
}

/**
 * The run's conditions. Read from `DIALED_WEATHER` by the run's own cache
 * key — a second database, so the correlation is assembled in code and not
 * joined (CLAUDE.md, D1 discipline's one exception). From its primary, as
 * the runs screens read it: the runner may have just set them (#2248).
 */
async function conditionsOf(
  run: NonNullable<Awaited<ReturnType<typeof ownRun>>>,
  report: typeof captureException,
): Promise<Conditions | undefined> {
  pinPrimary("weather");
  const observations = await conditionsOrNone(
    [run],
    { runId: run.id, surface: "attach-conditions" },
    report,
  );
  return observations.get(run.id);
}

/**
 * The runner's own run and its conditions, or nothing when the run is not
 * theirs or not there (see `ownRun`).
 */
export async function ownRunConditions(
  userId: string,
  runId: string,
  report: typeof captureException = captureException,
): Promise<
  | {
      run: NonNullable<Awaited<ReturnType<typeof ownRun>>>;
      conditions: Conditions | undefined;
    }
  | undefined
> {
  const run = await ownRun(userId, runId);
  return run === undefined
    ? undefined
    : { run, conditions: await conditionsOf(run, report) };
}

export async function attachContext(
  userId: string,
  runId: string,
): Promise<AttachContext | undefined> {
  const found = await ownRunConditions(userId, runId);
  if (found === undefined) return undefined;
  return {
    distanceM: found.run.distanceM,
    conditions: found.conditions,
    groups: await pickerGroups(userId, found.conditions),
    entryId: found.run.entryId ?? undefined,
    isWeatherPending:
      found.conditions === undefined && found.run.weatherStatus === "pending",
  };
}

/**
 * Who sees the kit on a run: the audience of the entry it has, or what a
 * new one would start at, which is the runner's default. Apart from
 * `attachContext`, since only the app's picker asks it.
 */
export async function kitAudience(
  userId: string,
  { entryId }: Pick<AttachContext, "entryId">,
): Promise<Audience> {
  const database = coreDb();
  const entry =
    entryId === undefined
      ? undefined
      : await selectOwnedRow(database, outfitEntries, { id: entryId, userId });
  return entry?.audience ?? defaultAudienceFor(database, userId);
}

/**
 * The most-likely kit for this run: the runner's own nearest past entry to
 * the conditions this run was actually run in. Nothing when the run has no
 * conditions — there is nothing to be near — and the screen says so.
 */
export async function prefillForRun(
  userId: string,
  runId: string,
): Promise<PrefillCandidate | undefined> {
  const found = await ownRunConditions(userId, runId);
  return found?.conditions === undefined
    ? undefined
    : nearestPriorEntry(userId, found.conditions);
}
