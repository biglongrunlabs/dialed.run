/**
 * A read token's rules and words. Here, not in `modules/auth`, so Settings'
 * form reads the rules the server parses with. Schemas are built on call,
 * never cached.
 */
import { z } from "zod";

import { withoutHiddenControls } from "./common";
import { accountDeletionInput, accountDeletionSchema } from "./garments";

/**
 * `apiTokenScopes` is what a token may read, fixed when it is made:
 * `everything`, all the runner's runs, kits and closet, or
 * `shared_and_public`, only the runs they show others and the pieces on
 * them. The first is the default.
 */
/**
 * What every read token's text begins with (design 346 §Tokens): the
 * token module mints and parses by it, and the API's frame refuses a
 * value that begins with it on a row that takes a session (design 370).
 */
export const API_TOKEN_PREFIX = "drn_";

export const apiTokenScopes = ["everything", "shared_and_public"] as const;

export type ApiTokenScope = (typeof apiTokenScopes)[number];

/**
 * Each scope's words: its name and hint in the create sheet, and the short
 * form a token's row and the shown-once line carry.
 */
export const API_TOKEN_SCOPE_WORDS = {
  everything: {
    label: "Everything",
    hint: "All your runs, kit and closet, private runs included.",
    short: "EVERYTHING",
  },
  shared_and_public: {
    label: "Shared and public only",
    hint: "Only runs you’ve shared or made public, and the pieces on them. No run titles.",
    short: "SHARED ONLY",
  },
} as const satisfies Record<
  ApiTokenScope,
  { label: string; hint: string; short: string }
>;

export const API_TOKEN_NAME_MAX = 40;

export const API_TOKEN_NAME_MISSING =
  "Name the token so you can tell it apart.";
const API_TOKEN_NAME_TOO_LONG = `Keep the name to ${String(API_TOKEN_NAME_MAX)} characters.`;
/**
 * For a name with a control character, which the one-line field cannot type,
 * so only a hand-made request meets it.
 */
const API_TOKEN_NAME_CONTROL = "Keep the name on one line.";

/**
 * A C0 or C1 control: the name is printed in the email, the list and the
 * export, and none of them has a use for one.
 */
const CONTROL = /\p{Cc}/u;

/**
 * How many unrevoked tokens one runner may hold, and how many they may
 * make in a day (`api-token-runner`).
 */
export const API_TOKENS_HELD_MAX = 10;
export const API_TOKENS_MADE_PER_DAY = 10;

/**
 * How long the emailed link works that lets an account with no password make
 * a token.
 */
export const TOKEN_LINK_TTL_S = 60 * 60;

/**
 * The longest emailed link token Create reads: `token.`, an account id, `.`
 * and 43 characters of secret, with room to spare.
 */
const TOKEN_LINK_MAX = 128;

/**
 * What Create sends. `expiresOn` is the last day it works, which the server
 * holds to after today in the runner's zone. The proof is the current
 * password, or the emailed link for an account with none.
 * `idempotencyKey` is law 8b's, minted when the sheet opens.
 */
function apiTokenCreateShape() {
  return z.object({
    name: z
      .string()
      .overwrite(withoutHiddenControls)
      .trim()
      .refine((name) => !CONTROL.test(name), API_TOKEN_NAME_CONTROL)
      .min(1, API_TOKEN_NAME_MISSING)
      .max(API_TOKEN_NAME_MAX, API_TOKEN_NAME_TOO_LONG),
    scope: z.enum(apiTokenScopes).default("everything"),
    expiresOn: z.iso.date().optional(),
    currentPassword: accountDeletionInput().shape.currentPassword,
    link: z.string().min(1).max(TOKEN_LINK_MAX).optional(),
    idempotencyKey: z.string().min(1).max(64),
  });
}

export function apiTokenCreateInput() {
  return apiTokenCreateShape().refine(
    ({ currentPassword, link }) =>
      currentPassword === undefined || link === undefined,
    "Send one proof.",
  );
}

/**
 * The API tokens page's search: the emailed link. Anything else reads as
 * none.
 */
export function tokenLinkInput() {
  return z.object({
    link: z.string().min(1).max(TOKEN_LINK_MAX).optional().catch(undefined),
  });
}

export function apiTokenIdInput() {
  return z.object({ tokenId: z.string().min(1).max(64) });
}

/**
 * Create's sheet, as filled in. An empty date field is no expiry.
 */
function apiTokenForm() {
  return apiTokenCreateShape()
    .omit({ idempotencyKey: true, link: true })
    .extend({
      expiresOn: z
        .union([z.literal(""), z.iso.date()])
        .transform((day) => (day === "" ? undefined : day)),
    });
}

/**
 * The sheet opened by the emailed link, which is itself the proof.
 */
export function apiTokenFormWithLink() {
  return apiTokenForm().omit({ currentPassword: true });
}

export function apiTokenFormWithPassword() {
  return apiTokenForm().extend({
    currentPassword: accountDeletionSchema().shape.currentPassword,
  });
}

/**
 * The recovery lists' words. A password change revokes no token, so these say
 * which still read the runner's runs. Only the reset email adds
 * `emailAfter`.
 */
export const RECOVERY_WORDS = {
  heading: "Tokens that still work",
  lead: "These keep reading your runs. Revoke any you don’t know.",
  emailAfter: "Revoke them in Settings › Account › API tokens.",
} as const;

/**
 * A token as a recovery list names it: "Read token “BigLongRun build” ·
 * Shared and public only · used Oct 2". The name is quoted after fixed
 * words, since a runner chose it and it could read as an instruction.
 */
export function recoveryRowWords(
  name: string,
  scope: ApiTokenScope,
  usedOn: string | undefined,
): string {
  const used = usedOn === undefined ? "used never" : `used ${usedOn}`;
  return `Read token “${name}” · ${API_TOKEN_SCOPE_WORDS[scope].label} · ${used}`;
}
