/**
 * "You are not signed in", as a value both sides can recognise.
 *
 * It lives in `lib/` rather than in `modules/auth` because two layers need
 * it and they cannot reach each other: `modules/auth` throws it, and
 * `ui/use-form-submit` has to tell it apart from a network failure or a
 * 500 — but `ui/` may not import `modules/` (dependency-cruiser,
 * "foundation-stays-foundation"). Without a shared definition the UI's only
 * option was matching the error's *message text* with a regex, which is the
 * kind of thing that silently stops working.
 *
 * `code` rather than `instanceof`: a server function's rejection is
 * serialized on the way back, so the prototype is gone by the time a
 * component sees it.
 *
 * **And the code survives that trip only because of `signalAdapter`
 * below.** TanStack Start serializes a thrown `Error` with its `message`
 * alone (router-core's `ShallowErrorPlugin`), so until design 133 every
 * code here reached the client stripped, and a refused call read as "Our
 * end failed". `src/start.ts` registers the adapter, which carries the
 * code across for exactly these signals and leaves every other error to
 * the framework.
 */
import { z } from "zod";

import { textUpTo } from "./sized";
import { WIRE_MESSAGE_MAX, wireErrorAdapter } from "./wire-error";

export const AUTH_REQUIRED_CODE = "AUTH_REQUIRED";

/**
 * The single unauthenticated signal: `modules/auth`'s gates throw it for a
 * request with no session, and a write held to the session that asked
 * throws it when that session has ended since.
 *
 * `instanceof` is deliberately NOT the detection mechanism: a server
 * function's thrown error is serialised across the RPC boundary, so the
 * prototype is gone by the time a route or component sees it. `code` is a
 * plain own property and survives that trip, which is what
 * `isAuthRequired` checks. Use the guard, never `instanceof`, on anything
 * that came back from a server function.
 */
export class AuthRequiredError extends Error {
  readonly code = AUTH_REQUIRED_CODE;

  constructor() {
    super("Sign in required.");
    this.name = "AuthRequiredError";
  }
}

/**
 * True for the error raised in this isolate *and* for the cloned shape a
 * server-function call rejects with.
 */
export function isAuthRequired(error: unknown): boolean {
  const parsed = signalSchema.safeParse(error);
  return parsed.success && parsed.data.code === AUTH_REQUIRED_CODE;
}

/**
 * "You have not accepted the current terms" (D-96). `ui/` tells it apart
 * because a refused write sends the runner to the terms prompt, not to a
 * failure band.
 */
export const TERMS_NOT_ACCEPTED_CODE = "TERMS_NOT_ACCEPTED";

export function isTermsRefusal(error: unknown): boolean {
  const parsed = signalSchema.safeParse(error);
  return parsed.success && parsed.data.code === TERMS_NOT_ACCEPTED_CODE;
}

/**
 * "Confirm your email first" (D-113): refuses a write other runners see, or
 * that trusts the address. `ui/` answers it with the confirm sheet, not a
 * failure band: nothing failed.
 */
export const EMAIL_UNCONFIRMED_CODE = "EMAIL_UNCONFIRMED";

/**
 * What was refused for want of a confirmed address: it picks the confirm
 * sheet's first words. Here because `ui/`'s hooks carry it and may not
 * import `modules/account`, which owns the sheet.
 */
export type ConfirmTrigger =
  "useful" | "report" | "correct" | "follow" | "email-change" | "share";

export function isUnconfirmedRefusal(error: unknown): boolean {
  const parsed = signalSchema.safeParse(error);
  return parsed.success && parsed.data.code === EMAIL_UNCONFIRMED_CODE;
}

/**
 * Parsed, since what a server function rejects with is `unknown`. A code is
 * a short word of ours: nothing longer than `SIGNAL_CODE_MAX` is one.
 */
const SIGNAL_CODE_MAX = 64;
const signalSchema = z.object({ code: textUpTo(SIGNAL_CODE_MAX) });

/**
 * The signals that cross a server function's response with their code:
 * the ones the client answers rather than bands.
 */
const signalErrorSchema = z.object({
  code: z.enum([
    AUTH_REQUIRED_CODE,
    TERMS_NOT_ACCEPTED_CODE,
    EMAIL_UNCONFIRMED_CODE,
  ]),
  message: textUpTo(WIRE_MESSAGE_MAX),
});

/**
 * The adapter `src/start.ts` registers: an `Error` with one of the signal
 * codes crosses as `{ code, message }` and comes back with its code. Any
 * other error keeps the framework's message-only treatment.
 */
export const signalAdapter = wireErrorAdapter("auth-signal", signalErrorSchema);
