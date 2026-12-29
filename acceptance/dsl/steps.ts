import type { PieceFlag, Runner, WorldPort } from "./ports";
import { ok, type Result } from "./result";
import type { Audience, PieceCategory, Verdict } from "./vocabulary";

/**
 * Givens many specs share, composed from the ports so every surface runs
 * them the same way. A given that refuses fails the spec there, through
 * `ok()`, rather than later at an assertion it was never about.
 */

/**
A piece in the runner's closet, by its id.
*/
export async function pieceIn(
  runner: Runner,
  name: string,
  category: PieceCategory,
): Promise<string> {
  return ok(await runner.closet.addPiece({ name, category })).pieceId;
}

/**
 * A run entered by hand with a kit attached: the run's id and the kit's.
 * `startedAt` is an ISO instant.
 */
export async function ranIn(
  runner: Runner,
  pieceIds: readonly string[],
  run: Readonly<{ distanceKm: number; minutes: number; startedAt: string }>,
): Promise<{ readonly runId: string; readonly kitId: string }> {
  const { runId } = ok(await runner.runs.logRun(run));
  const { kitId } = ok(await runner.runs.wear(runId, pieceIds));
  return { runId, kitId };
}

/**
A tee and shorts from the runner's closet, worn on a run: the ids of each.
*/
export async function ranInTeeAndShorts(
  runner: Runner,
  run: Parameters<typeof ranIn>[2],
) {
  const top = await pieceIn(runner, "Merino tee", "top");
  const shorts = await pieceIn(runner, "Split shorts", "bottom");
  return { top, shorts, ...(await ranIn(runner, [top, shorts], run)) };
}

/**
Trainers in the runner's closet, worn on one run of 10 km that was judged and shown to `audience`: their id and the kit's.
*/
export async function trainersJudged(
  runner: Runner,
  audience: Audience,
): Promise<{ readonly trainers: string; readonly kitId: string }> {
  const trainers = await pieceIn(runner, "Daily trainers", "shoes");
  const { kitId } = await ranIn(runner, [trainers], {
    distanceKm: 10,
    minutes: 55,
    startedAt: "2026-11-01T07:00:00Z",
  });
  ok(await runner.runs.giveVerdict(kitId, 0, audience));
  return { trainers, kitId };
}

/**
Trainers in the runner's closet with one judged run of 10 km, by their id.
*/
export async function trainersWornOnce(runner: Runner): Promise<string> {
  const { trainers } = await trainersJudged(runner, "private");
  return trainers;
}

/**
Whether a photo opens for its runner, and for another.
*/
interface PhotoOpens {
  readonly forItsRunner: boolean;
  readonly forAnother: boolean;
}

/**
What `whoOpensPhoto` finds of a photo only its runner may see.
*/
export const ITS_RUNNER_ALONE: {
  readonly there: PhotoOpens;
  readonly takenOff: PhotoOpens;
} = {
  there: { forItsRunner: true, forAnother: false },
  takenOff: { forItsRunner: false, forAnother: false },
};

/**
Who a photo opens for while it is there, and once `takeOff` has taken it off.
*/
export async function whoOpensPhoto(
  runners: { readonly itsRunner: Runner; readonly another: Runner },
  canOpen: (viewer: Runner) => Promise<boolean>,
  takeOff: () => Promise<Result<void>>,
): Promise<typeof ITS_RUNNER_ALONE> {
  const asked = async () => ({
    forItsRunner: await canOpen(runners.itsRunner),
    forAnother: await canOpen(runners.another),
  });
  const there = await asked();
  ok(await takeOff());
  return { there, takenOff: await asked() };
}

const DAY_MS = 86_400_000;

/**
 * `count` runs on consecutive mornings from `firstDay` (an ISO date), each
 * wearing the same kit and judged the same way, privately: a runner's
 * history in one band, which is what the Call counts.
 */
export async function judgedRuns(
  runner: Runner,
  count: number,
  kit: Readonly<{
    pieceIds: readonly string[];
    verdict: Verdict;
    flags?: readonly PieceFlag[];
  }>,
  firstDay: string,
): Promise<void> {
  const first = Date.parse(`${firstDay}T07:00:00Z`);
  for (let day = 0; day < count; day += 1) {
    const { kitId } = await ranIn(runner, kit.pieceIds, {
      distanceKm: 8,
      minutes: 45,
      startedAt: new Date(first + day * DAY_MS).toISOString(),
    });
    ok(
      await runner.runs.giveVerdict(
        kitId,
        kit.verdict,
        "private",
        kit.flags ?? [],
      ),
    );
  }
}

/**
 * `judgedRuns` in dry weather that feels like `feelsLikeC`, from `from` (an
 * ISO date): a history in the band that feel is in. The weather holds on
 * after it.
 */
export async function judgedAt(
  world: WorldPort,
  runner: Runner,
  {
    feelsLikeC,
    count,
    from,
    ...kit
  }: Readonly<{ feelsLikeC: number; count: number; from: string }> &
    Parameters<typeof judgedRuns>[2],
): Promise<void> {
  await world.weatherHolds({ feelsLikeC, precip: "dry" });
  await judgedRuns(runner, count, kit, from);
}

/**
One top's history: how often it was judged, at which feel, how, and from which day.
*/
interface TopHistory {
  readonly feelsLikeC: number;
  readonly count: number;
  readonly from: string;
  readonly verdict: Verdict;
  readonly flag?: PieceFlag["flag"];
}

/**
 * Two tops in the runner's closet, by their ids, each judged on runs of
 * its own: the warm one's first. The weather holds at the light one's
 * feel after it.
 */
export async function topsJudged(
  world: WorldPort,
  runner: Runner,
  tops: Readonly<{ warm: TopHistory; light: TopHistory }>,
): Promise<{ readonly warm: string; readonly light: string }> {
  const judged = async (name: string, { flag, ...history }: TopHistory) => {
    const pieceId = await pieceIn(runner, name, "top");
    await judgedAt(world, runner, {
      ...history,
      pieceIds: [pieceId],
      flags: flag === undefined ? [] : [{ pieceId, flag }],
    });
    return pieceId;
  };
  const warm = await judged("Long sleeve", tops.warm);
  const light = await judged("Race singlet", tops.light);
  return { warm, light };
}

/**
 * `count` other runners, each with one piece of `category` worn on one run
 * on `day` (an ISO date) and judged privately: a cohort in one band.
 */
export async function runnersWhoJudged(
  newRunner: () => Promise<Runner>,
  count: number,
  judged: Readonly<{ category: PieceCategory; verdict: Verdict; day: string }>,
): Promise<void> {
  for (let each = 0; each < count; each += 1) {
    const other = await newRunner();
    const piece = await pieceIn(other, "Their piece", judged.category);
    await judgedRuns(
      other,
      1,
      { pieceIds: [piece], verdict: judged.verdict },
      judged.day,
    );
  }
}
