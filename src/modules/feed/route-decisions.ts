/**
 * Decisions the feed's routes and components make. This file is in the
 * client bundle, so nothing it imports by value may reach `src/env`
 * (`client-side-reaches-no-server` in `.dependency-cruiser.cjs`). That is
 * why the functions that need a query take it as a callback.
 */
import { handleText } from "./following/components/Handle";

/**
 * Whether to ask this viewer for a verdict on this entry. `hasBudget` is a
 * query, so it is a callback and runs last: a stranger's page never costs
 * one.
 */
export async function shouldAskForVerdict(
  entry: { userId: string; verdict: number | undefined },
  viewerId: string | undefined,
  hasBudget: () => Promise<boolean>,
): Promise<boolean> {
  return (
    viewerId === entry.userId &&
    entry.verdict === undefined &&
    (await hasBudget())
  );
}

/**
 * The band this entry's conditions fall in and the runner's history in it,
 * or neither: A3's history line and generated chips are both about a band,
 * so an entry with no conditions has nothing to fetch.
 */
export async function bandContextFor<THistory>(
  entry: { conditions: { feelsLikeC: number } | undefined },
  bandFloorFor: (feelsLikeC: number) => number,
  historyFor: (bandFloorC: number) => Promise<THistory>,
): Promise<{ bandFloor: number | undefined; history: THistory | undefined }> {
  if (entry.conditions === undefined) {
    return { bandFloor: undefined, history: undefined };
  }
  const bandFloor = bandFloorFor(entry.conditions.feelsLikeC);
  return { bandFloor, history: await historyFor(bandFloor) };
}

/**
 * DS2: the backlog is linked only when at least two runs lack a verdict.
 * Asked where the link is drawn (`Feed`), not by the backlog page, which
 * shows one row to somebody who typed the URL.
 */
export const BACKLOG_MINIMUM = 2;

export function isBacklogWorthOpening(unjudgedCount: number): boolean {
  return unjudgedCount >= BACKLOG_MINIMUM;
}

/**
 * The head H and D carry: never indexed (D-53). Set per route although the
 * site's default is also `noindex` (`ops/public-web/og/site-head.ts`), so
 * a change to that default does not index a runner's profile or entries.
 */
export function noindexHead(): {
  meta: { name: string; content: string }[];
} {
  return { meta: [{ name: "robots", content: "noindex" }] };
}

/**
 * The `ReportAffordance` subject for the runner H shows
 * (`/feed/u/$handle`). Here rather than in the route, because a test cannot
 * import a route file and a runner with no handle needs a fallback.
 */
export function profileReportSubject(profile: {
  userId: string;
  username?: string | null | undefined;
}): {
  type: "profile";
  id: string;
  label: string;
  authorId: string;
  authorName: string | undefined;
} {
  return {
    type: "profile",
    id: profile.userId,
    // With its "@": the foot link reads "Report or block @x".
    label: handleText(profile.username),
    authorId: profile.userId,
    authorName: profile.username ?? undefined,
  };
}
