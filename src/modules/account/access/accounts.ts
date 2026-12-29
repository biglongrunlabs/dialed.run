/**
 * Every account, for the Desk's list (D8). What the Desk adds to each row is its
 * own, and so is its filter, which arrives as the rows that name its accounts
 * (`NamingRows`).
 *
 * A filter's accounts are the outer loop, each found in `user` by its key:
 * `CROSS JOIN` keeps SQLite from turning it, so a page and its count read the
 * rows the filter matches, not every account.
 */
import { and, count, desc, eq, or, sql } from "drizzle-orm";
import type { drizzle } from "drizzle-orm/d1";

import { user } from "../../../db/schema-auth";
import { userProfiles } from "../../../db/schema-core";
import type { NamingRows } from "../../../lib/sql/naming-rows";

type Db = ReturnType<typeof drizzle>;

export interface AccountRow {
  userId: string;
  username: string | undefined;
  email: string;
  /**
  Epoch seconds.
  */
  joinedAt: number;
}

/**
 * Which accounts to list: a prefix typed into the search box, and the
 * caller's filter (D8's Reported, Closed and Flagged), the rows that
 * name its accounts. An account named twice is listed once. No filter is
 * every account.
 */
export interface AccountsQuery {
  query?: string | undefined;
  among?: NamingRows | undefined;
}

export const ACCOUNTS_PAGE = 100;

/**
 * A handle or an address that begins with what was typed, any case, with
 * or without the "@" in front of a handle. By position, not by `LIKE`: D1
 * refuses a `LIKE` pattern over 50 bytes, and the box takes an address of
 * up to 254 characters. A typed `%` or `_` is then a character like any
 * other, with nothing to escape. Handles are stored lowercased; an address
 * is compared lowercased. No index serves this search.
 */
function matching(query: string | undefined) {
  // An empty query needs no guard of its own: `instr` finds "" at 1, so it
  // matches every row, exactly as no filter does.
  if (query === undefined) return;
  const prefix = query.replace(/^@/u, "").toLowerCase();
  return or(
    sql`instr(${userProfiles.username}, ${prefix}) = 1`,
    sql`instr(LOWER(${user.email}), ${prefix}) = 1`,
  );
}

function matched(db: Db, among: NamingRows) {
  return db
    .selectDistinct({ userId: among.userId })
    .from(among.table)
    .where(among.where)
    .as("matched");
}

const accountColumns = {
  userId: user.id,
  username: userProfiles.username,
  email: user.email,
  joinedAt: user.createdAt,
};

/**
 * A page of accounts, newest first: every account through
 * `user_created_at`, or a filter's, read from its own rows.
 */
function accountsPage(db: Db, { query, among }: AccountsQuery) {
  if (among === undefined) {
    return db
      .select(accountColumns)
      .from(user)
      .leftJoin(userProfiles, eq(userProfiles.userId, user.id))
      .where(matching(query));
  }
  const accounts = matched(db, among);
  return db
    .select(accountColumns)
    .from(accounts)
    .crossJoin(user)
    .leftJoin(userProfiles, eq(userProfiles.userId, user.id))
    .where(and(eq(user.id, accounts.userId), matching(query)));
}

export async function listAccounts(
  db: Db,
  filter: AccountsQuery,
): Promise<AccountRow[]> {
  const rows = await accountsPage(db, filter)
    .orderBy(desc(user.createdAt))
    .limit(ACCOUNTS_PAGE);
  return rows.map((row) => ({
    userId: row.userId,
    username: row.username ?? undefined,
    email: row.email,
    joinedAt: Math.floor(row.joinedAt.getTime() / 1000),
  }));
}

/**
 * Every account, or a filter's: the same `among` `listAccounts` takes, so a
 * filter's count and its list cannot differ.
 */
export async function accountCount(
  db: Db,
  among?: NamingRows,
): Promise<number> {
  if (among === undefined) return await db.$count(user);
  const accounts = matched(db, among);
  const rows = await db
    .select({ accounts: count() })
    .from(accounts)
    .crossJoin(user)
    .where(eq(user.id, accounts.userId));
  // A count is one row; the sum reads it with no fallback for a row that
  // cannot be missing.
  return rows.reduce((total, row) => total + row.accounts, 0);
}
