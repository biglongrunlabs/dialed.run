/**
 * Audience: who may see an entry, and who a runner's new entries are for by
 * default (D-109). Import from `../contracts.ts`, not from here.
 */
import { z } from "zod";

/**
 * Every audience an entry can be stored with, so every one a reader must
 * handle. A tuple because drizzle's `text` enum needs one, and zod's
 * `.options` is typed as a plain array.
 */
export const audiences = ["private", "groups", "runners", "world"] as const;

export function audienceSchema() {
  return z.enum(audiences);
}
export type Audience = z.infer<ReturnType<typeof audienceSchema>>;

/**
 * What a writer may store until groups ship. `extract`, not
 * `exclude(["groups"])`: an audience added later is unwritable until it is
 * named here, rather than writable by default.
 */
export function writableAudienceSchema() {
  return audienceSchema().extract(["private", "runners", "world"]);
}
export type WritableAudience = z.infer<
  ReturnType<typeof writableAudienceSchema>
>;

/**
 * SHARED on screen: runners signed in to dialed.run. A new runner's
 * default.
 */
export function sharedAudience(): "runners" {
  return "runners" satisfies WritableAudience;
}

/**
 * PUBLIC on screen: anyone with the link, no sign-in (D-151). Only
 * `safety/rules/visibility.ts`'s `worldVisibleEntry` shows it to a signed-out
 * visitor.
 */
export function worldAudienceName(): "world" {
  return "world" satisfies WritableAudience;
}

/**
 * The audiences a signed-in stranger sees. Every read that shows an entry to
 * a signed-in runner other than its author tests for these
 * (`safety/rules/visibility.ts`), so a `groups` row is hidden from
 * strangers without anyone having to remember it.
 */
export function strangerAudiences() {
  return [
    sharedAudience(),
    worldAudienceName(),
  ] as const satisfies readonly WritableAudience[];
}

/**
 * `strangerAudiences` read in memory, for a row already loaded.
 */
export function isStrangerAudience(audience: Audience): boolean {
  const shown: readonly Audience[] = strangerAudiences();
  return shown.includes(audience);
}

/**
 * A stored audience as a writer may store it again. `groups`, which nothing
 * can write yet, becomes `private`: it shows nobody who was not meant to see
 * it.
 */
export function writableAudienceOf(audience: Audience): WritableAudience {
  const parsed = writableAudienceSchema().safeParse(audience);
  return parsed.success ? parsed.data : "private";
}

/**
 * The word a person reads for each audience, in the export's files and on
 * screen (D-109).
 */
export const audienceWord = {
  private: "private",
  groups: "groups",
  runners: "shared",
  world: "public",
} as const satisfies Record<Audience, string>;
export type AudienceWord = (typeof audienceWord)[Audience];

/**
 * The privacy floor: the fewest distinct runners an aggregate is counted
 * from before anyone sees it (D-108). The consensus block shows nothing
 * below it, and the Call's cohort reads no cell, and shows no share, counted
 * from fewer. `strangerAudiences` says whose runs count at all.
 */
export const MIN_RUNNERS = 5;
