/**
 * Reload the page to recover from a script that failed to load, as in a tab
 * left open across a deploy. At most once a minute, so a page that fails the
 * same way again says so instead of reloading forever. A window, not a flag
 * that never clears, so a later deploy in the same tab recovers too.
 *
 * Kept in `sessionStorage`, which survives a reload. Where that is missing
 * or refused nothing reloads: a guard that cannot remember would loop.
 */

/**
The key in `sessionStorage`. Changing it costs one extra reload, once.
*/
const RELOADED_AT_KEY = "dialed.run:reloaded-at";

export const RELOAD_WINDOW_SECONDS = 60;

export function didReloadOnce({
  storage,
  now,
  reload,
}: Readonly<{
  /**
  `() => sessionStorage`, read inside the guard: reading it can throw.
  */
  storage: () => Pick<Storage, "getItem" | "setItem">;
  /**
  `nowSeconds()`.
  */
  now: number;
  reload: () => void;
}>): boolean {
  try {
    const store = storage();
    const last = Number(store.getItem(RELOADED_AT_KEY));
    if (now - last < RELOAD_WINDOW_SECONDS) return false;
    store.setItem(RELOADED_AT_KEY, String(now));
  } catch {
    return false;
  }
  reload();
  return true;
}
