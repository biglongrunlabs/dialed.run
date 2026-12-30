/**
 * One account per page load. Whenever who is signed in changes (a log-in, a
 * log-out, a session that ended), the next page is a full page load rather
 * than a navigation, so everything the page held in memory starts again:
 * the router's pages, query data, module state.
 */
import { writeCarriedEmail } from "./carried-email";
import { SESSION_OWNER_KEY } from "./session-memo";

/**
What the other tabs listen to. Its value only has to be new each time.
*/
export const ACCOUNT_CHANGED_KEY = "dialed.run:account-changed";

/**
 * Loads `href`, a path on this site, in place of this page, and tells the
 * other tabs.
 *
 * **Never settles**, so the control that asked stays in flight until the
 * page is gone.
 */
export async function loadInPlace(href: string): Promise<never> {
  try {
    globalThis.localStorage.setItem(ACCOUNT_CHANGED_KEY, crypto.randomUUID());
  } catch {
    // Storage refused: this tab still loads afresh.
  }
  globalThis.location.replace(href);
  return untilGone();
}

/**
 * Loads this page again, for a change only the server can draw. **Never
 * settles**, as `loadInPlace` does not and for its reason.
 */
export async function loadAgain(): Promise<never> {
  globalThis.location.reload();
  return untilGone();
}

function untilGone(): Promise<never> {
  return new Promise<never>(() => {
    // Left pending: the page is leaving.
  });
}

/**
 * What every log-in and log-out ends in, once the server has said yes:
 * `loadInPlace`, and the address kept for log-in's email field goes. Log-in
 * has used it by now, and it was the last runner's.
 */
export async function openAfresh(href: string): Promise<never> {
  writeCarriedEmail(undefined);
  return loadInPlace(href);
}

/**
 * Calls `hear` when the account may have changed under this page: another
 * tab said so, or named a new owner. `storage` fires only in the other tabs.
 * Returns the unsubscribe.
 */
export function onAccountNews(hear: () => void): () => void {
  const heardStorage = (event: StorageEvent): void => {
    if (
      event.key === ACCOUNT_CHANGED_KEY ||
      event.key === SESSION_OWNER_KEY ||
      event.key === null
    ) {
      hear();
    }
  };
  globalThis.addEventListener("storage", heardStorage);
  return () => {
    globalThis.removeEventListener("storage", heardStorage);
  };
}

/**
 * Loads this page again whenever the browser puts it back as it was left
 * (Back to a page load it kept whole). It is hidden first, since a page
 * stays drawn until the one replacing it answers. Returns the unsubscribe.
 */
export function reloadWhenPutBack(): () => void {
  const heardShow = (event: PageTransitionEvent): void => {
    if (!event.persisted) return;
    document.documentElement.hidden = true;
    globalThis.location.reload();
  };
  globalThis.addEventListener("pageshow", heardShow);
  return () => {
    globalThis.removeEventListener("pageshow", heardShow);
  };
}
