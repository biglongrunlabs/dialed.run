/**
 * E1's compact line (FEED-9): how many runners logged the viewer's
 * conditions, by the same match as Your conditions, at the place the
 * profile saved. It never asks for a location: no saved place, no reading
 * there, or too few runners is no line.
 *
 * Late on purpose: the reading for now can cost a provider call, so the
 * Following feed's loader hands this over unawaited and the posts never
 * wait for it (`useLateLine`).
 */
import { captureException } from "../../ops/sentry";
import { consensusAt, type ConsensusResult } from "./consensus";
import { conditionsHome } from "./home";

export type CompactConditions = Extract<ConsensusResult, { status: "matched" }>;

/**
 * The line at the viewer's saved place, or none. Never rejects (law 5): it
 * only adds to the feed, so a failure goes to Sentry and no line is drawn.
 * `consensus` and `report` are parameters for tests.
 */
export async function compactConditions(
  userId: string,
  nowEpochSeconds: number,
  consensus: typeof consensusAt = consensusAt,
  report: typeof captureException = captureException,
): Promise<CompactConditions | undefined> {
  try {
    const { coords } = await conditionsHome(userId);
    if (coords === undefined) return undefined;
    const result = await consensus(
      coords.lat,
      coords.lng,
      nowEpochSeconds,
      userId,
    );
    return result?.status === "matched" ? result : undefined;
  } catch (error) {
    report(error, { userId, surface: "compact-conditions" });
    return undefined;
  }
}
