/**
 * An address as one key per inbox: two addresses that reach one inbox are
 * one person, for a limit (design 137).
 *
 * validator's `normalizeEmail` knows the providers whose rules are their
 * own: Gmail ignores dots and reads `googlemail.com` as `gmail.com`;
 * Gmail, Outlook and iCloud drop a `+tag`; Yahoo drops a `-tag`. Past
 * that, a `+tag` is dropped on every domain, because almost no provider
 * hands `me+x` to a different person than `me`.
 *
 * A key is only ever compared. Mail goes to the address as typed.
 */
import normalizeEmail from "validator/lib/normalizeEmail";

export function inboxKey(email: string): string {
  const typed = email.trim().toLowerCase();
  // Not an address at all: the form never sends one, and the key is
  // still the text, rather than validator's reading of it as a domain.
  if (!typed.includes("@")) return typed;
  // False when Gmail's rules leave nothing before the `@` ("+x@gmail.com").
  const normalized = normalizeEmail(typed) || typed;
  const at = normalized.lastIndexOf("@");
  const local = normalized.slice(0, at).replace(/\+.*/su, "");
  return `${local}${normalized.slice(at)}`;
}
