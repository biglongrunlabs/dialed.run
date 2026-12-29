/**
 * One account per page load. Whenever who is signed in changes (a log-in, a
 * log-out, a session that ended), the next page is a full page load rather
 * than a navigation, so everything the page held in memory starts again:
 * the router's pages, query data, module state.
 */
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
export async function openAfresh(href: string): Promise<never> {
  try {
    globalThis.localStorage.setItem(ACCOUNT_CHANGED_KEY, crypto.randomUUID());
  } catch {
    // Storage refused: this tab still loads afresh.
  }
  globalThis.location.replace(href);
  return new Promise<never>(() => {
    // Left pending: see above.
  });
}

/**
 * Calls `hear` when the account may have changed under this page: another
 * tab said so, or named a new owner, or the browser put this page back as it
 * was left. `storage` fires only in the other tabs. Returns the unsubscribe.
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
  const heardShow = (event: PageTransitionEvent): void => {
    if (event.persisted) hear();
  };
  globalThis.addEventListener("storage", heardStorage);
  globalThis.addEventListener("pageshow", heardShow);
  return () => {
    globalThis.removeEventListener("storage", heardStorage);
    globalThis.removeEventListener("pageshow", heardShow);
  };
}
