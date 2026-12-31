/**
 * Which terms a runner accepted, and whether that is the current version.
 *
 * **Only published terms can be accepted** (D-93). Until `docs/legal/terms.md`
 * carries the owner's published mark (`./legal-markdown`) there are no current
 * terms: sign-up records nothing, nobody is prompted and nobody is refused. Once
 * it does, every account without an acceptance of that version is behind.
 *
 * **The version is the terms' own "Version N." line**, read from the file and
 * never restated as a constant, so bumping the text bumps the version.
 *
 * Behind, the root's gate (`../ops/gate.ts`) shows the terms prompt in front of
 * the app, and the auth gate refuses the runner (`auth/terms-gate.ts`).
 */
import { desc, eq } from "drizzle-orm";
import type { drizzle } from "drizzle-orm/d1";

import terms from "../../../../docs/legal/terms.md?raw";
import { termsAcceptances } from "../../../db/schema-core";
import { nowSeconds } from "../../../lib/now";
import { changeSummaryOf, publishedText } from "./legal-markdown";

type Db = ReturnType<typeof drizzle>;

/**
 * The terms' "**Version N.**" line, at the start of a line: the draft's
 * banner above it never matches, and neither does a later sentence that
 * mentions a version.
 */
const VERSION_LINE = /^\*\*Version (\d+)\.\*\*/mu;

/**
 * The version a terms text declares. Without one it cannot be accepted, so it
 * throws.
 */
export function termsVersionOf(text: string): number {
  const digits = VERSION_LINE.exec(text)?.[1];
  if (digits === undefined) {
    throw new Error('the terms need a "**Version N.**" line');
  }
  return Number(digits);
}

/**
 * The version of the published terms this build ships — or `undefined`
 * while `docs/legal/terms.md` is unpublished, which is "no current terms":
 * nothing to accept, nothing to record, nobody behind.
 */
export function currentTermsVersion(text: string = terms): number | undefined {
  const published = publishedText(text);
  return published === undefined ? undefined : termsVersionOf(published);
}

/**
 * How an acceptance happened, read from the schema's column, not restated:
 * `page` is the prompt's Accept.
 */
export type AcceptanceWay = NonNullable<
  (typeof termsAcceptances.$inferInsert)["how"]
>;

/**
 * One acceptance, unsent: the caller batches it with the write it belongs
 * to (the account's first, at sign-up) or awaits it (Accept). A repeat for
 * the same version keeps the first row, its time and its way (law 8b), so a
 * double press, a replayed request or a hook that runs twice records one
 * acceptance.
 */
export function acceptanceOf(
  db: Db,
  userId: string,
  version: number,
  now: number,
  how: AcceptanceWay,
) {
  // batch-unguarded -- an acceptance of this version already there is the
  // one that counts (law 8b), and nothing beside it needs it to be new
  return db
    .insert(termsAcceptances)
    .values({ userId, version, acceptedAt: now, how })
    .onConflictDoNothing();
}

/**
 * What sign-up records beside the account's first write: its acceptance of
 * the published terms (the sign-up page says creating an account agrees to
 * them), or nothing at all while none are published (D-93).
 */
export function signUpAcceptances(
  db: Db,
  userId: string,
  current: number | undefined,
  now: number,
) {
  return current === undefined
    ? []
    : [acceptanceOf(db, userId, current, now, "sign-up")];
}

/**
 * The runner's latest acceptance, unsent: one seek on
 * `terms_acceptances_pk` (it leads with the runner and carries the
 * version, so the row is never read). Unsent so the one auth gate can
 * batch it with the leaving check (`auth/terms-gate.ts`).
 */
// fallow-ignore-next-line code-duplication -- a runner's newest terms acceptance; it rhymes with safety's due-quarantine read only in select, where, order and limit
export function latestAcceptanceOf(db: Db, userId: string) {
  return db
    .select({ version: termsAcceptances.version })
    .from(termsAcceptances)
    .where(eq(termsAcceptances.userId, userId))
    .orderBy(desc(termsAcceptances.version))
    .limit(1);
}

/**
 * Where a runner stands on the terms: no terms are published (D-93's
 * first-class state — nothing is asked of anyone), they accepted the
 * current version, or they are behind it, with the version they are asked
 * to accept.
 */
export type TermsStanding =
  | { readonly state: "unpublished" }
  | { readonly state: "current" }
  | { readonly state: "behind"; readonly version: number };

export function termsStandingOf(
  latest: number | undefined,
  current: number | undefined,
): TermsStanding {
  if (current === undefined) return { state: "unpublished" };
  // No acceptance reads as version 0, below every version the terms'
  // line can declare.
  return (latest ?? 0) < current
    ? { state: "behind", version: current }
    : { state: "current" };
}

export async function termsStanding(
  db: Db,
  userId: string,
  current: number | undefined = currentTermsVersion(),
): Promise<TermsStanding> {
  const [latest] = await latestAcceptanceOf(db, userId);
  return termsStandingOf(latest?.version, current);
}

/**
 * The prompt's Accept: the version the runner was shown, recorded — but
 * only while it is still the current one. A deploy between the page and
 * the press would otherwise record acceptance of a text they never saw,
 * and so would a press while no terms are published; `stale` sends them
 * back to read what is current now.
 */
export type AcceptResult = "accepted" | "stale";

export async function acceptTerms(
  db: Db,
  userId: string,
  shown: number,
  current: number | undefined = currentTermsVersion(),
  now: number = nowSeconds(),
): Promise<AcceptResult> {
  if (shown !== current) return "stale";
  await acceptanceOf(db, userId, current, now, "page");
  return "accepted";
}

/**
 * What `/account/terms` shows. `none` is anyone with nothing to accept, whom
 * the route sends home.
 *
 * `isFirst` is a runner who has never accepted: nothing changed for them, so
 * there is no summary. A version bump has the owner's summary
 * (`changeSummaryOf`), empty until one is written.
 */
export type TermsPromptView =
  | {
      readonly state: "ask";
      readonly version: number;
      readonly isFirst: boolean;
      readonly changed: readonly string[];
    }
  | { readonly state: "none" };

export async function termsPromptView(
  db: Db,
  userId: string | undefined,
  current: number | undefined = currentTermsVersion(),
  summary: readonly string[] = changeSummaryOf(terms),
): Promise<TermsPromptView> {
  if (userId === undefined) return { state: "none" };
  const [latest] = await latestAcceptanceOf(db, userId);
  const standing = termsStandingOf(latest?.version, current);
  if (standing.state !== "behind") return { state: "none" };
  const isFirst = latest === undefined;
  return {
    state: "ask",
    version: standing.version,
    isFirst,
    changed: isFirst ? [] : summary,
  };
}
