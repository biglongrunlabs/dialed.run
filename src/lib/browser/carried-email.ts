import { z } from "zod";

import { EMAIL_MAX_LENGTH, textUpTo } from "../sized";

/**
 * Log-in's prefilled email, carried beside the URL rather than in it: a
 * query string would put the address in the request log and the browser's
 * history. Session storage is per tab, gone when the tab closes, and never
 * sent anywhere.
 *
 * A lapsed session (`ui/session-lapse`) and a confirm link's landing
 * (`account/verification`) write it; log-in's field
 * (`modules/auth/carried-email`) reads it.
 */
export const CARRIED_EMAIL_KEY = "dialed.carried-email";

const emailSchema = textUpTo(EMAIL_MAX_LENGTH).check(z.email());

/**
 * Never throws: storage can be absent or refused, and the runner then types
 * the address. With no address, an older one is cleared, so it cannot
 * prefill a different runner's log-in.
 */
export function writeCarriedEmail(email: string | undefined): void {
  try {
    if (email === undefined) {
      globalThis.sessionStorage.removeItem(CARRIED_EMAIL_KEY);
    } else {
      globalThis.sessionStorage.setItem(CARRIED_EMAIL_KEY, email);
    }
  } catch {
    // Storage refused: nothing kept, so log-in shows an empty field.
  }
}

export function readCarriedEmail(): string | undefined {
  let stored: unknown;
  try {
    stored = globalThis.sessionStorage.getItem(CARRIED_EMAIL_KEY);
  } catch {
    // Storage refused: nothing stored, so the ordinary empty field.
  }
  const parsed = emailSchema.safeParse(stored);
  return parsed.success ? parsed.data : undefined;
}
