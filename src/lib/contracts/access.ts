/**
 * Invite-only sign-up (D-39), and the refusals of sign-up and log-in: one
 * copy for the forms, the Desk and the server's gate.
 */
import { z } from "zod";

import { viewerClockLabel } from "../dates";
import { textUpTo } from "../sized";
import { APPEAL_ADDRESS } from "./contact";

/**
 * **The one flag.** On, sign-up needs a code, by email and Google alike;
 * off, it is open. Flipping it is the owner's call (D-38).
 */
export function isSignUpInviteOnly() {
  return true;
}

/**
 * How long the Desk's Revoke can be undone. Until then an owed invite email
 * still goes, since Undo puts the code back.
 */
export const REVOKE_UNDO_S = 10;

/**
 * The characters a code is made of: no 0/O and no 1/I, so a code read
 * aloud or off a screen cannot be mistyped into a different one.
 */
export function inviteAlphabet() {
  return "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
}

/**
 * `DIAL-` and two groups of four, `DIAL-7KQ2-M9XP`: 32^8 codes (40 bits),
 * out of reach of guessing online. The field takes it with or without the
 * middle hyphen.
 */
export function invitePrefix() {
  return "DIAL-";
}
const INVITE_GROUP_LENGTH = 4;
const INVITE_GROUPS = 2;

/**
 * A code's whole shape, built when a code is checked rather than at load, so
 * its mutants run only against the tests that check one.
 */
function inviteShape(): RegExp {
  const group = `[${inviteAlphabet()}]{${String(INVITE_GROUP_LENGTH)}}`;
  return new RegExp(
    `^${invitePrefix()}${Array.from({ length: INVITE_GROUPS }, () => group).join("-")}$`,
  );
}

function grouped(characters: string): string {
  const groups: string[] = [];
  for (let at = 0; at < characters.length; at += INVITE_GROUP_LENGTH) {
    groups.push(characters.slice(at, at + INVITE_GROUP_LENGTH));
  }
  return groups.join("-");
}

/**
 * A spent, revoked, unknown or misshapen code all read as `invalid`, from
 * the form and the server alike, so none tells a prober which it was.
 */
export const INVITE_COPY = {
  missing: "Enter the code from your invite.",
  invalid: "That code doesn't work. Check it, or request access.",
} as const;

/**
 * A code as it is stored and compared: case ignored, spaces and
 * hyphens dropped, then `DIAL-` and the groups' hyphen put where they go,
 * whether or not they were typed. `DIAL` can only be the prefix: the
 * alphabet has no `I`, so no code starts with it (#2290).
 */
export function normalizeInviteCode(typed: string): string {
  const compact = typed.replaceAll(/[\s-]/gu, "").toUpperCase();
  const word = invitePrefix().replace("-", "");
  const body = compact.startsWith(word) ? compact.slice(word.length) : compact;
  return `${invitePrefix()}${grouped(body)}`;
}

/**
 * More than a code takes however it is typed, spaces and hyphens
 * included: anything longer is not one.
 */
export const INVITE_TYPED_MAX = 64;

/**
The field, as the form and the server parse it.
*/
export function inviteCodeField() {
  return textUpTo(INVITE_TYPED_MAX, INVITE_COPY.invalid)
    .min(1, INVITE_COPY.missing)
    .transform(normalizeInviteCode)
    .refine((code) => inviteShape().test(code), INVITE_COPY.invalid);
}

/**
 * A fresh code, from `random` (`crypto.getRandomValues` in production, a
 * fixed source in a test). The modulo is unbiased: 256 is a multiple of
 * the alphabet's 32 characters.
 */
export function mintInviteCode(
  random: (length: number) => Uint8Array = (length) =>
    crypto.getRandomValues(new Uint8Array(length)),
): string {
  const bytes = random(INVITE_GROUP_LENGTH * INVITE_GROUPS);
  const body = Array.from(
    bytes,
    (byte) => inviteAlphabet()[byte % inviteAlphabet().length],
  ).join("");
  return `${invitePrefix()}${grouped(body)}`;
}

/**
 * The access request's note, in characters, and where its counter starts to
 * show.
 */
export const ACCESS_NOTE_MAX = 140;
export const ACCESS_NOTE_COUNT_FROM = 120;

/**
 * How long an access request's confirm link works (owner, 2026-11-21):
 * an ask counts only once its address is confirmed by it.
 */
export const ACCESS_CONFIRM_HOURS = 48;

/**
 * What a public form says when Turnstile refused the browser.
 */
export function turnstileRefusedLine() {
  return "We couldn't check this browser. Reload the page and try again.";
}

/**
 * **The blocked US states** (D-141, R-159): no new account from a request
 * Cloudflare places in one. Mississippi's HB 1126 (2024) and Tennessee's
 * Protecting Children from Social Media Act (Tenn. Code Ann. §47-18-5701 et
 * seq.) require every account creator's age to be verified, and dialed.run
 * checks no ID. Existing accounts, signing in and asking for access stay
 * open: the request keeps its state (`access_requests.blocked_region`), and
 * the Desk will not invite it.
 *
 * **Lifting a state is deleting its line**, and only on a court order
 * enjoining the law as to non-parties: one that protects only the plaintiffs
 * does not cover dialed.run. Its waiting requests become invitable at once,
 * because the Desk reads this list, not the tag.
 *
 * Keyed by Cloudflare's `request.cf.regionCode` (ISO 3166-2 without `US-`).
 */
export const BLOCKED_US_REGIONS = {
  MS: "Mississippi",
  TN: "Tennessee",
} as const;

export type BlockedRegion = keyof typeof BLOCKED_US_REGIONS;

/**
The listed states' names, as one sentence says them.
*/
function blockedNames(): string {
  return Object.values(BLOCKED_US_REGIONS).join(" or ");
}

/**
 * Whether a state code is one of `BLOCKED_US_REGIONS` now — its own key,
 * not an inherited one.
 */
export function isBlockedRegion(code: string): code is BlockedRegion {
  return Object.hasOwn(BLOCKED_US_REGIONS, code);
}

/**
 * The words. `signUp` is the refusal at sign-up; `waitlist` is the receipt
 * for an access request from a blocked state, which is taken.
 */
export function regionCopy(): Readonly<{ signUp: string; waitlist: string }> {
  return {
    signUp: `dialed.run isn't open to new sign-ups from ${blockedNames()}. State laws there require ID age checks for every new account, which we don't do.`,
    waitlist: `Thanks. Sign-up isn't open in ${blockedNames()} yet, because state laws there require ID age checks for every new account. We'll email you if that changes.`,
  };
}

export function regionBlockedCopy(): string {
  return regionCopy().signUp;
}

/**
 * Why the Desk has no Send invite on a request from a blocked state.
 */
export function regionInviteRefusal(code: BlockedRegion): string {
  return `No invite while sign-up is closed in ${BLOCKED_US_REGIONS[code]}.`;
}

/**
 * The code the server's refusal carries, which Au2 reads to say it in a
 * band, and Google's round trip brings back as `?error=REGION_BLOCKED`.
 */
export function regionBlockedCode() {
  return "REGION_BLOCKED";
}

/**
 * An address an operator closed makes no account, even once purged (SA-L09).
 * Only Google's round trip says so, to a runner who has shown they hold the
 * address; the email form answers as for a registered one.
 */
export function addressClosedCode() {
  return "ADDRESS_CLOSED";
}
export function addressClosedCopy(): string {
  return "This address can't be used to make an account.";
}

/**
 * The part of a Workers request the gate reads: Cloudflare's `cf`, which the
 * edge writes and a client cannot. A request without one (local dev, a test,
 * a call from the server) is not placed anywhere.
 */
function placedRequestSchema() {
  return z.object({
    cf: z.object({ country: textUpTo(8), regionCode: textUpTo(8) }),
  });
}

/**
 * **The one gate** on where a new account may come from. A request that
 * cannot be placed is not blocked.
 */
export function blockedRegionOf(request: unknown): BlockedRegion | undefined {
  const placed = placedRequestSchema().safeParse(request).data?.cf;
  if (placed?.country !== "US") return undefined;
  return isBlockedRegion(placed.regionCode) ? placed.regionCode : undefined;
}

export function isFromBlockedRegion(request: unknown): boolean {
  return blockedRegionOf(request) !== undefined;
}

/**
 * Why a signed-out form's request was not taken: Turnstile, or a limit, which
 * is the visitor's or, on `/takedown`, the requester's address's.
 */
export type FormRefusal =
  | { readonly status: "refused" }
  | { readonly status: "limited"; readonly until: number };

/**
 * What the band says when the request was not taken — both are about the
 * browser, never the address: Turnstile's (round 27 #12) and the limit's
 * (round 28 #9, #11's grammar in local time).
 */
export function refusalMessage(result: FormRefusal): string {
  return result.status === "refused"
    ? turnstileRefusedLine()
    : // A signed-out visitor: the device's clock (Au5; R47·111), marked UTC
      // when that is what it resolves to, as it does on the server.
      `Too many requests from here. You can send another at ${viewerClockLabel(result.until, undefined)}.`;
}

/**
 * The Turnstile answer a public form sends beside its fields, or nothing when
 * the widget could not run. One schema, so request access and `/takedown` cap
 * it alike; sign-up sends its own in a header (`ACCESS_HEADERS`).
 */
export function turnstileTokenSchema() {
  return z.string().max(2048).optional();
}

/**
 * The headers sign-up carries its code and Turnstile token in. Better
 * Auth's body is its own (unknown fields are refused or dropped), so the
 * two ride beside it, where its `before` hook reads them.
 */
export const ACCESS_HEADERS = {
  inviteCode: "x-invite-code",
  turnstileToken: "x-turnstile-token",
} as const;

/**
 * The codes the server's refusals carry (`modules/auth/access-hook.ts`),
 * which the forms read to land each one: the invite refusals on the code
 * field, Turnstile's in the band.
 */
export const ACCESS_CODES = {
  turnstile: "TURNSTILE_REFUSED",
  missing: "INVITE_MISSING",
  invalid: "INVITE_INVALID",
} as const;

/**
 * Email sign-in's tries per typed address (owner, 2026-11-15): ten in
 * fifteen minutes, whether or not the address has an account, so the
 * limit says nothing about which addresses do. A sign-in that works
 * clears the count.
 */
export const SIGN_IN_TRIES = 10;
export function signInWindowS() {
  return 15 * 60;
}

/**
 * The refusal a sign-in past the limit carries, with `until`: when the
 * address may try again, in epoch seconds.
 */
export function signInLimitedCode(): string {
  return "SIGN_IN_LIMITED";
}

/**
 * The log-in band's sentence past the limit (owner, 2026-11-15), on the
 * device's clock: a signed-out visitor has no home zone.
 */
export function signInLimitedMessage(until: number): string {
  return `Too many tries for this address. Try again at ${viewerClockLabel(until, undefined)}, or reset your password.`;
}

/**
 * The code `safety/runners/ban-gate.ts` refuses a sign-in with. Here so the
 * forms can read it without importing the server's auth plugin.
 */
export function accountClosedCode() {
  return "ACCOUNT_CLOSED";
}

/**
 * The band for a closed account. It gives no date and no reason: the ban
 * email carries the reason, and an appeal is a reply to it (D-73). `appeal`
 * is for a runner who no longer has that email.
 *
 * **It does confirm the password was right**, since the gate refuses only
 * once the credentials check out. Accepted: the account cannot be used.
 */
export const ACCOUNT_CLOSED_COPY = {
  kicker: "Account closed",
  message: "This account was closed for breaking the community rules.",
  detail: "Think we got it wrong? Reply to the email we sent you.",
  appeal: `Or write to ${APPEAL_ADDRESS}.`,
} as const;
