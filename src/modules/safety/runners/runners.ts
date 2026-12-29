/**
 * Desk · Runners, "D8" (round 27 #22): every account, searchable by handle
 * or email, filtered to All / Reported / Closed / Flagged.
 *
 * **Safety reads only what is safety's.** The accounts come from
 * `modules/account` (`listAccounts`), and the route's server function wires
 * the two together: account imports safety, so an import from here would be
 * a cycle.
 *
 * **Reports here count only reports on the name or profile** (#22), so the
 * number says whether the account itself is the problem, not whether one of
 * their photos was.
 */
import { and, count, eq, inArray, isNotNull } from "drizzle-orm";
import type { drizzle } from "drizzle-orm/d1";

import {
  accountDeletions,
  reports,
  userProfiles,
} from "../../../db/schema-core";
import { readInChunks } from "../../../lib/chunked";
import type { NamingRows } from "../../../lib/sql/naming-rows";
import { maskedAddress } from "../../email";
import { runCountsOf } from "../../runs";

import { flaggedAmong, flaggedAtOf } from "./account-flags";

type Db = ReturnType<typeof drizzle<Record<string, never>>>;

/**
 * D8's STATE. `PENDING DELETE`: the runner's account has a deletion waiting.
 * Closed wins over it as the state: a closed account is hidden whether or
 * not it is leaving. It is still purged on its date (SA-L09), so the row
 * says that too (`DeskRunner.deletion`).
 */
export type RunnerState = "ACTIVE" | "PENDING DELETE" | "CLOSED";

/**
What account hands the Desk for each row (`AccountRow` in `modules/account`).
*/
export interface ListedAccount {
  userId: string;
  username: string | undefined;
  email: string;
  joinedAt: number;
}

/**
 * A deletion waiting on the account, whatever its state: when it was
 * asked for, when the purge comes, who scheduled it (round 64 #373:
 * `under_18` is the Desk's age closure), and when its purge started, once
 * it has (#1285): nothing can stop it then, Reopen included.
 */
export interface DeskDeletion {
  requestedAt: number;
  purgeAfter: number;
  cause: "asked" | "under_18";
  purgeStartedAt: number | undefined;
}

/**
 * A closed account's deletion link (round 64 #372): when it runs out,
 * whether it was used, and when it was read (#1469). Account reads it
 * (`deletionLinksOf`), and the route's server function hands it in, as
 * it does the accounts.
 */
export interface DeskDeletionLink {
  expiresAt: number;
  isUsed: boolean;
  readAt: number;
}

export interface DeskRunner extends ListedAccount {
  runs: number;
  reports: number;
  state: RunnerState;
  deletion: DeskDeletion | undefined;
  banReason: string | undefined;
  /**
   * When the account was closed, in epoch seconds, or `undefined` while it
   * is open. Reopen sends it back, and the lift is held to it (#1346).
   */
  bannedAt: number | undefined;
  /**
  The address as the Desk's deletion-link ask names it (round 64 #372).
  */
  maskedEmail: string;
  deletionLink: DeskDeletionLink | undefined;
  /**
   * When an intimate-image removal of theirs last flagged the account
   * for a decision (D-161 1); absent when no flag is open.
   */
  flaggedAt: number | undefined;
}

export interface RunnersFilter {
  query?: string | undefined;
  filter: "all" | "reported" | "flagged" | "closed";
}

const onProfile = eq(reports.subjectType, "profile");

/**
 * D8's filter as the rows that name its accounts (#1602). Reported, the
 * reports on a profile (`reports_subject`), Closed, the banned profiles
 * (`user_profiles_banned_at`), and Flagged, the removals that flag their
 * owner (`account-flags.ts`, `moderation_actions_action`), are read through
 * an index. All is no filter at all.
 */
export function runnersAmong(
  filter: RunnersFilter["filter"],
): NamingRows | undefined {
  return filterAmong[filter]?.();
}

const filterAmong: Readonly<
  Record<RunnersFilter["filter"], (() => NamingRows) | undefined>
> = {
  all: undefined,
  reported: () => ({
    table: reports,
    userId: reports.subjectId,
    where: onProfile,
  }),
  flagged: flaggedAmong,
  closed: () => ({
    table: userProfiles,
    userId: userProfiles.userId,
    where: isNotNull(userProfiles.bannedAt),
  }),
};

export type RunnerCounts = Readonly<Record<RunnersFilter["filter"], number>>;

/**
 * Round 28 #8: every filter link carries its whole-table count, whatever
 * is searched. `countOf` is account's `accountCount`, handed in by the
 * route's server function (an import from here would be a cycle), and each
 * count reads the filter's own rows, so a count and its list cannot
 * disagree.
 */
export async function runnerCounts(
  countOf: (among: NamingRows | undefined) => Promise<number>,
): Promise<RunnerCounts> {
  const [all, reported, closed, flagged] = await Promise.all([
    countOf(undefined),
    countOf(runnersAmong("reported")),
    countOf(runnersAmong("closed")),
    countOf(runnersAmong("flagged")),
  ]);
  return { all, reported, closed, flagged };
}

/**
 * Each listed account with its runs, its profile reports, its state, any
 * open flag and any deletion link, in the order the accounts came. Every
 * read is over at most a page of ids, in chunks under D1's 100-parameter
 * cap.
 */
export async function deskRunners(
  db: Db,
  accounts: readonly ListedAccount[],
  linksOf: (
    userIds: readonly string[],
  ) => Promise<[string, DeskDeletionLink][]>,
): Promise<DeskRunner[]> {
  const ids = accounts.map((account) => account.userId);
  const [runCounts, reportCounts, profiles, leaving, flags, links] =
    await Promise.all([
      readInChunks(ids, async (chunk) => runCountsOf(db, chunk)),
      readInChunks(ids, async (chunk) =>
        db
          .select({ userId: reports.subjectId, reports: count() })
          .from(reports)
          .where(and(onProfile, inArray(reports.subjectId, chunk)))
          .groupBy(reports.subjectId),
      ),
      readInChunks(ids, async (chunk) =>
        db
          .select({
            userId: userProfiles.userId,
            bannedAt: userProfiles.bannedAt,
            banReason: userProfiles.banReason,
          })
          .from(userProfiles)
          .where(inArray(userProfiles.userId, chunk)),
      ),
      // The whole claim: a primary-key seek, at most one row a runner.
      readInChunks(ids, async (chunk) =>
        db
          .select()
          .from(accountDeletions)
          .where(inArray(accountDeletions.userId, chunk)),
      ),
      readInChunks(ids, async (chunk) => [...(await flaggedAtOf(db, chunk))]),
      readInChunks(ids, linksOf),
    ]);
  const runsOf = new Map<string, number>();
  for (const row of runCounts) runsOf.set(row.userId, row.runs);
  const reportsOf = new Map<string, number>();
  for (const row of reportCounts) reportsOf.set(row.userId, row.reports);
  const profileOf = new Map<string, (typeof profiles)[number]>();
  for (const row of profiles) profileOf.set(row.userId, row);
  const deletionOf = new Map(
    leaving.map((row) => [
      row.userId,
      {
        requestedAt: row.requestedAt,
        purgeAfter: row.purgeAfter,
        cause: row.cause,
        purgeStartedAt: row.purgeStartedAt ?? undefined,
      },
    ]),
  );
  const flaggedAt = new Map(flags);
  const linkOf = new Map(links);
  return accounts.map((account) => {
    const profile = profileOf.get(account.userId);
    const deletion = deletionOf.get(account.userId);
    return {
      ...account,
      runs: runsOf.get(account.userId) ?? 0,
      reports: reportsOf.get(account.userId) ?? 0,
      state: stateOf(
        typeof profile?.bannedAt === "number",
        deletion !== undefined,
      ),
      deletion,
      banReason: profile?.banReason ?? undefined,
      bannedAt: profile?.bannedAt ?? undefined,
      maskedEmail: maskedAddress(account.email),
      deletionLink: linkOf.get(account.userId),
      flaggedAt: flaggedAt.get(account.userId),
    };
  });
}

function stateOf(isClosed: boolean, isLeaving: boolean): RunnerState {
  if (isClosed) return "CLOSED";
  return isLeaving ? "PENDING DELETE" : "ACTIVE";
}
